"""PTY subprocess management — foundation for AI coding agent adapters.

Provides PtyProcess for bidirectional terminal communication via a
pseudo-terminal (PTY), so that CLI tools like Claude Code believe they
are running in an interactive terminal.
"""

from __future__ import annotations

import asyncio
import logging
import os
import pty
import signal
import struct
import termios
import fcntl
from typing import AsyncIterator

logger = logging.getLogger(__name__)


class PtyProcess:
    """Manages a subprocess attached to a pseudo-terminal.

    Usage:

        pty_proc = PtyProcess(["claude", "--model", "claude-sonnet-4-20250514"])
        await pty_proc.start()
        await pty_proc.write(b"Hello\n")
        data = await pty_proc.read()
        # ...
        await pty_proc.stop()
    """

    def __init__(self, cmd: list[str], *, cwd: str | None = None) -> None:
        self._cmd = list(cmd)
        self._cwd = cwd
        self._master_fd: int | None = None
        self._pid: int | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._closed = False
        self._executor = None

    async def start(self) -> None:
        """Fork the process and attach it to a PTY."""
        self._loop = asyncio.get_event_loop()

        master_fd, slave_fd = pty.openpty()

        # Set raw mode on slave (no echo, no line buffering)
        try:
            attrs = termios.tcgetattr(slave_fd)
            attrs[3] = attrs[3] & ~(termios.ECHO | termios.ICANON | termios.ISIG | termios.IXON)
            termios.tcsetattr(slave_fd, termios.TCSANOW, attrs)
        except termios.error:
            pass  # Non-critical

        pid = os.fork()
        if pid == 0:
            # ── Child process ──
            os.close(master_fd)
            os.setsid()  # Create new session (process group leader)

            # Attach PTY as stdin/stdout/stderr
            os.dup2(slave_fd, 0)
            os.dup2(slave_fd, 1)
            os.dup2(slave_fd, 2)
            if slave_fd > 2:
                os.close(slave_fd)

            # Set TERM so tools don't complain
            os.environ.setdefault("TERM", "xterm-256color")

            # Change directory if specified
            if self._cwd:
                os.chdir(self._cwd)

            # Exec the command
            os.execvp(self._cmd[0], self._cmd)
            # Only reached on failure
            os._exit(1)

        # ── Parent process ──
        os.close(slave_fd)
        self._master_fd = master_fd
        self._pid = pid
        logger.info(
            "pty: spawned pid %d with cmd %s",
            pid,
            " ".join(self._cmd),
        )

    async def read(self, size: int = 65536) -> bytes:
        """Read from the PTY master. Blocks until data is available."""
        if self._master_fd is None or self._closed:
            return b""
        loop = self._loop or asyncio.get_event_loop()
        return await loop.run_in_executor(None, os.read, self._master_fd, size)

    async def write(self, data: bytes) -> int:
        """Write to the PTY master."""
        if self._master_fd is None or self._closed:
            return 0
        loop = self._loop or asyncio.get_event_loop()
        return await loop.run_in_executor(None, os.write, self._master_fd, data)

    async def writeline(self, text: str) -> int:
        """Write text followed by newline."""
        return await self.write((text + "\n").encode("utf-8"))

    async def set_winsize(self, rows: int, cols: int) -> None:
        """Resize the PTY window."""
        if self._master_fd is None:
            return
        packed = struct.pack("HHHH", rows, cols, 0, 0)
        try:
            fcntl.ioctl(self._master_fd, termios.TIOCSWINSZ, packed)
        except OSError:
            pass

    async def is_alive(self) -> bool:
        """Check if the child process is still running."""
        if self._pid is None:
            return False
        try:
            pid, status = os.waitpid(self._pid, os.WNOHANG)
            if pid == self._pid:
                # Process has exited
                return False
            return True
        except ChildProcessError:
            return False

    async def stop(self) -> None:
        """Terminate the child process and close the PTY."""
        self._closed = True
        if self._pid:
            try:
                os.kill(self._pid, signal.SIGTERM)
                # Give it time to exit
                for _ in range(50):
                    pid, status = os.waitpid(self._pid, os.WNOHANG)
                    if pid == self._pid:
                        break
                    await asyncio.sleep(0.1)
                else:
                    # Force kill
                    try:
                        os.kill(self._pid, signal.SIGKILL)
                        os.waitpid(self._pid, 0)
                    except (OSError, ChildProcessError):
                        pass
            except (OSError, ChildProcessError):
                pass
            self._pid = None
            logger.info("pty: process stopped")

        if self._master_fd is not None:
            try:
                os.close(self._master_fd)
            except OSError:
                pass
            self._master_fd = None
