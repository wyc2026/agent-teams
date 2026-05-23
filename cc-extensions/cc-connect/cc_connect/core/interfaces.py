"""Abstract interfaces for the plugin architecture.

Mirrors the Go core/interfaces.go design:
- Platform  — messaging platform adapter
- Agent     — AI coding agent factory
- AgentSession — a running bidirectional agent session
- Engine    — central orchestrator
"""

from __future__ import annotations

import abc
from dataclasses import dataclass, field
from typing import AsyncIterator, Optional


# ── Event model ──────────────────────────────────────────────────────────────

@dataclass
class Event:
    """An event emitted by an AgentSession during processing."""

    type: str  # "text", "thinking", "tool", "error", "done", "structured_msg"
    content: str
    metadata: dict = field(default_factory=dict)


# ── Permission model ─────────────────────────────────────────────────────────

@dataclass
class PermissionRequest:
    """A tool-approval permission prompt from the agent."""

    tool_name: str
    args: dict
    prompt: str
    granted: bool = False


# ── Agent layer ──────────────────────────────────────────────────────────────

class AgentSession(abc.ABC):
    """A single running session with an AI coding agent (e.g., Claude Code)."""

    session_id: str

    @abc.abstractmethod
    async def send(self, text: str) -> None:
        """Send a user message to the agent."""

    @abc.abstractmethod
    async def write_stdin(self, data: bytes) -> None:
        """Write raw bytes to the agent's stdin (for interactive commands)."""

    @abc.abstractmethod
    async def stop(self) -> None:
        """Terminate this session."""

    @abc.abstractmethod
    async def events(self) -> AsyncIterator[Event]:
        """Yield events (text chunks, thinking, tool calls, etc.) as they arrive."""

    @abc.abstractmethod
    async def wait_closed(self) -> None:
        """Wait until the session has fully terminated."""

    @property
    @abc.abstractmethod
    def is_running(self) -> bool:
        """Whether the agent process is still alive."""


class Agent(abc.ABC):
    """Factory that creates AgentSession instances."""

    @property
    @abc.abstractmethod
    def name(self) -> str:
        """Unique name for this agent type (e.g. 'claudecode', 'codex')."""

    @abc.abstractmethod
    async def create_session(
        self,
        session_id: str,
        work_dir: str,
        options: dict | None = None,
    ) -> AgentSession:
        """Launch the agent process and return a session handle."""

    async def stop(self) -> None:
        """Clean up any global resources (default no-op)."""


# ── Platform layer ───────────────────────────────────────────────────────────

class Platform(abc.ABC):
    """Adapter for a messaging platform (Feishu, Telegram, Slack, etc.)."""

    @property
    @abc.abstractmethod
    def name(self) -> str:
        """Unique name for this platform type (e.g. 'feishu', 'telegram')."""

    @abc.abstractmethod
    async def start(self, engine: Engine) -> None:
        """Start receiving messages from this platform.

        The implementation should call engine.handle_message(...) for each
        incoming user message.
        """

    @abc.abstractmethod
    async def stop(self) -> None:
        """Shut down the platform connection."""

    @abc.abstractmethod
    async def reply(self, session_key: str, text: str) -> None:
        """Send a reply to a specific conversation/message thread.

        Args:
            session_key: Opaque string identifying the conversation (e.g.
                         "feishu:chat_xxx" or "telegram:12345").
            text: The message text to send.
        """

    async def reply_card(self, session_key: str, content: dict) -> None:
        """Send a rich card-style reply (optional override)."""
        await self.reply(session_key, str(content))


# ── Engine ───────────────────────────────────────────────────────────────────

class Engine(abc.ABC):
    """Central orchestrator that routes messages between platforms and agents.

    Each project gets one Engine instance.
    """

    @property
    @abc.abstractmethod
    def name(self) -> str:
        """Project name."""

    @abc.abstractmethod
    async def handle_message(
        self,
        platform_name: str,
        session_key: str,
        text: str,
        user_id: str = "",
        attachments: list | None = None,
    ) -> None:
        """Process an incoming message from a platform.

        The engine finds or creates an agent session, sends the message, and
        streams the response back through the originating platform.
        """

    @abc.abstractmethod
    async def start(self) -> None:
        """Start the engine and all registered platforms."""

    @abc.abstractmethod
    async def stop(self) -> None:
        """Stop the engine and all platforms/sessions."""

    @abc.abstractmethod
    def add_platform(self, platform: Platform) -> None:
        """Register an additional platform at runtime."""
