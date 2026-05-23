"""Project API routes."""
import uuid
from fastapi import APIRouter, Depends, HTTPException
from webapp.database import get_conn, dicts_from_rows
from webapp.auth import get_current_user
from webapp.routes.files import _ensure_project_dirs

router = APIRouter()


@router.get("/api/projects")
async def list_projects(current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute(
            """SELECT p.* FROM projects p
               LEFT JOIN project_members pm ON p.id = pm.project_id AND pm.user_id = ?
               WHERE p.creator_id = ? OR pm.user_id = ?
               ORDER BY p.updated_at DESC""",
            (current_user["id"], current_user["id"], current_user["id"]),
        ).fetchall()
        projects = dicts_from_rows(rows)
        for p in projects:
            members = conn.execute(
                "SELECT u.id, u.display_name, pm.role FROM project_members pm JOIN users u ON pm.user_id = u.id WHERE pm.project_id = ?",
                (p["id"],),
            ).fetchall()
            p["members"] = dicts_from_rows(members)
            task_counts = conn.execute(
                "SELECT status, COUNT(*) as cnt FROM tasks WHERE project_id = ? GROUP BY status",
                (p["id"],),
            ).fetchall()
            p["task_counts"] = {r["status"]: r["cnt"] for r in task_counts}
    finally:
        conn.close()
    return {"projects": projects}


@router.post("/api/projects")
async def create_project(body: dict, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        pid = str(uuid.uuid4())
        project_type = body.get("project_type", "custom")
        conn.execute(
            "INSERT INTO projects (id, title, description, project_type, creator_id, thread_id) VALUES (?, ?, ?, ?, ?, ?)",
            (pid, body.get("title", ""), body.get("description", ""), project_type, current_user["id"], body.get("thread_id")),
        )
        conn.execute(
            "INSERT INTO project_members (id, project_id, user_id, role) VALUES (?, ?, ?, 'owner')",
            (str(uuid.uuid4()), pid, current_user["id"]),
        )
        conn.commit()
    finally:
        conn.close()
    # Create built-in document type directories
    _ensure_project_dirs(current_user["id"], pid)
    return {"id": pid, "ok": True}


@router.get("/api/projects/{project_id}")
async def get_project(project_id: str, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Project not found")
        project = dict(row)
        members = conn.execute(
            "SELECT u.id, u.display_name, pm.role FROM project_members pm JOIN users u ON pm.user_id = u.id WHERE pm.project_id = ?",
            (project_id,),
        ).fetchall()
        project["members"] = dicts_from_rows(members)
        tasks = conn.execute(
            """SELECT t.*, COALESCE(u.display_name, a.name) as assignee_name
               FROM tasks t
               LEFT JOIN users u ON t.assignee_id = u.id
               LEFT JOIN agents a ON t.assignee_id = a.id
               WHERE t.project_id = ? ORDER BY t.created_at DESC""", (project_id,)
        ).fetchall()
        project["tasks"] = dicts_from_rows(tasks)
    finally:
        conn.close()
    return {"project": project}


@router.put("/api/projects/{project_id}")
async def update_project(project_id: str, body: dict, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        for key in ("title", "description", "status", "project_type"):
            if key in body:
                conn.execute(f"UPDATE projects SET {key} = ?, updated_at = datetime('now') WHERE id = ?",
                             (body[key], project_id))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.post("/api/projects/{project_id}/members")
async def add_project_member(project_id: str, body: dict, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        conn.execute(
            "INSERT OR IGNORE INTO project_members (id, project_id, user_id, role) VALUES (?, ?, ?, ?)",
            (str(uuid.uuid4()), project_id, body.get("user_id"), body.get("role", "member")),
        )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.delete("/api/projects/{project_id}/members/{user_id}")
async def remove_project_member(project_id: str, user_id: str, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM project_members WHERE project_id = ? AND user_id = ?", (project_id, user_id))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}
