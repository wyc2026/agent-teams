"""Codex CLI agent adapter.

Codex CLI (by OpenAI) is a terminal-based coding agent. Like Claude Code,
it runs in a PTY and accepts text prompts via stdin.
"""

from __future__ import annotations

import asyncio
import logging
import os
from typing import AsyncIterator

from cc_connect.agent.base import PtyProcess
from cc_connect.core.interfaces import Agent, AgentSession, Event
from cc_connect.core.registry import registry

logger = logging.getLogger(__name__)


class CodexSession(AgentSession):
    """A running Codex CLI session managed via PTY."""

    def __init__(self, session_id: str, work_dir: str, model: str = "") -> None:
        self.session_id = session_id
        self._work_dir = work_dir
        self._model = model
        self._proc: PtyProcess | None = None
        self._reader_task: asyncio.Task | None = None
        self._event_queue: asyncio.Queue[Event] = asyncio.Queue()
        self._stopped = False
        self._buffer = ""

    async def _build_cmd(self) -> list[str]:
        cmd = ["codex"]
        if self._model:
            cmd.extend(["--model", self._model])
        return cmd

    async def start(self) -> None:
        cmd = await self._build_cmd()
        self._proc = PtyProcess(cmd, cwd=self._work_dir)
        await self._proc.start()
        await self._proc.set_winsize(40, 120)

        self._reader_task = asyncio.create_task(self._reader_loop())
        logger.info("codex: session %s started", self.session_id[:8])

    async def _reader_loop(self) -> None:
        try:
            while not self._stopped:
                try:
                    data = await asyncio.wait_for(self._proc.read(), timeout=0.5)
                    if not data:
                        await asyncio.sleep(0.05)
                        continue
                    text = data.decode("utf-8", errors="replace")
                    self._buffer += text

                    # Look for a prompt indicator to know when Codex is ready
                    if text.strip():
                        await self._event_queue.put(
                            Event(type="text", content=text.strip())
                        )

                except asyncio.TimeoutError:
                    if self._proc and not await self._proc.is_alive():
                        break
                    continue
                except (OSError, EOFError):
                    break
        except asyncio.CancelledError:
            pass
        finally:
            await self._event_queue.put(Event(type="done", content=""))

    async def send(self, text: str) -> None:
        if not self._proc:
            raise RuntimeError("session not started")
        self._buffer = ""
        await self._proc.writeline(text)

    async def write_stdin(self, data: bytes) -> None:
        if self._proc:
            await self._proc.write(data)

    async def stop(self) -> None:
        self._stopped = True
        if self._reader_task:
            self._reader_task.cancel()
            try:
                await self._reader_task
            except asyncio.CancelledError:
                pass
        if self._proc:
            await self._proc.stop()

    async def events(self) -> AsyncIterator[Event]:
        while True:
            try:
                event = await asyncio.wait_for(self._event_queue.get(), timeout=1.0)
                yield event
                if event.type == "done":
                    return
            except asyncio.TimeoutError:
                if self._stopped:
                    return
                continue

    async def wait_closed(self) -> None:
        if self._reader_task:
            try:
                await self._reader_task
            except asyncio.CancelledError:
                pass

    @property
    def is_running(self) -> bool:
        return not self._stopped and self._proc is not None


class CodexAgent(Agent):
    """Factory for Codex CLI sessions."""

    @property
    def name(self) -> str:
        return "codex"

    async def create_session(
        self,
        session_id: str,
        work_dir: str,
        options: dict | None = None,
    ) -> AgentSession:
        opts = options or {}
        session = CodexSession(
            session_id=session_id,
            work_dir=work_dir or os.path.expanduser("~"),
            model=opts.get("model", ""),
        )
        await session.start()
        return session


# Register this agent
registry.register_agent("codex", CodexAgent)
