"""Task API routes — CRUD, status management, my tasks/projects."""
import uuid
from fastapi import APIRouter, Depends, HTTPException
from webapp.database import get_conn, dicts_from_rows
from webapp.auth import get_current_user

router = APIRouter()


@router.get("/api/assignable-users")
async def assignable_users(current_user: dict = Depends(get_current_user)):
    """Return all active users and agents for task assignment."""
    conn = get_conn()
    try:
        users = conn.execute(
            "SELECT id, display_name as name, 'user' as type FROM users WHERE is_active = 1 ORDER BY display_name"
        ).fetchall()
        agents = conn.execute(
            "SELECT id, name, agent_name, avatar, user_id, is_digital_twin, is_public, owner_id, run_mode, 'agent' as type FROM agents WHERE is_active = 1 ORDER BY is_digital_twin, name"
        ).fetchall()
        result = []
        for u in users:
            result.append({"id": u["id"], "name": u["name"], "type": "user", "is_agent": False})
        for a in agents:
            result.append({
                "id": a["id"], "name": a["name"], "agent_name": a["agent_name"],
                "avatar": a["avatar"], "user_id": a["user_id"],
                "is_digital_twin": bool(a["is_digital_twin"]),
                "is_public": bool(a["is_public"]),
                "owner_id": a["owner_id"],
                "run_mode": a["run_mode"] or "cloud",
                "type": "agent", "is_agent": True
            })
        return {"assignable_users": result}
    finally:
        conn.close()


@router.get("/api/tasks")
async def list_tasks(project_id: str | None = None, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        if project_id:
            rows = conn.execute(
                "SELECT t.*, COALESCE(u.display_name, a.name) as assignee_name FROM tasks t LEFT JOIN users u ON t.assignee_id = u.id LEFT JOIN agents a ON t.assignee_id = a.id WHERE t.project_id = ? ORDER BY t.created_at DESC",
                (project_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT t.*, COALESCE(u.display_name, a.name) as assignee_name FROM tasks t LEFT JOIN users u ON t.assignee_id = u.id LEFT JOIN agents a ON t.assignee_id = a.id ORDER BY t.created_at DESC",
            ).fetchall()
    finally:
        conn.close()
    return {"tasks": dicts_from_rows(rows)}


@router.post("/api/tasks")
async def create_task(body: dict, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        tid = str(uuid.uuid4())
        conn.execute(
            "INSERT INTO tasks (id, project_id, title, description, priority, assignee_id, creator_id, thread_id, due_date, work_mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (tid, body.get("project_id"), body.get("title", ""), body.get("description", ""),
             body.get("priority", "medium"), body.get("assignee_id"), current_user["id"],
             body.get("thread_id"), body.get("due_date"), body.get("work_mode", "self")),
        )
        conn.commit()
    finally:
        conn.close()
    return {"id": tid, "ok": True}


@router.put("/api/tasks/{task_id}")
async def update_task(task_id: str, body: dict, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        for key in ("title", "description", "priority", "assignee_id", "due_date", "project_id", "work_mode"):
            if key in body:
                conn.execute(f"UPDATE tasks SET {key} = ?, updated_at = datetime('now') WHERE id = ?",
                             (body[key], task_id))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.put("/api/tasks/{task_id}/status")
async def update_task_status(task_id: str, body: dict, current_user: dict = Depends(get_current_user)):
    status = body.get("status", "")
    if status not in ("pending", "accepted", "in_progress", "completed", "cancelled"):
        raise HTTPException(status_code=400, detail="Invalid status")
    conn = get_conn()
    try:
        conn.execute("UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ?", (status, task_id))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.delete("/api/tasks/{task_id}")
async def delete_task(task_id: str, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.get("/api/my/tasks")
async def list_my_tasks(current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute(
            """SELECT t.*, p.title as project_title, u.display_name as creator_name
               FROM tasks t
               LEFT JOIN projects p ON t.project_id = p.id
               LEFT JOIN users u ON t.creator_id = u.id
               WHERE t.assignee_id = ?
               ORDER BY
                 CASE t.status
                   WHEN 'pending' THEN 0 WHEN 'accepted' THEN 1
                   WHEN 'in_progress' THEN 2 WHEN 'completed' THEN 3
                   ELSE 4
                 END, t.updated_at DESC""",
            (current_user["id"],),
        ).fetchall()
    finally:
        conn.close()
    return {"tasks": dicts_from_rows(rows)}


@router.get("/api/my/projects")
async def list_my_projects(current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute(
            """SELECT DISTINCT p.* FROM projects p
               LEFT JOIN project_members pm ON p.id = pm.project_id
               WHERE p.creator_id = ? OR pm.user_id = ?
               ORDER BY p.updated_at DESC""",
            (current_user["id"], current_user["id"]),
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
