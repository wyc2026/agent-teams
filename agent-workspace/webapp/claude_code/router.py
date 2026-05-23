"""FastAPI router for Claude Code Web UI — chat SSE, abort, projects."""

import json
import uuid
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from webapp.claude_code.engine import ClaudeCodeEngine, detect_claude_cli
from webapp.state import WORKSPACES_ROOT

router = APIRouter()
engine = ClaudeCodeEngine()


# ── Request/Response models ──────────────────────────────────────────

class ChatRequest(BaseModel):
    message: str
    requestId: str | None = None
    sessionId: str | None = None  # session continuity
    allowedTools: list[str] | None = None  # pre-approved tool patterns
    workingDirectory: str | None = None  # project path
    permissionMode: str | None = None  # "default" | "plan" | "acceptEdits"


# ── Routes ───────────────────────────────────────────────────────────

@router.post("/api/claude/chat")
async def claude_chat(req: ChatRequest):
    """Streaming SSE endpoint mirroring claude --output-format stream-json."""
    request_id = req.requestId or str(uuid.uuid4())

    # Validate claude CLI is available (fail fast)
    try:
        detect_claude_cli()
    except FileNotFoundError as e:
        raise HTTPException(status_code=503, detail=str(e))

    await engine.start(
        request_id=request_id,
        message=req.message,
        session_id=req.sessionId,
        cwd=req.workingDirectory,
        allowed_tools=req.allowedTools,
        permission_mode=req.permissionMode,
    )

    async def event_generator():
        try:
            async for line in engine.stream(request_id):
                # Wrap raw claude CLI NDJSON in the claude_json envelope
                # that the cc-webui frontend's processStreamLine expects
                try:
                    parsed = json.loads(line)
                    wrapped = {"type": "claude_json", "data": parsed}
                    yield json.dumps(wrapped, ensure_ascii=False) + "\n\n"
                except json.JSONDecodeError:
                    yield f"{line}\n\n"
        finally:
            yield f"{json.dumps({'type': 'done'})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
            "Access-Control-Allow-Origin": "*",
        },
    )


@router.post("/api/claude/abort/{request_id}")
async def claude_abort(request_id: str):
    """Abort a running claude subprocess."""
    engine.abort(request_id)
    return {"status": "aborted", "requestId": request_id}


@router.get("/api/claude/projects")
async def claude_projects():
    """List available project directories (workspaces)."""
    projects = []
    root = Path(WORKSPACES_ROOT)
    if root.exists():
        for entry in sorted(root.iterdir()):
            if entry.is_dir() and not entry.name.startswith("."):
                projects.append({"name": entry.name, "path": str(entry)})
    return {"projects": projects}
