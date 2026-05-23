"""Chat, thread, upload, streaming, and workspace API routes."""
import uuid
import json
import asyncio
import os
import re
import shutil
from pathlib import Path
from types import SimpleNamespace
from fastapi import APIRouter, Request, UploadFile, File, Depends, HTTPException
from fastapi.responses import HTMLResponse, StreamingResponse, FileResponse, JSONResponse, Response
from pydantic import BaseModel
from deerflow.runtime.user_context import set_current_user as df_set_current_user, reset_current_user
from deerflow.runtime.checkpointer.provider import get_checkpointer
from webapp.auth import get_current_user
from webapp.database import get_conn, dicts_from_rows
from webapp.state import _thread_store, _executor, log, PROJECT_ROOT, WORKSPACES_ROOT
from webapp import state as _ws
from webapp.user_context.builder import UserContextBuilder
from webapp.user_context.prompt import ContextPromptFormatter

router = APIRouter()

_context_builder = UserContextBuilder()


class ChatRequest(BaseModel):
    message: str
    thread_id: str | None = None


@router.get("/api/models")
async def list_models():
    return _ws._client_instance.list_models()


@router.get("/api/threads")
async def list_threads():
    return {"threads": [{"thread_id": tid} for tid in _thread_store]}


@router.post("/api/threads")
async def create_thread(current_user: dict = Depends(get_current_user)):
    thread_id = str(uuid.uuid4())
    _thread_store[thread_id] = []
    log.info("Thread created: %s", thread_id)
    return {"thread_id": thread_id}


@router.delete("/api/threads/{thread_id}")
async def delete_thread(thread_id: str, current_user: dict = Depends(get_current_user)):
    _thread_store.pop(thread_id, None)
    deerflow_thread_dir = Path(os.environ["DEER_FLOW_HOME"]) / "threads" / thread_id
    if deerflow_thread_dir.exists():
        shutil.rmtree(deerflow_thread_dir)
    return {"ok": True}


@router.get("/api/threads/history")
async def list_thread_history(current_user: dict = Depends(get_current_user)):
    if _ws._client_instance is None:
        return {"threads": []}
    try:
        loop = asyncio.get_running_loop()
        result = await loop.run_in_executor(_executor, _ws._client_instance.list_threads, 20)
        threads = result.get("thread_list", [])
        return {
            "threads": [
                {
                    "thread_id": t["thread_id"],
                    "title": _strip_user_context(t.get("title") or "") or f"Thread {t['thread_id'][:8]}...",
                    "created_at": t.get("created_at", ""),
                    "updated_at": t.get("updated_at", ""),
                }
                for t in threads
            ]
        }
    except Exception:
        log.exception("list_thread_history failed")
        return {"threads": []}


_USER_CONTEXT_RE = re.compile(r"^<user_context>.*?</user_context>\s*\n?", re.DOTALL)


def _strip_user_context(content: str) -> str:
    """Remove the user_context XML block from a user message for display."""
    return _USER_CONTEXT_RE.sub("", content, count=1)


@router.get("/api/threads/{tid}/history")
async def get_thread_history(tid: str, current_user: dict = Depends(get_current_user)):
    if _ws._client_instance is None:
        return {"messages": []}
    try:
        loop = asyncio.get_running_loop()
        result = await loop.run_in_executor(_executor, _ws._client_instance.get_thread, tid)
        checkpoints = result.get("checkpoints", [])
        if not checkpoints:
            return {"messages": []}
        last = checkpoints[-1]
        values = last.get("values", {})
        messages = values.get("messages", [])
        serialized = []
        for m in messages:
            m_type = m.get("type", "")
            if m_type == "human":
                content = m.get("content", "")
                if isinstance(content, list):
                    texts = [b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text"]
                    content = "\n".join(texts) if texts else ""
                serialized.append({"role": "user", "content": _strip_user_context(content), "id": m.get("id", "")})
            elif m_type == "ai":
                content = m.get("content", "")
                if isinstance(content, list):
                    texts = [b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text"]
                    content = "\n".join(texts) if texts else ""
                additional_kwargs = m.get("additional_kwargs", {}) or {}
                reasoning = additional_kwargs.get("reasoning_content", "") or additional_kwargs.get("reasoning", "")
                serialized.append({
                    "role": "ai",
                    "content": content,
                    "reasoning": reasoning,
                    "tool_calls": m.get("tool_calls", []),
                    "id": m.get("id", ""),
                })
        return {"messages": serialized, "title": values.get("title", "")}
    except Exception:
        log.exception("get_thread_history failed")
        return {"messages": []}


@router.post("/api/threads/{thread_id}/upload")
async def upload_file(thread_id: str, file: UploadFile = File(...), current_user: dict = Depends(get_current_user)):
    if thread_id not in _thread_store:
        return JSONResponse({"error": "Thread not found"}, status_code=404)
    if not file.filename:
        return JSONResponse({"error": "No filename"}, status_code=400)
    tmp = PROJECT_ROOT / ".tmp" / file.filename
    tmp.parent.mkdir(parents=True, exist_ok=True)
    with open(tmp, "wb") as f:
        while chunk := await file.read(8192):
            f.write(chunk)
    try:
        result = _ws._client_instance.upload_files(thread_id, [tmp])
        return result
    except Exception as e:
        log.error("Upload failed: %s", e)
        return JSONResponse({"error": str(e)}, status_code=500)
    finally:
        tmp.unlink(missing_ok=True)


@router.get("/api/threads/{thread_id}/uploads")
async def list_uploads(thread_id: str, current_user: dict = Depends(get_current_user)):
    return _ws._client_instance.list_uploads(thread_id)


@router.delete("/api/threads/{thread_id}/uploads/{filename:path}")
async def delete_upload(thread_id: str, filename: str, current_user: dict = Depends(get_current_user)):
    try:
        return _ws._client_instance.delete_upload(thread_id, filename)
    except FileNotFoundError:
        return JSONResponse({"error": "File not found"}, status_code=404)


@router.get("/api/threads/{thread_id}/artifacts/{path:path}")
async def serve_artifact(thread_id: str, path: str):
    try:
        data, mime = _ws._client_instance.get_artifact(thread_id, path)
        return Response(content=data, media_type=mime)
    except FileNotFoundError:
        return HTMLResponse("<h1>404 Not Found</h1>", status_code=404)
    except ValueError:
        return HTMLResponse("<h1>403 Forbidden</h1>", status_code=403)


_FLAT_WORKSPACE = PROJECT_ROOT / "workspace"


@router.put("/api/threads/{thread_id}/title")
async def rename_thread(thread_id: str, body: dict, current_user: dict = Depends(get_current_user)):
    """Rename a thread. Updates the checkpoint title so list_threads/get_thread reflect it."""
    new_title = (body.get("title") or "").strip()
    if not new_title:
        raise JSONResponse({"error": "Title is required"}, status_code=400)

    def _rename():
        cp = get_checkpointer()
        if cp is None:
            return True  # no checkpointer = nothing to update, not an error
        config = {"configurable": {"thread_id": thread_id, "checkpoint_ns": ""}}
        cp_tuple = cp.get_tuple(config)
        if cp_tuple is None:
            return True  # thread has no checkpoints yet (empty) — not an error
        checkpoint = dict(cp_tuple.checkpoint)
        metadata = dict(cp_tuple.metadata)
        channel_values = dict(checkpoint.get("channel_values", {}))
        channel_values["title"] = new_title
        checkpoint["channel_values"] = channel_values
        cp.put(config, checkpoint, metadata, {})
        return True

    loop = asyncio.get_running_loop()
    await loop.run_in_executor(_executor, _rename)
    return {"ok": True, "title": new_title}


def _user_workspace_path(uid: str) -> Path:
    """Return the per-user workspace directory, creating it if needed."""
    path = WORKSPACES_ROOT / uid
    path.mkdir(parents=True, exist_ok=True)
    return path


@router.get("/api/workspace/files")
async def list_workspace_files(current_user: dict = Depends(get_current_user)):
    user_ws = _user_workspace_path(current_user["id"])
    if not user_ws.exists():
        return {"files": []}
    files = []
    for f in sorted(user_ws.rglob("*")):
        if f.is_file() and f.name != ".gitkeep":
            rel = f.relative_to(user_ws)
            files.append({"name": str(rel), "size": f.stat().st_size, "url": f"/api/workspace/files/{rel}"})
    return {"files": files, "count": len(files)}


@router.get("/api/workspace/files/{path:path}")
async def serve_workspace_file(path: str, current_user: dict = Depends(get_current_user)):
    user_ws = _user_workspace_path(current_user["id"])
    file_path = (user_ws / path).resolve()
    try:
        file_path.relative_to(user_ws.resolve())
    except ValueError:
        return HTMLResponse("<h1>403 Forbidden</h1>", status_code=403)
    if not file_path.is_file():
        return HTMLResponse("<h1>404 Not Found</h1>", status_code=404)
    return FileResponse(str(file_path))


@router.post("/api/runs/stream")
async def chat_stream(body: ChatRequest, current_user: dict = Depends(get_current_user)):
    thread_id = body.thread_id or str(uuid.uuid4())
    if thread_id not in _thread_store:
        _thread_store[thread_id] = []

    uid = current_user["id"]

    # ── Per-user context integration ──
    ctx = _context_builder.build(uid)
    augmented_message = ContextPromptFormatter.inject_user_context(body.message, ctx)

    # Per-user client with filtered available_skills
    client = _ws._client_pool.get_client(
        user_id=uid,
        available_skills=ctx.available_skills if ctx.available_skills else None,
    )
    # ── End per-user context ──

    # ── Auto-init user workspace ──
    user_workspace = WORKSPACES_ROOT / uid
    user_workspace.mkdir(parents=True, exist_ok=True)
    soul_path = user_workspace / "SOUL.md"
    if not soul_path.exists():
        global_soul = PROJECT_ROOT / ".deer-flow" / "SOUL.md"
        if global_soul.exists():
            shutil.copy2(str(global_soul), str(soul_path))
    # ── End auto-init ──

    queue: asyncio.Queue[str] = asyncio.Queue()

    async def event_generator():
        loop = asyncio.get_running_loop()

        # ── Set deerflow user context (copied to executor thread) ──
        df_user = SimpleNamespace(id=uid)
        df_token = df_set_current_user(df_user)
        # ── End set user context ──

        def send(data: dict):
            loop.call_soon_threadsafe(queue.put_nowait, json.dumps(data, ensure_ascii=False))

        def _run_stream():
            try:
                for event in client.stream(augmented_message, thread_id=thread_id):
                    if event.type == "messages-tuple":
                        data = event.data
                        msg_type = data.get("type")
                        if msg_type == "ai":
                            content = data.get("content", "")
                            tool_calls = data.get("tool_calls")
                            additional_kwargs = data.get("additional_kwargs", {}) or {}
                            reasoning = additional_kwargs.get("reasoning_content")
                            if not reasoning:
                                reasoning = additional_kwargs.get("reasoning")
                            if reasoning and isinstance(reasoning, str) and reasoning.strip():
                                send({"type": "reasoning", "content": reasoning})
                            if content:
                                send({"type": "ai", "content": content})
                            if tool_calls:
                                for tc in tool_calls:
                                    send({"type": "tool_call", "name": tc.get("name", ""), "args": tc.get("args", {})})
                        elif msg_type == "tool":
                            send({"type": "tool", "name": data.get("name", ""), "content": str(data.get("content", ""))[:500]})
                    elif event.type == "values":
                        # Skip values events during streaming — sending them causes
                        # the frontend to re-initialize message state mid-stream via
                        # the values event handler, overwriting accumulated AI content.
                        # History is loaded separately via GET /api/threads/{tid}/history.
                        pass
                    elif event.type == "end":
                        send({"type": "done", "usage": event.data.get("usage", {})})
                        return
            except Exception as e:
                log.error("Stream error: %s", e, exc_info=True)
                send({"type": "error", "content": str(e)})

        try:
            await loop.run_in_executor(_executor, _run_stream)
            await queue.put(None)
        finally:
            reset_current_user(df_token)

    async def sse_generator():
        gen = event_generator()
        gen_task = asyncio.create_task(gen)
        try:
            while True:
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=300)
                    if msg is None:
                        break
                    yield f"data: {msg}\n\n"
                except asyncio.TimeoutError:
                    yield f"data: {json.dumps({'type': 'done', 'usage': {}})}\n\n"
                    break
        finally:
            gen_task.cancel()
            try:
                await gen_task
            except asyncio.CancelledError:
                pass

    return StreamingResponse(
        sse_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
            "Access-Control-Allow-Origin": "*",
        },
    )


# ── Skill Request Endpoints (user-facing) ──


@router.post("/api/skills/request")
async def request_skill(body: dict, current_user: dict = Depends(get_current_user)):
    skill_name = body.get("skill_name", "").strip()
    if not skill_name:
        raise HTTPException(status_code=400, detail="Skill name required")
    conn = get_conn()
    try:
        existing = conn.execute(
            "SELECT id, status FROM skill_requests WHERE user_id = ? AND skill_name = ?",
            (current_user["id"], skill_name),
        ).fetchone()
        if existing:
            return {"status": existing["status"], "already_exists": True}
        req_id = str(uuid.uuid4())
        conn.execute(
            "INSERT INTO skill_requests (id, user_id, skill_name) VALUES (?, ?, ?)",
            (req_id, current_user["id"], skill_name),
        )
        conn.commit()
    finally:
        conn.close()
    return {"id": req_id, "status": "pending", "ok": True}


@router.get("/api/skills/requests")
async def my_skill_requests(current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT * FROM skill_requests WHERE user_id = ? ORDER BY created_at DESC",
            (current_user["id"],),
        ).fetchall()
        return {"requests": dicts_from_rows(rows)}
    finally:
        conn.close()


@router.get("/api/skills/user-access")
async def user_skill_access(current_user: dict = Depends(get_current_user)):
    # 1. Get all platform skills from DeerFlowClient
    platform_skills = []
    if _ws._client_instance:
        try:
            result = _ws._client_instance.list_skills(enabled_only=False)
            platform_skills = result.get("skills", [])
        except Exception:
            pass

    # 2. Get user's accessible skills from UserContextBuilder
    ctx = _context_builder.build(current_user["id"])
    accessible = ctx.available_skills

    # 3. Get user's pending requests
    conn = get_conn()
    try:
        pending = conn.execute(
            "SELECT skill_name, status, created_at FROM skill_requests WHERE user_id = ?",
            (current_user["id"],),
        ).fetchall()
    finally:
        conn.close()

    pending_map = {r["skill_name"]: r["status"] for r in pending}
    pending_list = [
        {"skill_name": r["skill_name"], "status": r["status"], "created_at": r["created_at"]}
        for r in pending
    ]

    # 4. Annotate each platform skill with user's access status
    accessible_set = set(accessible) if accessible else set()
    annotated = []
    for s in platform_skills:
        name = s.get("name", "")
        status = "accessible" if name in accessible_set else "none"
        if name in pending_map:
            status = pending_map[name]
        annotated.append({**s, "user_status": status})

    return {
        "platform_skills": annotated,
        "accessible_skills": list(accessible_set),
        "pending_requests": pending_list,
    }
