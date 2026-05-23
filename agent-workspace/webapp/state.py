"""Shared application state for route modules."""
import asyncio
import logging
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
log = logging.getLogger("webapp")

HERE = Path(__file__).resolve().parent  # webapp/ directory
PROJECT_ROOT = HERE.parent  # project root
WORKSPACES_ROOT = PROJECT_ROOT / "workspaces"  # per-user workspaces
AGENTS_ROOT = PROJECT_ROOT / "agent-workspaces"  # agent workspaces

_thread_store: dict[str, list[dict]] = {}
_executor = ThreadPoolExecutor(max_workers=2)
_client_lock = asyncio.Lock()
_client_instance = None  # DeerFlowClient, set during lifespan via import webapp.state
_client_pool = None      # ClientPool, set during lifespan
