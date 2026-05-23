"""Agent Workspace — FastAPI application entry point."""
import os
import sys
import logging
from pathlib import Path
from contextlib import asynccontextmanager

_HERE = Path(__file__).resolve().parent  # webapp/
_PROJECT = _HERE.parent  # project root
_AGENT_TEAMS = _PROJECT.parent
for p in (_PROJECT, _AGENT_TEAMS):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

_WORKSPACES_ROOT = _PROJECT / "workspaces"

from dotenv import load_dotenv
load_dotenv(_PROJECT / ".env")

os.environ.setdefault("DEER_FLOW_HOME", str(_PROJECT / ".deer-flow"))
os.environ.setdefault("DEER_FLOW_PROJECT_ROOT", str(_PROJECT))

from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from deerflow.client import DeerFlowClient
from webapp.database import init_db, get_conn
from webapp.routes import auth, admin, projects, tasks, mcp, work_records, chat, files, agents
from webapp.routes.extensions import router as extensions_router
from webapp.claude_code.router import router as claude_router
from webapp.user_context.client_pool import ClientPool
import webapp.state

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")


def _build_client_factory():
    """Return a factory callable that creates DeerFlowClient instances
    with an optional ``available_skills`` filter for per-user clients."""
    config_path = str(_PROJECT / "config.yaml")
    model_name = "deepseek-v3"

    def factory(*, available_skills: set[str] | None = None) -> DeerFlowClient:
        return DeerFlowClient(
            config_path=config_path,
            model_name=model_name,
            agent_name="lead-agent",
            subagent_enabled=False,
            available_skills=available_skills,
        )

    return factory


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    webapp.state.log.info("Database initialized")

    # Ensure workspaces root exists
    _WORKSPACES_ROOT.mkdir(parents=True, exist_ok=True)
    webapp.state.log.info("Workspaces root: %s", _WORKSPACES_ROOT)

    # Initialize agent workspaces
    _AGENTS_ROOT = webapp.state.AGENTS_ROOT
    _AGENTS_ROOT.mkdir(parents=True, exist_ok=True)
    try:
        conn = get_conn()
        rows = conn.execute("SELECT id, name, user_id, is_digital_twin, agent_name FROM agents WHERE is_active = 1").fetchall()
        conn.close()
        for a in rows:
            aw = _AGENTS_ROOT / a["id"]
            (aw / "common").mkdir(parents=True, exist_ok=True)
            # Create SOUL.md for digital twins
            if a["is_digital_twin"]:
                soul_path = aw / "SOUL.md"
                if not soul_path.exists():
                    soul_path.write_text(
                        f"# Soul — {a['name']}\n\n"
                        f"你是 {a['name']}，协助用户完成各项工作任务。\n\n"
                        "## 行为准则\n\n"
                        "1. 理解用户的意图和需求，主动提供帮助\n"
                        "2. 高效完成任务并及时汇报进展\n"
                        "3. 遇到问题主动寻求用户指导\n"
                        f"4. 保持专业、友好的协作态度\n",
                        encoding="utf-8",
                    )
            # Create CLAUDE.md placeholder
            claude_path = aw / "CLAUDE.md"
            if not claude_path.exists():
                claude_path.write_text("# Agent Config\n\nRefer to SOUL.md for personality and behavior.\n", encoding="utf-8")
        webapp.state.log.info("Agent workspaces initialized: %d agents", len(rows))
    except Exception as e:
        webapp.state.log.warning("Agent workspace init skipped: %s", e)

    factory = _build_client_factory()
    # Global client (all skills) — used by admin/model routes
    webapp.state._client_instance = factory(available_skills=None)
    # Per-user client cache — used by chat streaming
    webapp.state._client_pool = ClientPool(factory=factory, max_size=50)
    webapp.state.log.info("DeerFlowClient + ClientPool initialized")
    yield
    webapp.state._client_instance = None
    webapp.state._client_pool = None


app = FastAPI(title="Agent Workspace", lifespan=lifespan)

app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(projects.router)
app.include_router(tasks.router)
app.include_router(mcp.router)
app.include_router(work_records.router)
app.include_router(chat.router)
app.include_router(files.router)
app.include_router(agents.router)
app.include_router(claude_router)
app.include_router(extensions_router)

# Mount static frontend files
_static = _HERE / "frontend"
_static.mkdir(exist_ok=True)
(_static / "pages").mkdir(exist_ok=True)
app.mount("/static", StaticFiles(directory=str(_static)), name="frontend")

# Mount Claude Code Web UI frontend build artifacts (extensions/cc-webui)
_claude_ui = _HERE.parent / "extensions" / "cc-webui" / "frontend-src" / "dist"
if _claude_ui.exists():
    app.mount("/cc-ui", StaticFiles(directory=str(_claude_ui), html=True), name="claude-ui")


@app.get("/cc-ui/{rest:path}")
async def cc_ui_spa(rest: str):
    """SPA fallback — serve index.html for all /cc-ui/ sub-paths."""
    if not _claude_ui.exists():
        return HTMLResponse("<h1>Not Found</h1>", status_code=404)
    return HTMLResponse((_claude_ui / "index.html").read_text(encoding="utf-8"))


@app.get("/")
async def index():
    html_path = _HERE / "index.html"
    if html_path.exists():
        return HTMLResponse(html_path.read_text(encoding="utf-8"))
    return HTMLResponse("<h1>Agent Workspace</h1><p>index.html not found</p>")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8765, reload=True)
