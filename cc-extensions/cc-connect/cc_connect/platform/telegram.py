"""Telegram bot platform adapter.

Uses long-polling to receive updates and sends messages via the Bot API.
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


class TelegramPlatform(Platform):
    """Telegram bot adapter using long polling."""

    def __init__(self, bot_token: str = "", **kwargs: str) -> None:
        self._bot_token = bot_token or kwargs.get("bot_token", "")
        self._engine: Engine | None = None
        self._task: asyncio.Task | None = None
        self._running = False
        self._offset = 0  # update_id offset for polling

    @property
    def name(self) -> str:
        return "telegram"

    async def start(self, engine: Engine) -> None:
        self._engine = engine
        self._running = True
        self._task = asyncio.create_task(self._poll_loop())
        logger.info("telegram: platform started")

    async def stop(self) -> None:
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
        logger.info("telegram: platform stopped")

    async def reply(self, session_key: str, text: str) -> None:
        """Send a text reply to a Telegram chat."""
        # session_key is "telegram:chat_id"
        _, chat_id_str = session_key.split(":", 1)
        logger.info("telegram: reply to %s: %.80s", chat_id_str, text)
        # TODO: Implement actual Telegram API call:
        #   url = f"https://api.telegram.org/bot{self._bot_token}/sendMessage"
        #   async with httpx.AsyncClient() as client:
        #       await client.post(url, json={
        #           "chat_id": int(chat_id_str),
        #           "text": text,
        #           "parse_mode": "Markdown",
        #       })

    async def _poll_loop(self) -> None:
        """
        Poll Telegram for new messages.

        In production, use python-telegram-bot's Application:

            from telegram.ext import Application, MessageHandler, filters

            async def handle_message(update, context):
                chat_id = update.effective_chat.id
                text = update.message.text
                session_key = make_session_key("telegram", str(chat_id))
                await self._engine.handle_message("telegram", session_key, text)

            app = Application.builder().token(self._bot_token).build()
            app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_message))
            await app.initialize()
            await app.start()
            await app.updater.start_polling()
        """
        try:
            while self._running:
                # Placeholder: In production this blocks on polling
                await asyncio.sleep(1)
        except asyncio.CancelledError:
            pass
        logger.info("telegram: poll loop stopped")


# Register
registry.register_platform("telegram", TelegramPlatform)
