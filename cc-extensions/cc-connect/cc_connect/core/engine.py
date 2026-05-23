"""Central engine — routes messages between platforms and agents.

Mirrors Go core/engine.go.

Flow for a user message:
  1. Platform receives message → calls engine.handle_message(...)
  2. Engine creates or resumes an AgentSession
  3. Engine sends text to the session
  4. Engine iterates over session events, streaming replies back
"""

from __future__ import annotations

import asyncio
import logging
import os
import uuid
from dataclasses import dataclass, field
from typing import Optional

from cc_connect.core.i18n import I18n
from cc_connect.core.interfaces import Agent, Engine as EngineABC, Event, Platform
from cc_connect.core.message import Language
from cc_connect.core.ratelimit import RateLimiter, RateLimitConfig
from cc_connect.core.registry import registry
from cc_connect.core.session import SessionEntry, SessionStore

logger = logging.getLogger(__name__)


@dataclass
class _SessionState:
    """Runtime state for an active agent session."""

    session_id: str
    agent_session: object  # AgentSession
    platform_name: str
    session_key: str
    project: str
    work_dir: str = ""
    created_at: float = 0.0


class Engine(EngineABC):
    """Central orchestrator for one project."""

    def __init__(
        self,
        name: str,
        data_dir: str,
        language: Language = Language.AUTO,
    ) -> None:
        self._name = name
        self._data_dir = data_dir
        self._platforms: list[Platform] = []
        self._agent: Optional[Agent] = None
        self._sessions: dict[str, _SessionState] = {}
        self._i18n = I18n(language)
        self._session_store = SessionStore(
            os.path.join(data_dir, "sessions", f"{name}.json")
        )
        self._rate_limiter = RateLimiter()
        self._running = False
        self._lock = asyncio.Lock()

    @property
    def name(self) -> str:
        return self._name

    def set_agent(self, agent: Agent) -> None:
        self._agent = agent

    def add_platform(self, platform: Platform) -> None:
        self._platforms.append(platform)

    def set_rate_limit(self, max_messages: int, window_seconds: int) -> None:
        self._rate_limiter = RateLimiter(
            RateLimitConfig(max_messages=max_messages, window_seconds=window_seconds)
        )

    # ── Lifecycle ────────────────────────────────────────────────────────────

    async def start(self) -> None:
        if self._running:
            return
        self._running = True
        logger.info("engine %s: starting with %d platform(s)", self._name, len(self._platforms))
        for p in self._platforms:
            try:
                await p.start(self)
                logger.info("engine %s: platform %s started", self._name, p.name)
            except Exception:
                logger.exception("engine %s: platform %s failed to start", self._name, p.name)

    async def stop(self) -> None:
        self._running = False
        logger.info("engine %s: shutting down", self._name)
        # Stop all platforms
        for p in self._platforms:
            try:
                await p.stop()
            except Exception:
                logger.exception("engine %s: error stopping platform %s", self._name, p.name)
        # Stop all agent sessions
        for sid, state in list(self._sessions.items()):
            try:
                await state.agent_session.stop()
            except Exception:
                logger.exception("engine %s: error stopping session %s", self._name, sid)
        self._sessions.clear()
        # Stop agent
        if self._agent:
            await self._agent.stop()

    # ── Message handling ─────────────────────────────────────────────────────

    async def handle_message(
        self,
        platform_name: str,
        session_key: str,
        text: str,
        user_id: str = "",
        attachments: list | None = None,
    ) -> None:
        if not self._running:
            logger.warning("engine %s: received message while stopped", self._name)
            return

        # Rate limit check
        if not self._rate_limiter.allow(session_key):
            logger.warning("rate limited: %s/%s", platform_name, session_key)
            await self._send_reply(platform_name, session_key, "⏳ Rate limited. Please wait.")
            return

        # Check for slash commands
        if text.startswith("/"):
            await self._handle_command(platform_name, session_key, text, user_id)
            return

        # Get or create agent session
        state = await self._get_or_create_session(platform_name, session_key, user_id)
        if not state:
            await self._send_reply(platform_name, session_key, "❌ Failed to create agent session.")
            return

        # Send the message to the agent
        await self._send_reply(platform_name, session_key, self._i18n.get("processing"))

        try:
            await state.agent_session.send(text)
            # Stream events back
            first_event = True
            async for event in state.agent_session.events():
                if event.type == "text" and event.content.strip():
                    await self._send_reply(platform_name, session_key, event.content)
                    first_event = False
                elif event.type == "error":
                    err_msg = self._i18n.get("error_occurred", error=event.content)
                    await self._send_reply(platform_name, session_key, err_msg)
                    first_event = False
                elif event.type == "structured_msg" and event.content.strip():
                    await self._send_reply(platform_name, session_key, event.content)
                    first_event = False
                elif event.type == "done":
                    if first_event:
                        await self._send_reply(
                            platform_name, session_key, "✅ Done."
                        )
                    break
        except Exception:
            logger.exception("engine %s: error in agent session", self._name)
            await self._send_reply(
                platform_name, session_key, "❌ An error occurred in the agent session."
            )

    # ── Session management ───────────────────────────────────────────────────

    async def _get_or_create_session(
        self,
        platform_name: str,
        session_key: str,
        user_id: str,
    ) -> Optional[_SessionState]:
        async with self._lock:
            # Check for existing session
            if session_key in self._sessions:
                state = self._sessions[session_key]
                if state.agent_session.is_running:
                    return state
                # Session died, clean up
                del self._sessions[session_key]
                logger.info("engine: removed dead session %s", state.session_id)

            # Create new session
            if not self._agent:
                logger.error("engine %s: no agent configured", self._name)
                return None

            session_id = str(uuid.uuid4())
            work_dir = os.path.expanduser("~")
            try:
                agent_session = await self._agent.create_session(
                    session_id=session_id,
                    work_dir=work_dir,
                )
            except Exception:
                logger.exception("engine %s: failed to create agent session", self._name)
                return None

            state = _SessionState(
                session_id=session_id,
                agent_session=agent_session,
                platform_name=platform_name,
                session_key=session_key,
                project=self._name,
                work_dir=work_dir,
                created_at=asyncio.get_event_loop().time(),
            )
            self._sessions[session_key] = state

            # Persist session entry
            self._session_store.add_session(
                SessionEntry(
                    id=session_id,
                    project=self._name,
                    work_dir=work_dir,
                    agent_type=self._agent.name if self._agent else "",
                    message_count=0,
                )
            )

            welcome = self._i18n.get("session_created",
                id=session_id[:8],
                project=self._name,
                agent=self._agent.name if self._agent else "?",
            )
            await self._send_reply(platform_name, session_key, welcome)
            return state

    # ── Commands ─────────────────────────────────────────────────────────────

    async def _handle_command(
        self,
        platform_name: str,
        session_key: str,
        text: str,
        user_id: str,
    ) -> None:
        parts = text.strip().split()
        cmd = parts[0].lower()

        if cmd == "/help":
            await self._send_reply(platform_name, session_key, self._i18n.get("help_text"))
        elif cmd == "/new":
            async with self._lock:
                old = self._sessions.pop(session_key, None)
                if old:
                    await old.agent_session.stop()
            await self._send_reply(platform_name, session_key, "🔄 Session reset. Send a message to start a new one.")
        elif cmd == "/stop":
            async with self._lock:
                state = self._sessions.pop(session_key, None)
                if state:
                    await state.agent_session.stop()
            await self._send_reply(platform_name, session_key, self._i18n.get("agent_stopped"))
        elif cmd == "/list":
            sessions = self._session_store.list_sessions()
            if not sessions:
                await self._send_reply(platform_name, session_key, self._i18n.get("no_sessions"))
            else:
                lines = [self._i18n.get("sessions_list", count=len(sessions))]
                for s in sessions[:10]:
                    lines.append(f"  `{s.id[:8]}` — {s.project} ({s.message_count} msgs)")
                await self._send_reply(platform_name, session_key, "\n".join(lines))
        elif cmd == "/version":
            from cc_connect import __version__
            await self._send_reply(
                platform_name, session_key,
                self._i18n.get("version_info", version=__version__),
            )
        elif cmd == "/switch":
            if len(parts) < 2:
                await self._send_reply(platform_name, session_key, "Usage: /switch <session_id>")
                return
            # For switch, we just create a new session — the old one persists
            async with self._lock:
                self._sessions.pop(session_key, None)
            await self._send_reply(platform_name, session_key, f"🔀 Switched. Send a message to start fresh.")
        else:
            await self._send_reply(
                platform_name, session_key,
                self._i18n.get("command_not_found", cmd=cmd),
            )

    # ── Reply helper ─────────────────────────────────────────────────────────

    async def _send_reply(self, platform_name: str, session_key: str, text: str) -> None:
        """Send a reply through the appropriate platform."""
        for p in self._platforms:
            if p.name == platform_name:
                try:
                    await p.reply(session_key, text)
                except Exception:
                    logger.exception("engine: error sending reply via %s", platform_name)
                return
        # Fallback: try all platforms
        for p in self._platforms:
            try:
                await p.reply(session_key, text)
            except Exception:
                continue
            return
        logger.warning("engine: no platform to send reply for %s", session_key)
