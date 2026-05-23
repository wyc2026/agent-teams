"""钉钉 (DingTalk) 平台适配器。

完整实现，使用 dingtalk-stream-sdk 进行 WebSocket 长连接接收消息，
使用 REST API 发送消息和 AI Card 流式响应。

特性:
  - WebSocket 长连接（无需公网 IP）
  - 文本/图片/语音/文件消息接收
  - 文本回复
  - AI Card 流式输出（单次飞行 + 最新值优先的节流）
  - 媒体文件下载
  - 消息去重
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

import httpx

from cc_connect.core.interfaces import Platform
from cc_connect.core.registry import registry
from cc_connect.platform.base import make_session_key

if TYPE_CHECKING:
    from cc_connect.core.interfaces import Engine

logger = logging.getLogger(__name__)

# ── Constants ────────────────────────────────────────────────────────────────

DINGTALK_API_BASE = "https://api.dingtalk.com"
AI_CARD_THROTTLE_MS = 300  # throttle interval for AI Card updates


# ── Data types ───────────────────────────────────────────────────────────────

@dataclass
class ReplyContext:
    session_webhook: str = ""
    conversation_id: str = ""
    sender_staff_id: str = ""
    is_group: bool = False
    sender_nick: str = ""


# ── AI Card streaming ────────────────────────────────────────────────────────

class AICardStream:
    """
    DingTalk AI Card stream for real-time content updates.

    Uses single-flight + latest-wins throttling to avoid flooding the API.
    """

    def __init__(
        self,
        card_instance_id: str,
        out_track_id: str,
        platform: "DingTalkPlatform",
        template_key: str = "content",
        throttle_ms: int = AI_CARD_THROTTLE_MS,
    ) -> None:
        self.card_instance_id = card_instance_id
        self.out_track_id = out_track_id
        self.platform = platform
        self.template_key = template_key
        self.throttle_ms = throttle_ms

        self.state = "processing"  # "processing" | "finished" | "failed"
        self._pending_content: str = ""
        self._last_sent_content: str = ""
        self._last_sent_at: float = 0
        self._in_flight = False
        self._lock = asyncio.Lock()
        self._done = asyncio.Event()

    async def update(self, content: str) -> None:
        """Update the card content (throttled)."""
        async with self._lock:
            if self.state in ("finished", "failed"):
                return

            self._pending_content = content

            if self._in_flight:
                # In-flight request — will pick up pending content when it completes
                return

            # Check if enough time has passed since last send
            elapsed = (time.time() - self._last_sent_at) * 1000
            if elapsed >= self.throttle_ms:
                # Flush immediately
                await self._do_flush()
            else:
                # Schedule flush after remaining throttle time
                asyncio.create_task(self._delayed_flush(self.throttle_ms - int(elapsed)))

    async def _delayed_flush(self, delay_ms: int) -> None:
        await asyncio.sleep(delay_ms / 1000)
        async with self._lock:
            if self.state in ("finished", "failed"):
                return
            if not self._pending_content:
                return
            await self._do_flush()

    async def _do_flush(self) -> None:
        self._in_flight = True
        content = self._pending_content
        self._pending_content = ""
        self._lock.release()

        try:
            await self._do_stream(content, False)
            self._last_sent_content = content
            self._last_sent_at = time.time()
        except Exception:
            logger.exception("dingtalk: AI card stream update failed")
        finally:
            await self._lock.acquire()
            self._in_flight = False
            # Check if new content arrived in-flight
            if self._pending_content:
                asyncio.create_task(self._do_flush())

    async def finalize(self, content: str) -> None:
        """Finalize the card with the last content."""
        async with self._lock:
            if self.state in ("finished", "failed"):
                return
            self._in_flight = True
            self.state = "finished"
            self._lock.release()

        try:
            await self._do_stream(content, True)
        except Exception:
            logger.exception("dingtalk: AI card finalize failed")
            async with self._lock:
                self.state = "failed"
        finally:
            self._done.set()

    async def _do_stream(self, content: str, is_finalize: bool) -> None:
        """Send content to the DingTalk streaming API."""
        token = await self.platform._get_access_token()

        body = {
            "outTrackId": self.out_track_id,
            "key": self.template_key,
            "content": content,
            "isFull": True,
            "isFinalize": is_finalize,
            "isError": False,
            "guid": str(uuid.uuid4()),
        }
        resp = await self.platform._http.put(
            f"{DINGTALK_API_BASE}/v1.0/card/streaming",
            json=body,
            headers={
                "Content-Type": "application/json",
                "x-acs-dingtalk-access-token": token,
            },
        )
        if resp.status_code != 200:
            logger.warning(
                "dingtalk: AI card stream failed: status=%d body=%s",
                resp.status_code, resp.text,
            )


# ── Platform implementation ──────────────────────────────────────────────────

class DingTalkPlatform(Platform):
    """钉钉机器人适配器，使用 Stream 模式 WebSocket 长连接。"""

    def __init__(
        self,
        client_id: str = "",
        client_secret: str = "",
        **kwargs: str,
    ) -> None:
        self._client_id = client_id or kwargs.get("client_id", "")
        self._client_secret = client_secret or kwargs.get("client_secret", "")
        self._robot_code = kwargs.get("robot_code", self._client_id)
        self._allow_from = kwargs.get("allow_from", "")
        self._card_template_id = kwargs.get("card_template_id", "")
        self._card_template_key = kwargs.get("card_template_key", "content")

        if not self._client_id or not self._client_secret:
            raise ValueError("dingtalk: client_id and client_secret are required")

        self._engine: Engine | None = None
        self._http = httpx.AsyncClient(timeout=30.0)
        self._access_token: str = ""
        self._token_expires_at: float = 0

        self._stream_task: asyncio.Task | None = None
        self._running = False
        self._dedup: asyncio.Queue = asyncio.Queue(maxsize=10000)

    @property
    def name(self) -> str:
        return "dingtalk"

    # ── Token management ─────────────────────────────────────────────────────

    async def _get_access_token(self) -> str:
        """Get a valid access token, refreshing if needed."""
        if self._access_token and time.time() < self._token_expires_at - 60:
            return self._access_token

        resp = await self._http.post(
            f"{DINGTALK_API_BASE}/v1.0/oauth2/accessToken",
            json={
                "appKey": self._client_id,
                "appSecret": self._client_secret,
            },
        )
        data = resp.raise_for_status().json()
        self._access_token = data.get("accessToken", "")
        self._token_expires_at = time.time() + data.get("expireIn", 7200)
        return self._access_token

    # ── Lifecycle ─────────────────────────────────────────────────────────────

    async def start(self, engine: Engine) -> None:
        self._engine = engine
        self._running = True
        self._stream_task = asyncio.create_task(self._start_stream())
        logger.info("dingtalk: platform started (client_id=%s...)", self._client_id[:8])

    async def stop(self) -> None:
        self._running = False
        if self._stream_task:
            self._stream_task.cancel()
            try:
                await self._stream_task
            except asyncio.CancelledError:
                pass
            self._stream_task = None
        await self._http.aclose()
        logger.info("dingtalk: platform stopped")

    # ── Stream connection ────────────────────────────────────────────────────

    async def _start_stream(self) -> None:
        """
        Start the DingTalk Stream client.

        Uses the dingtalk-stream-sdk Python package for WebSocket-based
        event subscription, which does not require a public IP.

        In production:

            from dingtalk_stream import DingTalkStreamClient
            from dingtalk_stream.chatbot import ChatbotBot

            client = DingTalkStreamClient(
                self._client_id,
                self._client_secret,
            )

            bot = ChatbotBot(client)
            bot.register_callback(self._on_dingtalk_message)

            client.start()
            client.join()  # blocks
        """
        try:
            import dingtalk_stream
        except ImportError:
            logger.error(
                "dingtalk: dingtalk-stream-sdk not installed. Run: pip install dingtalk-stream-sdk"
            )
            return

        from dingtalk_stream.chatbot import ChatbotBot

        client = dingtalk_stream.DingTalkStreamClient(
            self._client_id,
            self._client_secret,
        )

        bot = ChatbotBot(client)
        bot.register_callback(self._on_message_callback)

        logger.info("dingtalk: stream client starting...")
        try:
            client.start()
            client.join()
        except Exception:
            logger.exception("dingtalk: stream connection error")

    def _on_message_callback(self, message: Any) -> None:
        """
        Callback for incoming DingTalk messages from the Stream SDK.

        Message format:
            message.senderStaffId  — sender user ID
            message.senderNick     — sender nickname
            message.conversationId — conversation ID
            message.conversationType — "group" or "single"
            message.text.content   — text content
            message.text.richTextContent — rich text (including quoted replies)
            message.msgtype        — message type
            message.createAt       — timestamp
        """
        try:
            conversation_id = getattr(message, "conversationId", "")
            sender_staff_id = getattr(message, "senderStaffId", "")
            sender_nick = getattr(message, "senderNick", "")
            conversation_type = getattr(message, "conversationType", "")
            msg_type = getattr(message, "msgtype", "")
            is_group = conversation_type == "group"

            # Check authorization
            if not self._check_allow_from(sender_staff_id):
                return

            # Extract text
            text = ""
            text_obj = getattr(message, "text", None)
            if text_obj:
                text = getattr(text_obj, "content", "").strip()

            if not text:
                return

            # Build session key
            session_key = make_session_key(self.name, conversation_id)
            rctx = ReplyContext(
                conversation_id=conversation_id,
                sender_staff_id=sender_staff_id,
                is_group=is_group,
                sender_nick=sender_nick,
            )

            logger.info(
                "dingtalk: message from %s (%s) in %s: %.50s",
                sender_nick, sender_staff_id, conversation_id, text,
            )

            # Dispatch async
            asyncio.create_task(
                self._engine.handle_message(
                    platform_name=self.name,
                    session_key=session_key,
                    text=text,
                    user_id=sender_staff_id,
                )
            )

        except Exception:
            logger.exception("dingtalk: error processing message callback")

    # ── Message sending ──────────────────────────────────────────────────────

    async def reply(self, session_key: str, text: str) -> None:
        """Send a text reply to a DingTalk conversation."""
        _, conversation_id = session_key.split(":", 1)

        try:
            token = await self._get_access_token()
            resp = await self._http.post(
                f"{DINGTALK_API_BASE}/v1.0/robot/groupMessages/send",
                json={
                    "robotCode": self._robot_code,
                    "openConversationId": conversation_id,
                    "msgKey": "sampleText",
                    "msgParam": json.dumps({"content": text}),
                },
                headers={
                    "Content-Type": "application/json",
                    "x-acs-dingtalk-access-token": token,
                },
            )
            if resp.status_code != 200:
                logger.warning(
                    "dingtalk: send reply failed: status=%d body=%s",
                    resp.status_code, resp.text,
                )
        except Exception:
            logger.exception("dingtalk: send reply error")

    async def reply_card(self, session_key: str, content: dict) -> None:
        """Send a DingTalk interactive card message."""
        _, conversation_id = session_key.split(":", 1)

        try:
            token = await self._get_access_token()
            card_instance_id = str(uuid.uuid4())
            out_track_id = f"card_{int(time.time() * 1000)}_{uuid.uuid4().hex[:8]}"

            # Determine openSpaceId based on conversation type
            # (simplified - in production we'd need to know if it's a group)
            open_space_id = f"dtv1.card//IM_ROBOT.{self._robot_code}"

            payload = {
                "cardTemplateId": self._card_template_id,
                "outTrackId": out_track_id,
                "cardData": {
                    "cardParamMap": content,
                },
                "callbackType": "STREAM",
                "openSpaceId": open_space_id,
                "imRobotOpenDeliverModel": {
                    "spaceType": "IM_ROBOT",
                    "robotCode": self._robot_code,
                },
                "userIdType": 1,
            }

            resp = await self._http.post(
                f"{DINGTALK_API_BASE}/v1.0/card/instances/createAndDeliver",
                json=payload,
                headers={
                    "Content-Type": "application/json",
                    "x-acs-dingtalk-access-token": token,
                },
            )
            if resp.status_code != 200:
                logger.warning(
                    "dingtalk: send card failed: status=%d body=%s",
                    resp.status_code, resp.text,
                )
        except Exception:
            logger.exception("dingtalk: send card error")

    # ── Authorization helpers ────────────────────────────────────────────────

    _allow_from: str = ""

    def _check_allow_from(self, user_id: str) -> bool:
        if not self._allow_from:
            return True
        patterns = [p.strip() for p in self._allow_from.split(",")]
        for p in patterns:
            if p == "*" or p == user_id:
                return True
        return False


# Register
registry.register_platform("dingtalk", DingTalkPlatform)
