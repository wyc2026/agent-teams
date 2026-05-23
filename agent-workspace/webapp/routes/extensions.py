"""FastAPI router for managing extensions (cc-feishu-bridge, cc-connect, etc.)."""
import json
import logging
import os
import shutil
import signal
import subprocess
import sys
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from webapp.auth import get_current_user

log = logging.getLogger(__name__)

router = APIRouter()

# ── Paths ────────────────────────────────────────────────────────────

_HERE = Path(__file__).resolve().parent  # webapp/routes/
_PROJECT = _HERE.parent.parent  # agent-teams/agent-workspace/
EXTENSIONS_ROOT = _PROJECT.parent / "cc-extensions"  # agent-teams/cc-extensions/
EXTENSION_DIR = EXTENSIONS_ROOT / "cc-feishu-bridge"
EXTENSION_MANIFEST = EXTENSION_DIR / "extension.json"


def _detect_bridge_cli() -> str | None:
    """Locate lark-channel-bridge on this machine."""
    # 1. PATH lookup
    cli = shutil.which("lark-channel-bridge")
    if cli:
        return cli
    # 2. Check if pnpm/npm global install exists
    for home_dir in [Path.home(), Path("/usr/local"), Path("/opt/homebrew")]:
        candidates = [
            home_dir / "lib" / "node_modules" / "lark-channel-bridge" / "bin" / "lark-channel-bridge.mjs",
        ]
        for c in candidates:
            if c.exists():
                return str(c)
    # 3. Local bin directory in extension dir (built from source)
    local_bin = EXTENSION_DIR / "bin" / "lark-channel-bridge.mjs"
    if local_bin.exists():
        return str(local_bin)
    # 4. Local node_modules in extension dir (global install symlink)
    local_nm = EXTENSION_DIR / "node_modules" / ".bin" / "lark-channel-bridge"
    if local_nm.exists():
        return str(local_nm)
    return None


def _read_manifest() -> dict:
    if EXTENSION_MANIFEST.exists():
        return json.loads(EXTENSION_MANIFEST.read_text(encoding="utf-8"))
    return {}


# ── Models ───────────────────────────────────────────────────────────


class BridgeStatus(BaseModel):
    installed: bool
    running: bool
    cli_path: str | None = None
    pid: int | None = None
    manifest: dict = {}
    error: str | None = None


class BridgeAction(BaseModel):
    action: str  # "start" | "stop" | "status"


# ── Routes ───────────────────────────────────────────────────────────


@router.get("/api/extensions/cc-feishu-bridge/status")
async def get_bridge_status(current_user: dict = Depends(get_current_user)):
    """Check whether cc-feishu-bridge is installed and running."""
    cli_path = _detect_bridge_cli()
    manifest = _read_manifest()

    if not cli_path:
        return BridgeStatus(
            installed=False,
            running=False,
            manifest=manifest,
            error="lark-channel-bridge 未安装。请运行: npm install -g lark-channel-bridge",
        )

    # Check if the process is running
    pid = None
    running = False
    try:
        result = subprocess.run(
            [cli_path, "ps"],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if result.returncode == 0 and result.stdout.strip():
            # Parse ps output to find live processes
            lines = result.stdout.strip().split("\n")
            for line in lines:
                if "lark-channel" in line.lower():
                    # Extract PID from the output (format varies)
                    running = True
                    break
    except (subprocess.TimeoutExpired, FileNotFoundError, OSError) as e:
        log.warning("cc-feishu-bridge ps failed: %s", e)

    return BridgeStatus(
        installed=True,
        running=running,
        cli_path=cli_path,
        pid=pid,
        manifest=manifest,
    )


@router.post("/api/extensions/cc-feishu-bridge/action")
async def bridge_action(
    body: BridgeAction,
    current_user: dict = Depends(get_current_user),
):
    """Perform an action on the bridge (start/stop/status)."""
    cli_path = _detect_bridge_cli()
    if not cli_path:
        raise HTTPException(
            status_code=503,
            detail="lark-channel-bridge 未安装。请运行: npm install -g lark-channel-bridge",
        )

    try:
        if body.action == "start":
            proc = subprocess.Popen(
                [cli_path, "start"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return {"status": "started", "pid": proc.pid, "message": "守护进程已启动"}

        elif body.action == "stop":
            result = subprocess.run(
                [cli_path, "stop"],
                capture_output=True,
                text=True,
                timeout=15,
            )
            if result.returncode == 0:
                return {"status": "stopped", "message": "守护进程已停止"}
            return {"status": "error", "message": result.stderr or "停止失败"}

        elif body.action == "status":
            result = subprocess.run(
                [cli_path, "status"],
                capture_output=True,
                text=True,
                timeout=10,
            )
            return {
                "status": "ok",
                "stdout": result.stdout,
                "stderr": result.stderr,
                "returncode": result.returncode,
            }

        else:
            raise HTTPException(status_code=400, detail=f"未知操作: {body.action}")

    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="操作超时")
    except OSError as e:
        raise HTTPException(status_code=500, detail=f"执行失败: {e}")


@router.get("/api/extensions/cc-feishu-bridge/info")
async def get_bridge_info(current_user: dict = Depends(get_current_user)):
    """Return detailed information about the extension."""
    manifest = _read_manifest()
    src_files = []
    for f in sorted(EXTENSION_DIR.rglob("*")):
        if f.is_file() and not any(
            p in f.parts for p in ("node_modules", ".git", "__pycache__")
        ):
            rel = f.relative_to(EXTENSION_DIR)
            src_files.append(str(rel))

    return {
        "name": "cc-feishu-bridge",
        "display_name": manifest.get("displayName", "飞书桥接 (Feishu Bridge)"),
        "path": str(EXTENSION_DIR),
        "files_count": len(src_files),
        "manifest": manifest,
    }


# ═══════════════════════════════════════════════════════════════════════
# cc-connect extension
# ═══════════════════════════════════════════════════════════════════════

CC_CONNECT_DIR = EXTENSIONS_ROOT / "cc-connect"
CC_CONNECT_MANIFEST = CC_CONNECT_DIR / "extension.json"


def _read_cc_connect_manifest() -> dict:
    if CC_CONNECT_MANIFEST.exists():
        return json.loads(CC_CONNECT_MANIFEST.read_text(encoding="utf-8"))
    return {}


def _detect_cc_connect() -> str | None:
    """Check if cc_connect package is importable and locate its directory."""
    try:
        import cc_connect  # noqa: F401
        return str(CC_CONNECT_DIR)
    except ImportError:
        # Check if it's available as a local module path
        if CC_CONNECT_DIR.exists():
            return str(CC_CONNECT_DIR)
    return None


def _is_cc_connect_running() -> tuple[bool, int | None]:
    """Check if cc-connect process is running."""
    import subprocess
    try:
        result = subprocess.run(
            ["pgrep", "-f", "python.*cc_connect"],
            capture_output=True, text=True, timeout=5,
        )
        if result.returncode == 0 and result.stdout.strip():
            pids = result.stdout.strip().split("\n")
            return True, int(pids[0])
    except (subprocess.TimeoutExpired, FileNotFoundError, OSError):
        pass
    return False, None


async def _get_cc_connect_pid() -> int | None:
    """Get the PID of a running cc-connect process."""
    for proc_path in ("/bin/ps", "/usr/bin/ps"):
        if os.path.exists(proc_path):
            try:
                result = subprocess.run(
                    [proc_path, "-eo", "pid,command"],
                    capture_output=True, text=True, timeout=5,
                )
                for line in result.stdout.strip().split("\n"):
                    if "python" in line and "cc_connect" in line and "pgrep" not in line:
                        parts = line.strip().split(None, 1)
                        if parts:
                            return int(parts[0])
            except (subprocess.TimeoutExpired, FileNotFoundError, OSError):
                pass
    return None


class CCConnectStatus(BaseModel):
    installed: bool
    running: bool
    pid: int | None = None
    path: str | None = None
    manifest: dict = {}
    error: str | None = None


@router.get("/api/extensions/cc-connect/status")
async def get_cc_connect_status(current_user: dict = Depends(get_current_user)):
    """Check whether cc-connect is installed and running."""
    ext_path = _detect_cc_connect()
    manifest = _read_cc_connect_manifest()

    if not ext_path:
        return CCConnectStatus(
            installed=False,
            running=False,
            manifest=manifest,
            error="cc-connect 未安装。请运行: cd cc-extensions/cc-connect && pip install -r requirements.txt",
        )

    running, pid = _is_cc_connect_running()
    return CCConnectStatus(
        installed=True,
        running=running,
        pid=pid,
        path=ext_path,
        manifest=manifest,
    )


@router.post("/api/extensions/cc-connect/action")
async def cc_connect_action(
    body: BridgeAction,
    current_user: dict = Depends(get_current_user),
):
    """Perform an action on cc-connect (start/stop/status)."""
    ext_path = _detect_cc_connect()
    if not ext_path:
        raise HTTPException(status_code=503, detail="cc-connect 未安装")

    import subprocess

    try:
        if body.action == "start":
            running, pid = _is_cc_connect_running()
            if running:
                return {"status": "already_running", "pid": pid, "message": "cc-connect 已在运行中"}

            config_path = CC_CONNECT_DIR / "config.toml"
            cmd = [
                sys.executable or "python3", "-m", "cc_connect",
            ]
            if config_path.exists():
                cmd.extend(["--config", str(config_path)])

            proc = subprocess.Popen(
                cmd,
                cwd=str(CC_CONNECT_DIR),
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return {"status": "started", "pid": proc.pid, "message": "cc-connect 已启动"}

        elif body.action == "stop":
            running, pid = _is_cc_connect_running()
            if not running:
                return {"status": "not_running", "message": "cc-connect 未在运行"}

            os.kill(pid, signal.SIGTERM)
            return {"status": "stopped", "message": "cc-connect 已停止"}

        elif body.action == "status":
            # Return detailed status info
            manifest = _read_cc_connect_manifest()
            config_exists = (CC_CONNECT_DIR / "config.toml").exists()
            requirements_met = (CC_CONNECT_DIR / "cc_connect").exists()
            return {
                "status": "ok",
                "manifest": manifest,
                "config_exists": config_exists,
                "requirements_met": requirements_met,
                "path": str(CC_CONNECT_DIR),
            }

        else:
            raise HTTPException(status_code=400, detail=f"未知操作: {body.action}")

    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="操作超时")
    except OSError as e:
        raise HTTPException(status_code=500, detail=f"执行失败: {e}")


@router.get("/api/extensions/cc-connect/info")
async def get_cc_connect_info(current_user: dict = Depends(get_current_user)):
    """Return detailed information about the cc-connect extension."""
    manifest = _read_cc_connect_manifest()
    src_files = []
    for f in sorted(CC_CONNECT_DIR.rglob("*")):
        if f.is_file() and not any(
            p in f.parts for p in ("__pycache__", ".git")
        ):
            rel = f.relative_to(CC_CONNECT_DIR)
            src_files.append(str(rel))

    return {
        "name": "cc-connect",
        "display_name": manifest.get("displayName", "CC-Connect"),
        "path": str(CC_CONNECT_DIR),
        "files_count": len(src_files),
        "manifest": manifest,
        "platforms": manifest.get("supportedPlatforms", []),
        "agents": manifest.get("supportedAgents", []),
    }


# ═══════════════════════════════════════════════════════════════════════
# cc-webui extension
# ═══════════════════════════════════════════════════════════════════════

CC_WEBUI_DIR = _PROJECT / "extensions" / "cc-webui"  # agent-workspace/extensions/cc-webui/
CC_WEBUI_MANIFEST = CC_WEBUI_DIR / "extension.json"
CC_WEBUI_DIST = CC_WEBUI_DIR / "frontend-src" / "dist"


def _read_cc_webui_manifest() -> dict:
    if CC_WEBUI_MANIFEST.exists():
        return json.loads(CC_WEBUI_MANIFEST.read_text(encoding="utf-8"))
    return {}


def _detect_claude_cli() -> str | None:
    """Locate claude CLI on this machine."""
    cli = shutil.which("claude")
    if cli:
        return cli
    for home_dir in [Path.home(), Path("/usr/local"), Path("/opt/homebrew")]:
        candidates = [
            home_dir / "node_modules/.bin/claude",
            home_dir / ".nvm/versions/node/*/bin/claude",
            home_dir / ".local/share/fnm/*/bin/claude",
        ]
        import glob
        for c in candidates:
            if "*" in str(c):
                matches = glob.glob(str(c))
                if matches:
                    return matches[0]
            elif c.exists():
                return str(c)
    return None


def _is_frontend_built() -> bool:
    """Check if the cc-webui frontend has been built."""
    index = CC_WEBUI_DIST / "index.html"
    return index.exists() and index.stat().st_size > 0


@router.get("/api/extensions/cc-webui/status")
async def get_cc_webui_status(current_user: dict = Depends(get_current_user)):
    """Check whether cc-webui frontend is built and claude CLI is available."""
    manifest = _read_cc_webui_manifest()
    cli_path = _detect_claude_cli()
    frontend_built = _is_frontend_built()

    return {
        "name": "cc-webui",
        "installed": frontend_built,
        "running": frontend_built and cli_path is not None,
        "frontend_built": frontend_built,
        "cli_path": cli_path,
        "manifest": manifest,
        "dist_path": str(CC_WEBUI_DIST) if CC_WEBUI_DIST.exists() else None,
        "src_path": str(CC_WEBUI_DIR / "frontend-src"),
        "error": None if frontend_built else "前端尚未构建。请在 extensions/cc-webui/frontend-src 目录下执行: npm install && npm run build",
    }


@router.get("/api/extensions/cc-webui/info")
async def get_cc_webui_info(current_user: dict = Depends(get_current_user)):
    """Return detailed information about the cc-webui extension."""
    manifest = _read_cc_webui_manifest()
    src_files = []
    for f in sorted((CC_WEBUI_DIR / "frontend-src").rglob("*")):
        if f.is_file() and not any(
            p in f.parts for p in ("node_modules", ".git", "__pycache__")
        ):
            rel = f.relative_to(CC_WEBUI_DIR / "frontend-src")
            src_files.append(str(rel))

    return {
        "name": "cc-webui",
        "display_name": manifest.get("displayName", "Claude Code Web UI"),
        "path": str(CC_WEBUI_DIR),
        "files_count": len(src_files),
        "manifest": manifest,
        "frontend_built": _is_frontend_built(),
    }
