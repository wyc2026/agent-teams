"""File and document management API routes — project/workspace/task file storage."""
import uuid
import io
import shutil
import zipfile
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from fastapi.responses import FileResponse, JSONResponse, HTMLResponse, StreamingResponse
from webapp.database import get_conn, dicts_from_rows
from webapp.auth import get_current_user
from webapp.state import log, WORKSPACES_ROOT, AGENTS_ROOT

router = APIRouter()

# Built-in document type directories created per-project
BUILTIN_DOC_TYPES = ["需求文档", "设计文档", "分析报告", "项目计划"]


def _user_workspace_path(uid: str) -> Path:
    p = WORKSPACES_ROOT / uid
    p.mkdir(parents=True, exist_ok=True)
    return p


def _project_path(uid: str, project_id: str) -> Path:
    p = _user_workspace_path(uid) / "projects" / project_id
    p.mkdir(parents=True, exist_ok=True)
    return p


def _task_path(uid: str, project_id: str, task_id: str) -> Path:
    p = _project_path(uid, project_id) / "tasks" / task_id
    p.mkdir(parents=True, exist_ok=True)
    return p


def _common_path(uid: str) -> Path:
    p = _user_workspace_path(uid) / "common"
    p.mkdir(parents=True, exist_ok=True)
    return p


def _agent_workspace_path(agent_id: str) -> Path:
    p = AGENTS_ROOT / agent_id
    p.mkdir(parents=True, exist_ok=True)
    return p


def _agent_common_path(agent_id: str) -> Path:
    p = _agent_workspace_path(agent_id) / "common"
    p.mkdir(parents=True, exist_ok=True)
    return p


def _ensure_project_dirs(uid: str, project_id: str):
    """Create built-in document type directories for a project."""
    proj_path = _project_path(uid, project_id)
    for dtype in BUILTIN_DOC_TYPES:
        (proj_path / dtype).mkdir(parents=True, exist_ok=True)


def _path_traversal_safe(workspace_root: Path, requested_path: str) -> Path | None:
    """Validate no path traversal. Returns resolved Path or None."""
    resolved = (workspace_root / requested_path).resolve()
    try:
        resolved.relative_to(workspace_root.resolve())
    except ValueError:
        return None
    return resolved


def _build_tree(dir_path: Path, base_path: Path) -> list[dict]:
    """Build a recursive file tree from a directory."""
    entries = []
    try:
        for child in sorted(dir_path.iterdir()):
            rel = child.relative_to(base_path)
            if child.is_dir():
                entries.append({
                    "name": child.name,
                    "type": "directory",
                    "path": str(rel),
                    "children": _build_tree(child, base_path),
                })
            elif child.is_file() and child.name != ".gitkeep":
                entries.append({
                    "name": child.name,
                    "type": "file",
                    "path": str(rel),
                    "size": child.stat().st_size,
                })
    except PermissionError:
        pass
    return entries


# ── Project File Endpoints ──


@router.get("/api/files/projects/{project_id}/tree")
async def project_file_tree(project_id: str, current_user: dict = Depends(get_current_user)):
    """Get recursive file tree for a project's workspace directory.
    Includes common (shared) files at the top level as a '公共文档' directory."""
    proj_path = _project_path(current_user["id"], project_id)
    tree = _build_tree(proj_path, proj_path)
    # Include common files at the top of the tree
    common_path = _common_path(current_user["id"])
    if common_path.exists() and any(common_path.iterdir()):
        common_tree = _build_tree(common_path, common_path)
        if common_tree:
            tree.insert(0, {
                "name": "公共文档",
                "type": "directory",
                "path": "公共文档",
                "children": common_tree,
            })
    return {"tree": tree, "project_id": project_id}


@router.post("/api/files/projects/{project_id}/upload")
async def project_file_upload(
    project_id: str,
    file: UploadFile = File(...),
    directory: str = Form(""),
    current_user: dict = Depends(get_current_user),
):
    """Upload a file to a project's workspace subdirectory."""
    if not file.filename:
        return JSONResponse({"error": "No filename"}, status_code=400)
    proj_path = _project_path(current_user["id"], project_id)
    target_dir = proj_path / directory if directory else proj_path
    target_dir.mkdir(parents=True, exist_ok=True)
    dest = target_dir / file.filename
    # Handle duplicate filenames
    counter = 1
    stem = dest.stem
    suffix = dest.suffix
    while dest.exists():
        dest = target_dir / f"{stem}_{counter}{suffix}"
        counter += 1
    try:
        content = await file.read()
        dest.write_bytes(content)
    except Exception as e:
        log.error("File upload failed: %s", e)
        return JSONResponse({"error": str(e)}, status_code=500)
    rel = dest.relative_to(_user_workspace_path(current_user["id"]))
    return {
        "name": dest.name,
        "size": len(content),
        "path": str(rel),
        "url": f"/api/workspace/files/{rel}",
    }


@router.delete("/api/files/projects/{project_id}/files/{path:path}")
async def project_file_delete(
    project_id: str, path: str, current_user: dict = Depends(get_current_user)
):
    """Delete a file from a project's workspace."""
    proj_path = _project_path(current_user["id"], project_id)
    file_path = _path_traversal_safe(proj_path, path)
    if file_path is None:
        return HTMLResponse("<h1>403 Forbidden</h1>", status_code=403)
    if not file_path.is_file():
        return JSONResponse({"error": "File not found"}, status_code=404)
    file_path.unlink()
    return {"ok": True}


@router.get("/api/files/projects/{project_id}/download")
async def project_file_download(
    project_id: str, current_user: dict = Depends(get_current_user)
):
    """Download all project workspace files as a zip archive."""
    proj_path = _project_path(current_user["id"], project_id)
    if not proj_path.exists() or not any(proj_path.iterdir()):
        raise HTTPException(404, "No files to download")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in proj_path.rglob("*"):
            if f.is_file() and f.name != ".gitkeep":
                arcname = f.relative_to(proj_path)
                zf.write(f, arcname)
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="project_{project_id[:8]}.zip"'
        },
    )


# ── Directory Management ──


@router.post("/api/files/directories")
async def create_directory(body: dict, current_user: dict = Depends(get_current_user)):
    """Create a custom subdirectory under a project or common space."""
    project_id = body.get("project_id", "")
    dir_name = (body.get("name") or "").strip()
    parent = (body.get("parent") or "").strip()
    if not dir_name:
        raise HTTPException(400, "Directory name required")
    if project_id:
        base = _project_path(current_user["id"], project_id)
    else:
        base = _common_path(current_user["id"])
    if parent:
        base = base / parent
    target = base / dir_name
    target.mkdir(parents=True, exist_ok=True)
    return {"ok": True, "path": str(target.relative_to(_user_workspace_path(current_user["id"])))}


# ── File Move ──


@router.post("/api/files/move")
async def move_file(body: dict, current_user: dict = Depends(get_current_user)):
    """Move a file between projects/directories within the user's workspace."""
    source_path = body.get("source_path", "")
    dest_project_id = body.get("dest_project_id", "")
    dest_directory = body.get("dest_directory", "")
    filename = body.get("filename", "")

    uid = current_user["id"]
    src_full = _user_workspace_path(uid) / source_path
    src_full = src_full.resolve()
    try:
        src_full.relative_to(_user_workspace_path(uid).resolve())
    except ValueError:
        raise HTTPException(403, "Source path invalid")

    if not src_full.is_file():
        raise HTTPException(404, "Source file not found")

    if dest_project_id:
        dest_base = _project_path(uid, dest_project_id)
    else:
        dest_base = _common_path(uid)
    if dest_directory:
        dest_base = dest_base / dest_directory
    dest_base.mkdir(parents=True, exist_ok=True)
    dest_file = dest_base / (filename or src_full.name)

    # Handle duplicate at destination
    counter = 1
    stem = dest_file.stem
    suffix = dest_file.suffix
    while dest_file.exists():
        dest_file = dest_base / f"{stem}_{counter}{suffix}"
        counter += 1

    shutil.move(str(src_full), str(dest_file))
    rel = dest_file.relative_to(_user_workspace_path(uid))
    return {
        "ok": True,
        "path": str(rel),
        "url": f"/api/workspace/files/{rel}",
        "size": dest_file.stat().st_size,
    }


# ── Common Space (tasks without projects) ──


@router.post("/api/files/common/upload")
async def common_file_upload(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
):
    """Upload a file to the common (non-project) space."""
    if not file.filename:
        return JSONResponse({"error": "No filename"}, status_code=400)
    common = _common_path(current_user["id"])
    dest = common / file.filename
    counter = 1
    stem = dest.stem
    suffix = dest.suffix
    while dest.exists():
        dest = common / f"{stem}_{counter}{suffix}"
        counter += 1
    try:
        content = await file.read()
        dest.write_bytes(content)
    except Exception as e:
        log.error("Common file upload failed: %s", e)
        return JSONResponse({"error": str(e)}, status_code=500)
    rel = dest.relative_to(_user_workspace_path(current_user["id"]))
    return {
        "name": dest.name,
        "size": len(content),
        "path": str(rel),
        "url": f"/api/workspace/files/{rel}",
    }


@router.get("/api/files/common")
async def list_common_files(current_user: dict = Depends(get_current_user)):
    """List files in the common (non-project) space."""
    common = _common_path(current_user["id"])
    files = []
    for f in sorted(common.rglob("*")):
        if f.is_file() and f.name != ".gitkeep":
            rel = f.relative_to(_user_workspace_path(current_user["id"]))
            files.append({"name": str(rel), "size": f.stat().st_size, "url": f"/api/workspace/files/{rel}"})
    return {"files": files, "count": len(files)}


@router.delete("/api/files/common/delete")
async def common_file_delete(body: dict, current_user: dict = Depends(get_current_user)):
    """Delete a file from the common space."""
    path = body.get("path", "")
    if not path:
        raise HTTPException(400, "Path required")
    common = _common_path(current_user["id"])
    file_path = _path_traversal_safe(common, path)
    if file_path is None:
        raise HTTPException(403, "Invalid path")
    if not file_path.is_file():
        raise HTTPException(404, "File not found")
    file_path.unlink()
    return {"ok": True}


# ── Task File Endpoints ──


@router.post("/api/files/tasks/{task_id}/upload")
async def task_file_upload(
    task_id: str,
    file: UploadFile = File(...),
    project_id: str = Form(""),
    directory: str = Form(""),
    current_user: dict = Depends(get_current_user),
):
    """Upload a file to a task's workspace directory."""
    if not file.filename:
        return JSONResponse({"error": "No filename"}, status_code=400)
    if not project_id:
        return JSONResponse({"error": "project_id required"}, status_code=400)
    task_dir = _task_path(current_user["id"], project_id, task_id)
    target_dir = task_dir / directory if directory else task_dir
    target_dir.mkdir(parents=True, exist_ok=True)
    dest = target_dir / file.filename
    counter = 1
    stem = dest.stem
    suffix = dest.suffix
    while dest.exists():
        dest = target_dir / f"{stem}_{counter}{suffix}"
        counter += 1
    try:
        content = await file.read()
        dest.write_bytes(content)
    except Exception as e:
        log.error("Task file upload failed: %s", e)
        return JSONResponse({"error": str(e)}, status_code=500)
    rel = dest.relative_to(_user_workspace_path(current_user["id"]))
    return {
        "name": dest.name,
        "size": len(content),
        "path": str(rel),
        "url": f"/api/workspace/files/{rel}",
    }


@router.get("/api/files/tasks/{task_id}")
async def list_task_files(
    task_id: str,
    project_id: str = "",
    current_user: dict = Depends(get_current_user),
):
    """List files for a specific task."""
    if not project_id:
        return JSONResponse({"error": "project_id required"}, status_code=400)
    task_dir = _task_path(current_user["id"], project_id, task_id)
    files = []
    for f in sorted(task_dir.rglob("*")):
        if f.is_file() and f.name != ".gitkeep":
            rel = f.relative_to(_user_workspace_path(current_user["id"]))
            files.append({"name": str(rel), "size": f.stat().st_size, "url": f"/api/workspace/files/{rel}"})
    return {"files": files, "count": len(files)}


# ── Project Data Sources ──


@router.get("/api/projects/{project_id}/data-sources")
async def list_data_sources(project_id: str, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT * FROM project_data_sources WHERE project_id = ? ORDER BY created_at DESC",
            (project_id,),
        ).fetchall()
        return {"sources": dicts_from_rows(rows)}
    finally:
        conn.close()


@router.post("/api/projects/{project_id}/data-sources")
async def create_data_source(
    project_id: str, body: dict, current_user: dict = Depends(get_current_user)
):
    name = (body.get("name") or "").strip()
    url = (body.get("url") or "").strip()
    if not name or not url:
        raise HTTPException(400, "Name and URL are required")
    sid = str(uuid.uuid4())
    conn = get_conn()
    try:
        conn.execute(
            "INSERT INTO project_data_sources (id, project_id, name, url, description) VALUES (?, ?, ?, ?, ?)",
            (sid, project_id, name, url, body.get("description", "")),
        )
        conn.commit()
    finally:
        conn.close()
    return {"id": sid, "ok": True}


@router.delete("/api/projects/data-sources/{source_id}")
async def delete_data_source(source_id: str, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM project_data_sources WHERE id = ?", (source_id,))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.get("/api/workspace/files/{path:path}")
async def serve_workspace_file(
    path: str, current_user: dict = Depends(get_current_user)
):
    """Serve a file from the user's workspace by relative path."""
    workspace_root = _user_workspace_path(current_user["id"])
    file_path = _path_traversal_safe(workspace_root, path)
    if file_path is None:
        raise HTTPException(403, "Invalid path")
    if not file_path.is_file():
        raise HTTPException(404, "File not found")
    return FileResponse(str(file_path))


@router.get("/api/agent-workspace/{agent_id}/files/{path:path}")
async def serve_agent_workspace_file(
    agent_id: str, path: str, current_user: dict = Depends(get_current_user)
):
    """Serve a file from an agent's workspace by relative path."""
    workspace_root = _agent_workspace_path(agent_id)
    file_path = _path_traversal_safe(workspace_root, path)
    if file_path is None:
        raise HTTPException(403, "Invalid path")
    if not file_path.is_file():
        raise HTTPException(404, "File not found")
    return FileResponse(str(file_path))
