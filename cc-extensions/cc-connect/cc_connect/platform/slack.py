"""Slack platform adapter (Socket Mode).

Uses Slack Socket Mode to receive events without a public HTTP endpoint.
Sends messages via the Slack Web API.
"""

from __future__ import annotations

import asyncio
import logging
from typing import TYPE_CHECKING

from cc_connect.core.interfaces import Platform
from cc_connect.core.registry import registry
from cc_connect.platform.base import make_session_key

if TYPE_CHECKING:
    from cc_connect.core.interfaces import Engine

logger = logging.getLogger(__name__)


class SlackPlatform(Platform):
    """Slack adapter using Socket Mode."""

    def __init__(self, bot_token: str = "", app_token: str = "", **kwargs: str) -> None:
        self._bot_token = bot_token or kwargs.get("bot_token", "")
        self._app_token = app_token or kwargs.get("app_token", "")
        self._engine: Engine | None = None
        self._task: asyncio.Task | None = None
        self._running = False

    @property
    def name(self) -> str:
        return "slack"

    async def start(self, engine: Engine) -> None:
        self._engine = engine
        self._running = True
        self._task = asyncio.create_task(self._socket_mode_listener())
        logger.info("slack: platform started")

    async def stop(self) -> None:
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
        logger.info("slack: platform stopped")

    async def reply(self, session_key: str, text: str) -> None:
        """Send a message to a Slack channel."""
        # session_key is "slack:C01234ABCD" (channel ID)
        _, channel = session_key.split(":", 1)
        logger.info("slack: reply to %s: %.80s", channel, text)
        # TODO: Implement actual Slack API call:
        #   from slack_sdk.web.async_client import AsyncWebClient
        #   client = AsyncWebClient(token=self._bot_token)
        #   await client.chat_postMessage(channel=channel, text=text)

    async def reply_card(self, session_key: str, content: dict) -> None:
        """Send a rich Block Kit message."""
        _, channel = session_key.split(":", 1)
        logger.info("slack: card reply to %s", channel)
        # TODO: Implement:
        #   client = AsyncWebClient(token=self._bot_token)
        #   await client.chat_postMessage(channel=channel, blocks=content.get("blocks", []))

    async def _socket_mode_listener(self) -> None:
        """
        Listen for Slack events via Socket Mode.

        In production, use slack-bolt's SocketModeHandler:

            from slack_bolt.adapter.socket_mode.async_handler import AsyncSocketModeHandler
            from slack_bolt.async_app import AsyncApp

            app = AsyncApp(token=self._bot_token)

            @app.event("message")
            async def handle_message(event, say):
                channel = event["channel"]
                text = event.get("text", "")
                session_key = make_session_key("slack", channel)
                if text.startswith("<@"):
                    # Bot mention — strip it
                    text = text.split(">", 1)[-1].strip()
                await self._engine.handle_message("slack", session_key, text)

            handler = AsyncSocketModeHandler(app, self._app_token)
            await handler.start_async()
        """
        try:
            while self._running:
                # Placeholder: In production this blocks on Socket Mode connection
                await asyncio.sleep(1)
        except asyncio.CancelledError:
            pass
        logger.info("slack: socket mode listener stopped")


# Register
registry.register_platform("slack", SlackPlatform)
