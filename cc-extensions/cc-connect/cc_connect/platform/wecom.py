"""企业微信 (WeCom) 平台适配器。

两种模式:
  1. WebSocket 长连接模式（推荐）— 无需公网 IP，无需消息加密
  2. HTTP 回调模式 — 需要公网 IP + AES 加解密 + 签名验证

特性:
  - 文本消息接收与发送
  - 图片/文件上传与发送
  - WebSocket 心跳保活
  - 发送确认等待
  - 消息去重
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import struct
import time
import uuid
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

import httpx
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

from cc_connect.core.interfaces import Platform
from cc_connect.core.registry import registry
from cc_connect.platform.base import make_session_key

if TYPE_CHECKING:
    from cc_connect.core.interfaces import Engine

logger = logging.getLogger(__name__)

# ── Constants ────────────────────────────────────────────────────────────────

WECOM_API_BASE = "https://qyapi.weixin.qq.com"
WS_ENDPOINT = "wss://openws.work.weixin.qq.com"
WS_PING_INTERVAL = 25  # seconds
WS_ACK_TIMEOUT = 5  # seconds
WS_MAX_BACKOFF = 30  # seconds
RECALLED_TTL = 600


# ── Data types ───────────────────────────────────────────────────────────────

@dataclass
class WSFrame:
    """WebSocket protocol frame for WeCom bot."""

    cmd: str = ""
    headers: dict = field(default_factory=lambda: {"req_id": ""})
    body: dict = field(default_factory=dict)
    errcode: int | None = None
    errmsg: str = ""

    @classmethod
    def from_dict(cls, data: dict) -> "WSFrame":
        return cls(
            cmd=data.get("cmd", ""),
            headers=data.get("headers", {}),
            body=data.get("body", {}),
            errcode=data.get("errcode"),
            errmsg=data.get("errmsg", ""),
        )

    def to_dict(self) -> dict:
        d: dict = {}
        if self.cmd:
            d["cmd"] = self.cmd
        if self.headers:
            d["headers"] = self.headers
        if self.body:
            d["body"] = self.body
        if self.errcode is not None:
            d["errcode"] = self.errcode
        if self.errmsg:
            d["errmsg"] = self.errmsg
        return d


# ── WXBizMsgCrypt (AES decryption for HTTP callback mode) ────────────────────

class WXBizMsgCrypt:
    """WeChat Work message encryption/decryption (PKCS7/AES-256-CBC)."""

    def __init__(self, token: str, encoding_aes_key: str, corp_id: str) -> None:
        self.token = token
        self.corp_id = corp_id
        # AES key is base64-decoded encoding_aes_key + "="
        self.aes_key = _b64_decode(encoding_aes_key + "=")

    def decrypt(self, encrypted: str) -> str:
        """Decrypt an encrypted message. Returns XML string."""
        raw = _b64_decode(encrypted)
        cipher = Cipher(algorithms.AES(self.aes_key), modes.CBC(self.aes_key[:16]))
        decryptor = cipher.decryptor()
        padded = decryptor.update(raw) + decryptor.finalize()
        # Remove PKCS7 padding
        pad_len = padded[-1]
        content = padded[:-pad_len]
        # Extract: 16 bytes network order + xml
        msg_len = struct.unpack(">I", content[:4])[0]
        xml_content = content[4:4 + msg_len]
        receive_id = content[4 + msg_len:].decode("utf-8")
        if receive_id != self.corp_id:
            raise ValueError(f"corp_id mismatch: {receive_id} != {self.corp_id}")
        return xml_content.decode("utf-8")

    def verify_signature(self, signature: str, timestamp: str, nonce: str, encrypted: str) -> bool:
        """Verify the SHA1 signature of a message."""
        arr = sorted([self.token, timestamp, nonce, encrypted])
        expected = hashlib.sha1("".join(arr).encode("utf-8")).hexdigest()
        return expected == signature


def _b64_decode(s: str) -> bytes:
    import base64
    return base64.b64decode(s)


# ── WebSocket platform (recommended) ────────────────────────────────────────

class WeComWSPlatform(Platform):
    """
    企业微信智能机器人 WebSocket 长连接适配器。

    无需公网 IP，无需消息加密，通过 WebSocket 直连企业微信服务器。
    """

    def __init__(self, bot_id: str = "", secret: str = "", **kwargs: str) -> None:
        self._bot_id = bot_id or kwargs.get("bot_id", "")
        self._secret = secret or kwargs.get("secret", "")
        self._allow_from = kwargs.get("allow_from", "")

        if not self._bot_id or not self._secret:
            raise ValueError("wecom: bot_id and secret are required for WS mode")

        self._engine: Engine | None = None
        self._ws: Any = None  # websocket connection
        self._running = False
        self._req_seq: int = 0
        self._pending_acks: dict[str, asyncio.Future] = {}
        self._loop = asyncio.get_event_loop()

        # Connector and tasks
        self._ws_task: asyncio.Task | None = None
        self._ping_task: asyncio.Task | None = None
        self._dedup: set[str] = set()

    @property
    def name(self) -> str:
        return "wecom"

    # ── Lifecycle ────────────────────────────────────────────────────────────

    async def start(self, engine: Engine) -> None:
        self._engine = engine
        self._running = True
        self._ws_task = asyncio.create_task(self._ws_connect_loop())
        logger.info("wecom-ws: platform started (bot_id=%s)", self._bot_id)

    async def stop(self) -> None:
        self._running = False
        if self._ping_task:
            self._ping_task.cancel()
            self._ping_task = None
        if self._ws_task:
            self._ws_task.cancel()
            try:
                await self._ws_task
            except asyncio.CancelledError:
                pass
            self._ws_task = None
        if self._ws:
            await self._ws.close()
            self._ws = None
        logger.info("wecom-ws: platform stopped")

    # ── WebSocket connect loop with reconnection ─────────────────────────────

    async def _ws_connect_loop(self) -> None:
        """Main WebSocket connection loop with auto-reconnect."""
        import websockets

        backoff = 1
        while self._running:
            try:
                self._ws = await websockets.connect(
                    WS_ENDPOINT,
                    ping_interval=20,
                    ping_timeout=10,
                    close_timeout=5,
                )

                # Authenticate
                auth_frame = WSFrame(
                    cmd="auth",
                    headers={"req_id": self._next_req_id()},
                    body={"aibot_id": self._bot_id, "secret": self._secret},
                )
                await self._ws.send(json.dumps(auth_frame.to_dict()))

                # Wait for auth response
                resp = await asyncio.wait_for(self._ws.recv(), timeout=10)
                auth_resp = WSFrame.from_dict(json.loads(resp))

                if auth_resp.errcode and auth_resp.errcode != 0:
                    logger.error(
                        "wecom-ws: auth failed: errcode=%d errmsg=%s",
                        auth_resp.errcode, auth_resp.errmsg,
                    )
                    await asyncio.sleep(30)
                    continue

                logger.info("wecom-ws: authenticated, bot_id=%s", self._bot_id)
                backoff = 1  # Reset backoff

                # Start ping task
                self._ping_task = asyncio.create_task(self._ping_loop())

                # Message receive loop
                await self._ws_recv_loop()

            except asyncio.CancelledError:
                break
            except Exception:
                logger.exception("wecom-ws: connection error, reconnecting in %ds", backoff)
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2, WS_MAX_BACKOFF)

        logger.info("wecom-ws: connection loop ended")

    async def _ws_recv_loop(self) -> None:
        """Process incoming WebSocket frames."""
        async for raw in self._ws:
            try:
                frame = WSFrame.from_dict(json.loads(raw))

                # Handle ack frames
                req_id = (frame.headers or {}).get("req_id", "")
                if req_id and req_id in self._pending_acks:
                    future = self._pending_acks.pop(req_id)
                    if not future.done():
                        future.set_result(frame)
                    continue

                # Handle message callbacks
                if frame.cmd == "aibot_msg_callback":
                    await self._handle_msg_callback(frame)
                elif frame.cmd == "pong":
                    pass  # Heartbeat response, nothing to do

            except json.JSONDecodeError:
                logger.warning("wecom-ws: invalid JSON frame: %.100s", raw)
            except Exception:
                logger.exception("wecom-ws: error processing frame")

    async def _ping_loop(self) -> None:
        """Send periodic ping frames to keep the connection alive."""
        try:
            while self._running and self._ws:
                await asyncio.sleep(WS_PING_INTERVAL)
                try:
                    ping_frame = WSFrame(
                        cmd="ping",
                        headers={"req_id": self._next_req_id()},
                    )
                    await self._ws.send(json.dumps(ping_frame.to_dict()))
                except Exception:
                    logger.warning("wecom-ws: ping failed")
                    break
        except asyncio.CancelledError:
            pass

    # ── Message handling ─────────────────────────────────────────────────────

    async def _handle_msg_callback(self, frame: WSFrame) -> None:
        """Process an incoming message callback frame."""
        body = frame.body
        if not body:
            return

        msg_id = body.get("msgid", "")
        chat_id = body.get("chatid", "")
        chat_type = body.get("chattype", "single")
        msg_type = body.get("msgtype", "")
        req_id = (frame.headers or {}).get("req_id", "")

        # User info
        from_data = body.get("from", {})
        user_id = from_data.get("userid", "") if isinstance(from_data, dict) else ""

        # Check authorization
        if not self._check_allow_from(user_id):
            return

        # Extract text
        text = ""
        if msg_type == "text":
            text_obj = body.get("text", {})
            if isinstance(text_obj, dict):
                text = text_obj.get("content", "")
        elif msg_type == "voice":
            voice_obj = body.get("voice", {})
            if isinstance(voice_obj, dict):
                text = voice_obj.get("text") or voice_obj.get("content", "")
                if text:
                    text = f"[语音]: {text}" if text != "[语音]" else text
        elif msg_type == "image":
            text = "[图片]"
        elif msg_type == "file":
            text = "[文件]"

        if not text.strip():
            return

        # Build session key
        session_key = make_session_key(self.name, chat_id)

        logger.info(
            "wecom-ws: message from %s in %s: %.50s",
            user_id, chat_id, text,
        )

        # Dispatch to engine
        await self._engine.handle_message(
            platform_name=self.name,
            session_key=session_key,
            text=text,
            user_id=user_id,
        )

    # ── Reply ────────────────────────────────────────────────────────────────

    async def reply(self, session_key: str, text: str) -> None:
        """Send a text reply via WebSocket."""
        _, chat_id = session_key.split(":", 1)

        if not self._ws:
            logger.warning("wecom-ws: not connected, cannot reply")
            return

        req_id = self._next_req_id()
        send_frame = WSFrame(
            cmd="aibot_send_msg",
            headers={"req_id": req_id},
            body={
                "chatid": chat_id,
                "msgtype": "text",
                "text": {"content": text},
            },
        )

        # Create ack future
        ack_future = self._loop.create_future()
        self._pending_acks[req_id] = ack_future

        try:
            await self._ws.send(json.dumps(send_frame.to_dict()))
            # Wait for ack
            await asyncio.wait_for(ack_future, timeout=WS_ACK_TIMEOUT)
        except asyncio.TimeoutError:
            logger.warning("wecom-ws: send ack timeout for %s", req_id)
        except Exception:
            logger.exception("wecom-ws: send error")
        finally:
            self._pending_acks.pop(req_id, None)

    # ── Helpers ──────────────────────────────────────────────────────────────

    def _next_req_id(self) -> str:
        self._req_seq += 1
        return f"py_{int(time.time() * 1000)}_{self._req_seq}"

    def _check_allow_from(self, user_id: str) -> bool:
        if not self._allow_from:
            return True
        patterns = [p.strip() for p in self._allow_from.split(",")]
        for p in patterns:
            if p == "*" or p == user_id:
                return True
        return False


# ── HTTP Callback platform (legacy mode) ────────────────────────────────────

class WeComCallbackPlatform(Platform):
    """
    企业微信 HTTP 回调模式适配器。

    需要公网 IP 和配置回调 URL，支持 AES 加解密和签名验证。
    """

    def __init__(
        self,
        corp_id: str = "",
        corp_secret: str = "",
        agent_id: str = "",
        **kwargs: str,
    ) -> None:
        self._corp_id = corp_id or kwargs.get("corp_id", "")
        self._corp_secret = corp_secret or kwargs.get("corp_secret", "")
        self._agent_id = agent_id or kwargs.get("agent_id", "")
        self._token = kwargs.get("token", "")
        self._encoding_aes_key = kwargs.get("encoding_aes_key", "")
        self._port = int(kwargs.get("port", 8080))
        self._callback_path = kwargs.get("callback_path", "/wecom/callback")
        self._allow_from = kwargs.get("allow_from", "")

        if not self._corp_id or not self._corp_secret:
            raise ValueError("wecom-callback: corp_id and corp_secret are required")

        self._engine: Engine | None = None
        self._http_client = httpx.AsyncClient(timeout=30.0)
        self._access_token: str = ""
        self._token_expires_at: float = 0

        self._crypt: WXBizMsgCrypt | None = None
        if self._token and self._encoding_aes_key:
            self._crypt = WXBizMsgCrypt(self._token, self._encoding_aes_key, self._corp_id)

        self._server: Any = None
        self._dedup: set[str] = set()

    @property
    def name(self) -> str:
        return "wecom"

    # ── Token ────────────────────────────────────────────────────────────────

    async def _get_token(self) -> str:
        if self._access_token and time.time() < self._token_expires_at - 60:
            return self._access_token
        resp = await self._http_client.get(
            f"{WECOM_API_BASE}/cgi-bin/gettoken",
            params={"corpid": self._corp_id, "corpsecret": self._corp_secret},
        )
        data = resp.raise_for_status().json()
        self._access_token = data.get("access_token", "")
        self._token_expires_at = time.time() + data.get("expires_in", 7200)
        return self._access_token

    # ── Lifecycle ────────────────────────────────────────────────────────────

    async def start(self, engine: Engine) -> None:
        self._engine = engine
        self._running = True

        # Start HTTP server
        from aiohttp import web

        app = web.Application()
        app.router.add_get(self._callback_path, self._handle_verify)
        app.router.add_post(self._callback_path, self._handle_callback)

        runner = web.AppRunner(app)
        await runner.setup()
        self._server = web.TCPSite(runner, "0.0.0.0", self._port)
        await self._server.start()

        logger.info(
            "wecom-callback: server started on :%d%s",
            self._port, self._callback_path,
        )

    async def stop(self) -> None:
        self._running = False
        if self._server:
            await self._server.stop()
        await self._http_client.aclose()
        logger.info("wecom-callback: platform stopped")

    # ── HTTP handlers ────────────────────────────────────────────────────────

    async def _handle_verify(self, request: Any) -> Any:
        """
        Handle WeChat Work URL verification GET request.

        Query params: msg_signature, timestamp, nonce, echostr
        Response: decrypted echostr
        """
        from aiohttp import web

        msg_signature = request.query.get("msg_signature", "")
        timestamp = request.query.get("timestamp", "")
        nonce = request.query.get("nonce", "")
        echostr = request.query.get("echostr", "")

        if not self._crypt:
            return web.Response(text=echostr)

        if not self._crypt.verify_signature(msg_signature, timestamp, nonce, echostr):
            logger.warning("wecom-callback: signature verification failed")
            return web.Response(status=403, text="signature verification failed")

        # Decrypt echostr
        try:
            raw = _b64_decode(echostr)
            cipher = Cipher(
                algorithms.AES(self._crypt.aes_key),
                modes.CBC(self._crypt.aes_key[:16]),
            )
            decryptor = cipher.decryptor()
            padded = decryptor.update(raw) + decryptor.finalize()
            pad_len = padded[-1]
            content = padded[:-pad_len]
            # Extract: 16 bytes network order length + xml + receive_id
            msg_len = struct.unpack(">I", content[:4])[0]
            xml_content = content[4:4 + msg_len]
            return web.Response(text=xml_content.decode("utf-8"))
        except Exception:
            logger.exception("wecom-callback: decrypt echostr failed")
            return web.Response(status=400, text="decrypt failed")

    async def _handle_callback(self, request: Any) -> Any:
        """
        Handle incoming WeChat Work message POST.

        Body is encrypted XML. After decryption, parse and dispatch.
        """
        from aiohttp import web

        msg_signature = request.query.get("msg_signature", "")
        timestamp = request.query.get("timestamp", "")
        nonce = request.query.get("nonce", "")

        body = await request.text()

        # Parse encrypted XML
        import xml.etree.ElementTree as ET

        try:
            root = ET.fromstring(body)
            encrypt_elem = root.find("Encrypt")
            if encrypt_elem is None or encrypt_elem.text is None:
                return web.Response(text="success")
            encrypted = encrypt_elem.text
        except ET.ParseError:
            logger.warning("wecom-callback: invalid XML")
            return web.Response(text="success")

        # Verify signature
        if self._crypt and not self._crypt.verify_signature(
            msg_signature, timestamp, nonce, encrypted
        ):
            logger.warning("wecom-callback: signature verification failed")
            return web.Response(text="success")  # Keep returning success

        # Decrypt
        try:
            if self._crypt:
                xml_msg = self._crypt.decrypt(encrypted)
            else:
                xml_msg = encrypted
        except Exception:
            logger.exception("wecom-callback: decrypt failed")
            return web.Response(text="success")

        # Parse message XML
        try:
            msg_root = ET.fromstring(xml_msg)
            msg_type_elem = msg_root.find("MsgType")
            if msg_type_elem is None:
                return web.Response(text="success")
            msg_type = msg_type_elem.text or ""

            from_user = msg_root.findtext("FromUserName", "")
            content = msg_root.findtext("Content", "")
            msg_id = msg_root.findtext("MsgId", "")

            # Dedup check
            if msg_id in self._dedup:
                return web.Response(text="success")
            self._dedup.add(msg_id)
            if len(self._dedup) > 10000:
                self._dedup.clear()

            if not self._check_allow_from(from_user):
                return web.Response(text="success")

            session_key = make_session_key(self.name, from_user)

            logger.info(
                "wecom-callback: message from %s: %.50s",
                from_user, content,
            )

            asyncio.create_task(
                self._engine.handle_message(
                    platform_name=self.name,
                    session_key=session_key,
                    text=content,
                    user_id=from_user,
                )
            )
        except Exception:
            logger.exception("wecom-callback: error processing message")

        return web.Response(text="success")

    # ── Reply ────────────────────────────────────────────────────────────────

    async def reply(self, session_key: str, text: str) -> None:
        """Send a text reply via WeChat Work API."""
        _, user_id = session_key.split(":", 1)

        try:
            token = await self._get_token()
            resp = await self._http_client.post(
                f"{WECOM_API_BASE}/cgi-bin/message/send",
                params={"access_token": token},
                json={
                    "touser": user_id,
                    "msgtype": "text",
                    "agentid": self._agent_id,
                    "text": {"content": text},
                    "safe": 0,
                    "enable_id_trans": 0,
                    "enable_duplicate_check": 0,
                    "duplicate_check_interval": 1800,
                },
            )
            data = resp.raise_for_status().json()
            if data.get("errcode") != 0:
                logger.warning(
                    "wecom-callback: send reply failed: errcode=%d errmsg=%s",
                    data.get("errcode"), data.get("errmsg"),
                )
        except Exception:
            logger.exception("wecom-callback: send reply error")

    # ── Authorization ────────────────────────────────────────────────────────

    def _check_allow_from(self, user_id: str) -> bool:
        if not self._allow_from:
            return True
        patterns = [p.strip() for p in self._allow_from.split(",")]
        for p in patterns:
            if p == "*" or p == user_id:
                return True
        return False


# Register both modes
registry.register_platform("wecom", WeComWSPlatform)
registry.register_platform("wecom_ws", WeComWSPlatform)
registry.register_platform("wecom_callback", WeComCallbackPlatform)
