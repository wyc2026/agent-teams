"""Claude Code agent adapter.

Manages a Claude Code subprocess through a PTY, parsing its output into
structured events (text, thinking, tool calls) for streaming to platforms.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
from typing import AsyncIterator

from cc_connect.agent.base import PtyProcess
from cc_connect.core.interfaces import Agent, AgentSession, Event
from cc_connect.core.registry import registry

logger = logging.getLogger(__name__)


# ── Output parsing ───────────────────────────────────────────────────────────

# Strip ANSI escape sequences (colors, cursor movement, etc.)
_ANSI_ESCAPE = re.compile(r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])")

# Detect Claude Code thinking blocks
_THINKING_START = re.compile(r"^\s*<thinking>", re.MULTILINE)
_THINKING_END = re.compile(r"</thinking>")

# Detect tool call blocks
_TOOL_CALL_START = re.compile(r"^\s*<tool_call>", re.MULTILINE)
_TOOL_CALL_END = re.compile(r"</tool_call>")

# Detect structured message blocks (JSON in specific markers)
_STRUCTURED_MSG = re.compile(r"\{[^}]+\}")


def _strip_ansi(text: str) -> str:
    return _ANSI_ESCAPE.sub("", text)


def _parse_output_chunk(chunk: str) -> list[Event]:
    """Parse a raw output chunk into structured events."""
    if not chunk.strip():
        return []

    clean = _strip_ansi(chunk)
    events: list[Event] = []

    # Detect thinking blocks
    if "<thinking>" in clean:
        events.append(Event(type="thinking", content="💭 Claude is thinking..."))
        # Extract thinking content
        parts = clean.split("<thinking>", 1)
        if len(parts) > 1:
            rest = parts[1]
            end_idx = rest.find("</thinking>")
            if end_idx >= 0:
                thought = rest[:end_idx].strip()
                clean = rest[end_idx + len("</thinking>"):]
                if thought:
                    events.append(Event(type="thinking", content=f"💭 {thought}"))
            else:
                # Unclosed think block, keep rest
                clean = rest
        else:
            clean = parts[0] if parts else ""

    # Detect tool call blocks
    if "<tool_call>" in clean:
        # Extract structured tool call info
        clean = clean.replace("<tool_call>", "").replace("</tool_call>", "")

    # Emit remaining text
    text = clean.strip()
    if text:
        events.append(Event(type="text", content=text))

    return events


# ── Session implementation ───────────────────────────────────────────────────

class ClaudeCodeSession(AgentSession):
    """A running Claude Code session managed via PTY."""

    def __init__(
        self,
        session_id: str,
        work_dir: str,
        model: str = "",
    ) -> None:
        self.session_id = session_id
        self._work_dir = work_dir
        self._model = model
        self._proc: PtyProcess | None = None
        self._reader_task: asyncio.Task | None = None
        self._event_queue: asyncio.Queue[Event] = asyncio.Queue()
        self._stopped = False
        self._buffer = ""

    async def _build_cmd(self) -> list[str]:
        """Build the command to start Claude Code."""
        cmd = ["claude"]
        # Check for `claude code` subcommand (newer versions)
        if await self._check_claude_code_subcommand():
            cmd.append("code")

        if self._model:
            cmd.extend(["--model", self._model])

        # Start in non-interactive-ish mode; the PTY handles terminal emulation
        cmd.append("--print")
        return cmd

    @staticmethod
    async def _check_claude_code_subcommand() -> bool:
        """Check if `claude code` subcommand exists."""
        proc = await asyncio.create_subprocess_exec(
            "claude", "code", "--help",
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
        ret = await proc.wait()
        return ret == 0

    async def start(self) -> None:
        """Launch the Claude Code process."""
        cmd = await self._build_cmd()
        self._proc = PtyProcess(cmd, cwd=self._work_dir)
        await self._proc.start()

        # Set a reasonable terminal size
        await self._proc.set_winsize(40, 120)

        # Start the reader task that reads PTY output and parses events
        self._reader_task = asyncio.create_task(self._reader_loop())
        logger.info(
            "claudecode: session %s started in %s",
            self.session_id[:8],
            self._work_dir,
        )

    async def _reader_loop(self) -> None:
        """Continuously read from the PTY and enqueue parsed events."""
        try:
            while not self._stopped:
                try:
                    data = await asyncio.wait_for(self._proc.read(), timeout=0.5)
                    if not data:
                        await asyncio.sleep(0.05)
                        continue

                    # Attempt to decode as UTF-8
                    try:
                        text = data.decode("utf-8", errors="replace")
                    except UnicodeDecodeError:
                        text = data.decode("latin-1")

                    self._buffer += text

                    # Process complete lines/events from buffer
                    events = _parse_output_chunk(self._buffer)
                    for event in events:
                        await self._event_queue.put(event)

                    # Check if we should emit a "done" event (prompt response finished)
                    # Claude Code in --print mode outputs a specific marker when done
                    if "[DONE]" in text or "● New Chat" in text:
                        await self._event_queue.put(Event(type="done", content=""))

                except asyncio.TimeoutError:
                    # No data within timeout — check if process is still alive
                    if self._proc and not await self._proc.is_alive():
                        logger.info("claudecode: process exited")
                        break
                    continue
                except (OSError, EOFError):
                    logger.info("claudecode: PTY read error (process likely exited)")
                    break
        except asyncio.CancelledError:
            pass
        finally:
            await self._event_queue.put(Event(type="done", content=""))
            logger.info("claudecode: reader loop ended for session %s", self.session_id[:8])

    async def send(self, text: str) -> None:
        """Send a message to Claude Code."""
        if not self._proc:
            raise RuntimeError("session not started")
        if self._stopped:
            raise RuntimeError("session stopped")

        logger.debug("claudecode: sending to session %s: %.60s", self.session_id[:8], text)
        # Reset buffer for the new response
        self._buffer = ""
        await self._proc.writeline(text)

    async def write_stdin(self, data: bytes) -> None:
        """Write raw bytes to the PTY (for interactive input)."""
        if self._proc:
            await self._proc.write(data)

    async def stop(self) -> None:
        """Terminate the Claude Code session."""
        self._stopped = True
        if self._reader_task:
            self._reader_task.cancel()
            try:
                await self._reader_task
            except asyncio.CancelledError:
                pass
            self._reader_task = None
        if self._proc:
            await self._proc.stop()
            self._proc = None

    async def events(self) -> AsyncIterator[Event]:
        """Yield events from the session."""
        while True:
            try:
                event = await asyncio.wait_for(self._event_queue.get(), timeout=1.0)
                yield event
                if event.type == "done":
                    return
            except asyncio.TimeoutError:
                # Check if session has ended
                if self._stopped:
                    return
                continue

    async def wait_closed(self) -> None:
        """Wait until the session has fully terminated."""
        if self._reader_task:
            try:
                await self._reader_task
            except asyncio.CancelledError:
                pass

    @property
    def is_running(self) -> bool:
        return not self._stopped and self._proc is not None


# ── Agent factory ────────────────────────────────────────────────────────────

class ClaudeCodeAgent(Agent):
    """Factory for Claude Code sessions."""

    @property
    def name(self) -> str:
        return "claudecode"

    async def create_session(
        self,
        session_id: str,
        work_dir: str,
        options: dict | None = None,
    ) -> AgentSession:
        opts = options or {}
        session = ClaudeCodeSession(
            session_id=session_id,
            work_dir=work_dir or os.path.expanduser("~"),
            model=opts.get("model", ""),
        )
        await session.start()
        return session


# Register this agent with the global registry
registry.register_agent("claudecode", ClaudeCodeAgent)
