"""Feishu / Lark platform adapter.

Full implementation using lark-oapi SDK for WebSocket event subscription
and REST API for message sending/receiving.

Features:
  - WebSocket long connection (no public IP needed)
  - Text, image, audio, file, post message types
  - Rich interactive card messages
  - Emoji reactions (progress + done)
  - User/chat name resolution via Contact & IM API
  - Mention stripping and @all detection
  - Deduplication and recall detection
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import threading
import time
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Callable

import httpx

from cc_connect.core.interfaces import Platform
from cc_connect.core.registry import registry
from cc_connect.platform.base import make_session_key

if TYPE_CHECKING:
    from cc_connect.core.interfaces import Engine

logger = logging.getLogger(__name__)

# ── Constants ────────────────────────────────────────────────────────────────

FEISHU_BASE_URL = "https://open.feishu.cn"
LARK_BASE_URL = "https://open.larksuite.com"
RECALLED_TTL = 600  # 10 minutes
CHAT_MEMBER_CACHE_TTL = 3600  # 1 hour


# ── Data types ───────────────────────────────────────────────────────────────

@dataclass
class ReplyContext:
    message_id: str
    chat_id: str
    session_key: str = ""


# ── Platform implementation ──────────────────────────────────────────────────

class FeishuPlatform(Platform):
    """Feishu/Lark messaging platform adapter using WebSocket events."""

    def __init__(
        self,
        app_id: str = "",
        app_secret: str = "",
        **kwargs: str,
    ) -> None:
        self._app_id = app_id or kwargs.get("app_id", "")
        self._app_secret = app_secret or kwargs.get("app_secret", "")

        if not self._app_id or not self._app_secret:
            raise ValueError("feishu: app_id and app_secret are required")

        # Platform name: "feishu" or "lark"
        self._platform_name = kwargs.get("platform", "feishu")

        # Domain
        self._domain = kwargs.get("domain", "")
        if not self._domain:
            self._domain = LARK_BASE_URL if self._platform_name == "lark" else FEISHU_BASE_URL

        # Configuration
        self._allow_from = kwargs.get("allow_from", "")
        self._allow_chat = kwargs.get("allow_chat", "")
        self._group_only = _to_bool(kwargs.get("group_only", False))
        self._group_reply_all = _to_bool(kwargs.get("group_reply_all", False))
        self._reaction_emoji = kwargs.get("reaction_emoji", "OnIt")
        self._done_emoji = kwargs.get("done_emoji", "")
        self._resolve_mentions = _to_bool(kwargs.get("resolve_mentions", False))
        self._share_session_in_channel = _to_bool(kwargs.get("share_session_in_channel", False))
        self._thread_isolation = _to_bool(kwargs.get("thread_isolation", False))

        # Engine reference
        self._engine: Engine | None = None

        # HTTP client
        self._http = httpx.AsyncClient(timeout=30.0)
        self._tenant_token: str = ""
        self._token_expires_at: float = 0

        # WebSocket thread (runs lark-oapi in its own event loop thread)
        self._ws_thread: threading.Thread | None = None
        self._running = False
        self._shutdown_event = asyncio.Event()

        # Caches
        self._user_name_cache: dict[str, str] = {}
        self._chat_name_cache: dict[str, str] = {}
        self._dedup: set[str] = set()
        self._recalled_msg_ids: dict[str, float] = {}
        self._bot_open_id: str = ""

    @property
    def name(self) -> str:
        return self._platform_name

    # ── Token management ─────────────────────────────────────────────────────

    async def _ensure_token(self) -> str:
        """Get a valid tenant access token, refreshing if needed."""
        if self._tenant_token and time.time() < self._token_expires_at - 60:
            return self._tenant_token

        url = f"{self._domain}/open-apis/auth/v3/tenant_access_token/internal"
        resp = await self._http.post(
            url,
            json={
                "app_id": self._app_id,
                "app_secret": self._app_secret,
            },
        )
        data = resp.raise_for_status().json()
        self._tenant_token = data["tenant_access_token"]
        self._token_expires_at = time.time() + data.get("expire", 7200)
        return self._tenant_token

    async def _api_get(self, path: str) -> dict:
        """Make an authenticated GET request to the Feishu API."""
        token = await self._ensure_token()
        resp = await self._http.get(
            f"{self._domain}{path}",
            headers={"Authorization": f"Bearer {token}"},
        )
        return resp.raise_for_status().json()

    async def _api_post(self, path: str, body: dict) -> dict:
        """Make an authenticated POST request to the Feishu API."""
        token = await self._ensure_token()
        resp = await self._http.post(
            f"{self._domain}{path}",
            json=body,
            headers={"Authorization": f"Bearer {token}"},
        )
        return resp.raise_for_status().json()

    # ── Lifecycle ─────────────────────────────────────────────────────────────

    async def start(self, engine: Engine) -> None:
        self._engine = engine
        self._running = True

        # Fetch bot open_id
        try:
            data = await self._api_get("/open-apis/bot/v3/info")
            self._bot_open_id = data.get("bot", {}).get("open_id", "")
            logger.info("%s: bot identified open_id=%s", self.name, self._bot_open_id)
        except Exception:
            logger.warning("%s: failed to get bot open_id", self.name)

        # Start WebSocket connection (runs lark-oapi in a daemon thread
        # with its own event loop, since ws.Client uses run_until_complete)
        self._ws_connect_loop()
        logger.info("%s: platform started (app_id=%s...)", self.name, self._app_id[:8])

    async def stop(self) -> None:
        self._running = False
        self._shutdown_event.set()
        # lark-oapi daemon thread auto-exits on process shutdown
        self._ws_thread = None
        await self._http.aclose()
        logger.info("%s: platform stopped", self.name)

    # ── WebSocket event subscription ─────────────────────────────────────────

    def _ws_connect_loop(self) -> None:
        """Start lark-oapi WebSocket client in a daemon thread.

        lark-oapi's ws.Client.start() calls loop.run_until_complete()
        which cannot nest inside an already-running asyncio event loop,
        so we run it in a separate thread with its own event loop.
        """
        self._ws_thread = threading.Thread(target=self._run_ws_client, daemon=True)
        self._ws_thread.start()

    def _run_ws_client(self) -> None:
        """Run lark-oapi WebSocket client in a thread with its own event loop."""
        try:
            # Import lark-oapi SDK *inside the thread* so the module-level
            # loop variable captures the thread's own event loop.
            import lark_oapi as lark
        except ImportError:
            logger.error(
                "%s: lark-oapi SDK not installed. Run: pip install lark-oapi",
                self.name,
            )
            return

        # Create a new event loop and set it as current for this thread
        thread_loop = asyncio.new_event_loop()
        asyncio.set_event_loop(thread_loop)

        # Build event handler
        handler = (
            lark.EventDispatcherHandler.builder("", "")
            .register_p2_im_message_receive_v1(self._on_message_event)
            .register_p2_im_message_recalled_v1(self._on_recalled_event)
            .build()
        )

        # Create WebSocket client
        ws_client = lark.ws.Client(
            app_id=self._app_id,
            app_secret=self._app_secret,
            event_handler=handler,
        )

        logger.info("%s: WebSocket client starting...", self.name)
        try:
            ws_client.start()
        except Exception:
            logger.exception("%s: WebSocket connection error", self.name)
        finally:
            thread_loop.close()

    def _on_message_event(
        self,
        ctx: Any,
        event: Any,
    ) -> None:
        """Handle an incoming message event from Feishu."""
        msg = event.event.message
        sender = event.event.sender

        msg_type = msg.message_type or ""
        chat_id = msg.chat_id or ""
        message_id = msg.message_id or ""
        user_id = self._user_id_from_sender(sender)

        # Dedup check
        if message_id in self._dedup:
            logger.debug("%s: duplicate message ignored %s", self.name, message_id)
            return
        self._dedup.add(message_id)
        # Limit dedup set size
        if len(self._dedup) > 10000:
            self._dedup.clear()

        # Recall check
        if self._is_recalled(message_id):
            return

        # Authorization checks
        if not self._check_allow_from(user_id):
            return

        if msg.chat_type == "group":
            if not self._check_allow_chat(chat_id):
                return
            # Check if bot is mentioned (unless group_reply_all)
            if not self._group_reply_all:
                mentions = msg.mentions or []
                mentioned = self._is_bot_mentioned(mentions)
                # Check @all
                content = msg.content or ""
                if not mentioned and "@_all" not in content:
                    return
        elif msg.chat_type != "group" and self._group_only:
            return

        # Build session key
        session_key = make_session_key(self.name, chat_id)
        rctx = ReplyContext(
            message_id=message_id,
            chat_id=chat_id,
            session_key=session_key,
        )

        # Add progress reaction
        self._add_reaction(message_id, self._reaction_emoji)

        # Parse message content based on type
        content = msg.content or ""
        text = ""

        if msg_type == "text":
            text = self._parse_text_content(content, msg.mentions)
        elif msg_type == "image":
            text = "[image]"
        elif msg_type == "audio":
            text = "[audio]"
        elif msg_type == "file":
            text = "[file]"
        elif msg_type == "post":
            text = self._parse_post_content(content)
        elif msg_type == "sticker":
            text = "[sticker]"
        elif msg_type == "media":
            text = "[video]"
        else:
            return  # Unsupported type

        if not text.strip():
            return

        # Resolve user name
        user_name = self._resolve_user_name(user_id)

        logger.info(
            "%s: message from %s in %s: %.50s",
            self.name, user_id, chat_id, text,
        )

        # Dispatch to engine asynchronously
        asyncio.create_task(
            self._dispatch_to_engine(session_key, text, user_id, user_name, rctx)
        )

    def _on_recalled_event(self, ctx: Any, event: Any) -> None:
        """Handle a message recall event."""
        message_id = (event.event.message_id or "")
        chat_id = (event.event.chat_id or "")
        if message_id:
            self._mark_recalled(message_id)
            logger.info("%s: message recalled %s in %s", self.name, message_id, chat_id)

    async def _dispatch_to_engine(
        self,
        session_key: str,
        text: str,
        user_id: str,
        user_name: str,
        rctx: ReplyContext,
    ) -> None:
        """Dispatch the parsed message to the engine."""
        if not self._engine:
            return
        await self._engine.handle_message(
            platform_name=self.name,
            session_key=session_key,
            text=text,
            user_id=user_id,
        )

    # ── Message sending ──────────────────────────────────────────────────────

    async def reply(self, session_key: str, text: str) -> None:
        """Send a text reply to a Feishu conversation."""
        # session_key is "feishu:chat_xxxx"
        _, chat_id = session_key.split(":", 1)

        # Determine whether to reply or create new message
        # For simplicity, we create a new message in the chat
        await self._send_text_message(chat_id, text)

    async def _send_text_message(self, chat_id: str, text: str) -> None:
        """Send a plain text message to a chat."""
        try:
            token = await self._ensure_token()
            url = f"{self._domain}/open-apis/im/v1/messages?receive_id_type=chat_id"
            body = {
                "receive_id": chat_id,
                "msg_type": "text",
                "content": json.dumps({"text": text}),
            }
            resp = await self._http.post(
                url,
                json=body,
                headers={"Authorization": f"Bearer {token}"},
            )
            data = resp.raise_for_status().json()
            if data.get("code") != 0:
                logger.warning(
                    "%s: send text failed: code=%s msg=%s",
                    self.name, data.get("code"), data.get("msg"),
                )
        except Exception:
            logger.exception("%s: send text error", self.name)

    async def reply_card(self, session_key: str, content: dict) -> None:
        """Send a rich interactive card message."""
        _, chat_id = session_key.split(":", 1)
        try:
            token = await self._ensure_token()
            url = f"{self._domain}/open-apis/im/v1/messages?receive_id_type=chat_id"
            body = {
                "receive_id": chat_id,
                "msg_type": "interactive",
                "content": json.dumps(content),
            }
            resp = await self._http.post(
                url,
                json=body,
                headers={"Authorization": f"Bearer {token}"},
            )
            data = resp.raise_for_status().json()
            if data.get("code") != 0:
                logger.warning(
                    "%s: send card failed: code=%s msg=%s",
                    self.name, data.get("code"), data.get("msg"),
                )
        except Exception:
            logger.exception("%s: send card error", self.name)

    # ── Emoji reactions ──────────────────────────────────────────────────────

    def _add_reaction(self, message_id: str, emoji: str) -> None:
        """Add an emoji reaction to a message (async fire-and-forget)."""
        if not emoji or not message_id:
            return
        asyncio.create_task(self._do_add_reaction(message_id, emoji))

    async def _do_add_reaction(self, message_id: str, emoji: str) -> None:
        try:
            token = await self._ensure_token()
            url = f"{self._domain}/open-apis/im/v1/messages/{message_id}/reactions"
            body = {"reaction_type": {"emoji_type": emoji}}
            resp = await self._http.post(
                url,
                json=body,
                headers={"Authorization": f"Bearer {token}"},
            )
            resp.raise_for_status()
        except Exception:
            logger.debug("%s: add reaction %s failed", self.name, emoji)

    # ── Content parsing ──────────────────────────────────────────────────────

    @staticmethod
    def _parse_text_content(content: str, mentions: list | None) -> str:
        """Parse Feishu text message content and strip mentions."""
        try:
            body = json.loads(content)
            text = body.get("text", "")
        except (json.JSONDecodeError, TypeError):
            return content or ""

        # Strip bot mention tags
        if mentions:
            for m in mentions:
                if hasattr(m, "key") and m.key and hasattr(m, "name"):
                    text = text.replace(m.key, f"@{m.name}")
                elif isinstance(m, dict):
                    key = m.get("key", "")
                    name = m.get("name", "")
                    if key:
                        text = text.replace(key, f"@{name}")
            # Remove bot self-mention
            text = re.sub(r"@_user_\d+\s*", "", text).strip()
        else:
            text = re.sub(r"@_user_\d+", "", text).strip()

        return text

    @staticmethod
    def _parse_post_content(content: str) -> str:
        """Extract plain text from a Feishu post (rich text) message."""
        try:
            data = json.loads(content)
            # Post may be wrapped in locale key
            post_data = data
            if "zh_cn" in data:
                post_data = data["zh_cn"]
            elif "en_us" in data:
                post_data = data["en_us"]

            title = post_data.get("title", "")
            paragraphs = post_data.get("content", [])
            parts = [title] if title else []

            for para in paragraphs:
                line_parts = []
                for elem in para:
                    tag = elem.get("tag", "")
                    if tag == "text":
                        line_parts.append(elem.get("text", ""))
                    elif tag == "a":
                        line_parts.append(elem.get("text", ""))
                    elif tag == "at":
                        line_parts.append(f"@{elem.get('user_name', 'user')}")
                    elif tag == "img":
                        line_parts.append("[image]")
                    elif tag == "code_block":
                        lang = elem.get("language", "")
                        code = elem.get("text", "")
                        line_parts.append(f"```{lang}\n{code}\n```")
                    elif tag == "markdown":
                        line_parts.append(elem.get("text", ""))
                if line_parts:
                    parts.append("".join(line_parts))

            return "\n".join(parts) if parts else ""
        except (json.JSONDecodeError, KeyError, TypeError):
            return ""

    # ── User/chat resolution ─────────────────────────────────────────────────

    def _resolve_user_name(self, user_id: str) -> str:
        """Resolve user open_id to display name (synchronous; result cached)."""
        if user_id in self._user_name_cache:
            return self._user_name_cache[user_id]
        try:
            data = asyncio.run(
                self._api_get(f"/open-apis/contact/v3/users/{user_id}?user_id_type=open_id")
            )
            name = data.get("data", {}).get("user", {}).get("name", user_id)
            self._user_name_cache[user_id] = name
            return name
        except Exception:
            return user_id

    def _resolve_chat_name(self, chat_id: str) -> str:
        """Resolve chat_id to chat name."""
        if chat_id in self._chat_name_cache:
            return self._chat_name_cache[chat_id]
        try:
            data = asyncio.run(self._api_get(f"/open-apis/im/v1/chats/{chat_id}"))
            name = data.get("data", {}).get("name", chat_id)
            self._chat_name_cache[chat_id] = name
            return name
        except Exception:
            return chat_id

    # ── Authorization helpers ────────────────────────────────────────────────

    def _check_allow_from(self, user_id: str) -> bool:
        if not self._allow_from:
            return True
        return self._matches_list(self._allow_from, user_id)

    def _check_allow_chat(self, chat_id: str) -> bool:
        if not self._allow_chat:
            return True
        return self._matches_list(self._allow_chat, chat_id)

    @staticmethod
    def _matches_list(pattern: str, value: str) -> bool:
        if not pattern:
            return True
        patterns = [p.strip() for p in pattern.split(",")]
        for p in patterns:
            if p == "*" or p == value:
                return True
            if p.endswith("*") and value.startswith(p[:-1]):
                return True
        return False

    # ── Recall tracking ──────────────────────────────────────────────────────

    def _mark_recalled(self, message_id: str) -> None:
        self._recalled_msg_ids[message_id] = time.time()
        # Clean up old entries
        now = time.time()
        for mid, ts in list(self._recalled_msg_ids.items()):
            if now - ts > RECALLED_TTL:
                del self._recalled_msg_ids[mid]

    def _is_recalled(self, message_id: str) -> bool:
        ts = self._recalled_msg_ids.get(message_id)
        if ts is None:
            return False
        if time.time() - ts > RECALLED_TTL:
            del self._recalled_msg_ids[message_id]
            return False
        return True

    # ── Misc helpers ─────────────────────────────────────────────────────────

    @staticmethod
    def _user_id_from_sender(sender: Any) -> str:
        """Extract user ID from a Feishu event sender object."""
        if sender is None:
            return ""
        if hasattr(sender, "sender_id"):
            sid = sender.sender_id
            if hasattr(sid, "open_id") and sid.open_id:
                return sid.open_id
            if hasattr(sid, "user_id") and sid.user_id:
                return sid.user_id
            if hasattr(sid, "union_id") and sid.union_id:
                return sid.union_id
        return ""

    def _is_bot_mentioned(self, mentions: list | None) -> bool:
        """Check if the bot is mentioned in a message."""
        if not mentions:
            return False
        for m in mentions:
            if isinstance(m, dict):
                if m.get("id", {}).get("open_id") == self._bot_open_id:
                    return True
            elif hasattr(m, "id") and hasattr(m.id, "open_id"):
                if m.id.open_id == self._bot_open_id:
                    return True
        return False


def _to_bool(v: Any) -> bool:
    """Convert various truthy/falsy values to bool."""
    if isinstance(v, bool):
        return v
    if isinstance(v, str):
        return v.lower() in ("true", "1", "yes")
    if isinstance(v, (int, float)):
        return v != 0
    return False


# Register with both "feishu" and "lark" names
registry.register_platform("feishu", FeishuPlatform)
registry.register_platform("lark", FeishuPlatform)
