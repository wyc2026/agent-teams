"""Claude Code CLI subprocess engine — spawn, stream, abort."""

import asyncio
import json
import logging
import os
import shutil
from pathlib import Path

log = logging.getLogger(__name__)


def detect_claude_cli() -> str:
    """Locate the `claude` executable on this machine."""
    # 1. environment variable override
    env_path = os.environ.get("CLAUDE_CLI_PATH")
    if env_path:
        candidate = shutil.which(env_path) or env_path
        if candidate and Path(candidate).exists():
            log.info("Claude CLI resolved from CLAUDE_CLI_PATH: %s", candidate)
            return candidate

    # 2. PATH lookup
    claude = shutil.which("claude")
    if claude:
        log.info("Claude CLI resolved from PATH: %s", claude)
        return claude

    # 3. common install locations
    home = Path.home()
    candidates = [
        home / ".nvm/versions/node/*/bin/claude",
        home / ".local/share/fnm/*/bin/claude",
        home / ".fnm/node-versions/*/installation/bin/claude",
        Path("/usr/local/bin/claude"),
        Path("/opt/homebrew/bin/claude"),
        home / "node_modules/.bin/claude",
    ]
    for pattern in candidates:
        if "*" in str(pattern):
            matches = sorted(home.glob(str(pattern.relative_to(home))))
            # try parent glob for patterns like ~/.nvm/versions/node/*/bin/claude
            if not matches:
                parts = pattern.relative_to(home).parts
                for i, p in enumerate(parts):
                    if "*" in p:
                        glob_pattern = str(home / str(Path(*parts[:i+1])))
                        for d in home.glob(glob_pattern):
                            candidate = d / str(Path(*parts[i+1:]))
                            if candidate.exists() and os.access(candidate, os.X_OK):
                                matches.append(candidate)
            if matches:
                log.info("Claude CLI resolved from common path: %s", matches[0])
                return str(matches[0])
        elif pattern.exists() and os.access(pattern, os.X_OK):
            log.info("Claude CLI resolved from common path: %s", pattern)
            return str(pattern)

    raise FileNotFoundError(
        "Claude CLI not found. Install it with: npm install -g @anthropic-ai/claude-code"
    )


class ClaudeCodeEngine:
    """Manages non-blocking claude CLI subprocesses per request."""

    def __init__(self, cli_path: str | None = None):
        self._cli_path = cli_path or detect_claude_cli()
        self._processes: dict[str, asyncio.subprocess.Process] = {}
        log.info("ClaudeCodeEngine initialized with CLI: %s", self._cli_path)

    async def start(
        self,
        request_id: str,
        message: str,
        session_id: str | None = None,
        cwd: str | None = None,
        allowed_tools: list[str] | None = None,
        permission_mode: str | None = None,
    ) -> None:
        """Start a non-blocking claude subprocess for the given request.

        Uses interactive mode (stdin) instead of -p so that tool calls
        (WebSearch, Bash, etc.) are actually executed by the claude CLI.
        """
        cmd = [self._cli_path, "--output-format", "stream-json", "--verbose"]

        if session_id:
            cmd.extend(["--resume", session_id])

        # Pre-approve common tools so they execute without blocking in non-TTY mode
        cmd.extend(["--allowed-tools", "WebSearch"])
        cmd.extend(["--allowed-tools", "Bash"])
        cmd.extend(["--allowed-tools", "Read"])
        cmd.extend(["--allowed-tools", "WebFetch"])

        if allowed_tools:
            for t in allowed_tools:
                cmd.extend(["--allowed-tools", t])
        if permission_mode:
            cmd.extend(["--permission-mode", permission_mode])

        log.info("Starting claude [%s]: session=%s cwd=%s", request_id, session_id, cwd)

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=cwd,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )

        # Write the user message to stdin immediately, then close stdin
        # This signals claude CLI that input is complete and it should process
        proc.stdin.write((message + "\n").encode("utf-8"))
        await proc.stdin.drain()
        # Closing stdin tells claude CLI there's no more input, which triggers processing
        proc.stdin.close()

        self._processes[request_id] = proc
        log.info("Claude [%s] started, message sent via stdin: session=%s", request_id, session_id)

    async def stream(self, request_id: str):
        """Async generator yielding JSON lines from stdout."""
        proc = self._processes.get(request_id)
        if not proc:
            return

        try:
            async for line in proc.stdout:
                decoded = line.decode("utf-8", errors="replace").rstrip("\n")
                if decoded:
                    yield decoded
        except Exception:
            log.exception("Error reading stream for [%s]", request_id)
        finally:
            self._processes.pop(request_id, None)
            # consume remaining stderr (non-blocking)
            try:
                stderr_data = await asyncio.wait_for(proc.stderr.read(), timeout=2)
                if stderr_data:
                    log.warning("Claude stderr [%s]: %s", request_id, stderr_data.decode(errors="replace")[:500])
            except (asyncio.TimeoutError, Exception):
                pass

    def abort(self, request_id: str):
        """Kill the subprocess for the given request."""
        proc = self._processes.get(request_id)
        if proc and proc.returncode is None:
            log.info("Aborting claude [%s]", request_id)
            try:
                proc.kill()
            except ProcessLookupError:
                pass
            self._processes.pop(request_id, None)

    @property
    def active_count(self) -> int:
        return len(self._processes)
