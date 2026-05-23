"""Admin API routes — user management, role management, skill/tool config."""
import uuid
import yaml
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException
from webapp.database import get_conn, dicts_from_rows
from webapp.auth import hash_password, get_current_user
from webapp.state import log, PROJECT_ROOT, WORKSPACES_ROOT
from webapp import state as _ws

router = APIRouter()


async def admin_required(current_user: dict = Depends(get_current_user)):
    if current_user.get("role_id") != "role-admin":
        raise HTTPException(status_code=403, detail="Admin only")
    return current_user


# ── User Management ──


@router.get("/api/admin/users")
async def admin_list_users(admin=Depends(admin_required)):
    conn = get_conn()
    try:
        rows = conn.execute(
            """SELECT u.id, u.username, u.email, u.display_name, u.role_id, u.is_active,
                      u.created_at, r.name as role_name
               FROM users u JOIN roles r ON u.role_id = r.id ORDER BY u.created_at DESC"""
        ).fetchall()
    finally:
        conn.close()
    return {"users": dicts_from_rows(rows)}


@router.post("/api/admin/users")
async def admin_create_user(body: dict, admin=Depends(admin_required)):
    username = body.get("username", "").strip()
    password = body.get("password", "123456")
    display_name = body.get("display_name", username)
    role_id = body.get("role_id", "role-dev")
    email = body.get("email", "")

    if not username:
        raise HTTPException(status_code=400, detail="用户名不能为空")
    conn = get_conn()
    try:
        existing = conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
        if existing:
            raise HTTPException(status_code=400, detail="用户名已存在")
        user_id = str(uuid.uuid4())
        conn.execute(
            "INSERT INTO users (id, username, password_hash, display_name, role_id, email) VALUES (?, ?, ?, ?, ?, ?)",
            (user_id, username, hash_password(password), display_name, role_id, email),
        )
        conn.execute(
            "INSERT OR IGNORE INTO employee_profiles (user_id) VALUES (?)",
            (user_id,),
        )
        conn.commit()
    finally:
        conn.close()
    return {"id": user_id, "ok": True}


@router.put("/api/admin/users/{user_id}")
async def admin_update_user(user_id: str, body: dict, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        fields = []
        values = []
        for key in ("display_name", "email", "role_id", "is_active"):
            if key in body:
                fields.append(f"{key} = ?")
                values.append(body[key])
        if fields:
            fields.append("updated_at = datetime('now')")
            values.append(user_id)
            conn.execute(f"UPDATE users SET {', '.join(fields)} WHERE id = ?", values)
            conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.delete("/api/admin/users/{user_id}")
async def admin_delete_user(user_id: str, admin=Depends(admin_required)):
    if user_id == "admin":
        raise HTTPException(status_code=400, detail="不能删除默认管理员")
    conn = get_conn()
    try:
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


# ── Role Management ──


@router.get("/api/admin/roles")
async def admin_list_roles(admin=Depends(admin_required)):
    conn = get_conn()
    try:
        rows = conn.execute("SELECT * FROM roles ORDER BY is_builtin DESC, name ASC").fetchall()
        roles = dicts_from_rows(rows)
        for r in roles:
            skills = conn.execute(
                "SELECT skill_name FROM role_skills WHERE role_id = ? AND enabled = 1", (r["id"],)
            ).fetchall()
            r["skills"] = [s["skill_name"] for s in skills]
            tools = conn.execute(
                "SELECT tool_name FROM role_tools WHERE role_id = ? AND enabled = 1", (r["id"],)
            ).fetchall()
            r["tools"] = [t["tool_name"] for t in tools]
    finally:
        conn.close()
    return {"roles": roles}


@router.post("/api/admin/roles")
async def admin_create_role(body: dict, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        rid = str(uuid.uuid4())
        conn.execute(
            "INSERT INTO roles (id, name, description) VALUES (?, ?, ?)",
            (rid, body.get("name", ""), body.get("description", "")),
        )
        conn.commit()
    finally:
        conn.close()
    return {"id": rid, "ok": True}


@router.put("/api/admin/roles/{role_id}")
async def admin_update_role(role_id: str, body: dict, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        if "name" in body:
            conn.execute("UPDATE roles SET name = ? WHERE id = ?", (body["name"], role_id))
        if "description" in body:
            conn.execute("UPDATE roles SET description = ? WHERE id = ?", (body["description"], role_id))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.delete("/api/admin/roles/{role_id}")
async def admin_delete_role(role_id: str, admin=Depends(admin_required)):
    if role_id == "role-admin":
        raise HTTPException(status_code=400, detail="不能删除管理员角色")
    conn = get_conn()
    try:
        conn.execute("DELETE FROM roles WHERE id = ? AND is_builtin = 0", (role_id,))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.put("/api/admin/roles/{role_id}/skills")
async def admin_set_role_skills(role_id: str, body: dict, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM role_skills WHERE role_id = ?", (role_id,))
        for sk in body.get("skills", []):
            conn.execute(
                "INSERT INTO role_skills (id, role_id, skill_name) VALUES (?, ?, ?)",
                (str(uuid.uuid4()), role_id, sk),
            )
        conn.commit()
    finally:
        conn.close()
    if _ws._client_pool:
        _ws._client_pool.invalidate_all()
    return {"ok": True}


@router.put("/api/admin/roles/{role_id}/tools")
async def admin_set_role_tools(role_id: str, body: dict, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM role_tools WHERE role_id = ?", (role_id,))
        for tl in body.get("tools", []):
            conn.execute(
                "INSERT INTO role_tools (id, role_id, tool_name) VALUES (?, ?, ?)",
                (str(uuid.uuid4()), role_id, tl),
            )
        conn.commit()
    finally:
        conn.close()
    if _ws._client_pool:
        _ws._client_pool.invalidate_all()
    return {"ok": True}


# ── User-level overrides ──


@router.put("/api/admin/users/{user_id}/skills")
async def admin_set_user_skills(user_id: str, body: dict, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM user_skills WHERE user_id = ?", (user_id,))
        for sk in body.get("skills", []):
            conn.execute(
                "INSERT INTO user_skills (id, user_id, skill_name) VALUES (?, ?, ?)",
                (str(uuid.uuid4()), user_id, sk),
            )
        conn.commit()
    finally:
        conn.close()
    if _ws._client_pool:
        _ws._client_pool.invalidate_user(user_id)
    return {"ok": True}


@router.put("/api/admin/users/{user_id}/tools")
async def admin_set_user_tools(user_id: str, body: dict, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM user_tools WHERE user_id = ?", (user_id,))
        for tl in body.get("tools", []):
            conn.execute(
                "INSERT INTO user_tools (id, user_id, tool_name) VALUES (?, ?, ?)",
                (str(uuid.uuid4()), user_id, tl),
            )
        conn.commit()
    finally:
        conn.close()
    if _ws._client_pool:
        _ws._client_pool.invalidate_user(user_id)
    return {"ok": True}


@router.get("/api/admin/skills")
async def admin_list_skills(admin=Depends(admin_required)):
    if _ws._client_instance is None:
        return {"skills": []}
    try:
        result = _ws._client_instance.list_skills(enabled_only=False)
        return result
    except Exception:
        log.exception("list_skills failed")
        return {"skills": []}


# ── Per-user SOUL.md management ──


@router.get("/api/admin/users/{user_id}/soul")
async def admin_get_user_soul(user_id: str, admin=Depends(admin_required)):
    soul_path = WORKSPACES_ROOT / user_id / "SOUL.md"
    if not soul_path.exists():
        return {"content": None}
    return {"content": soul_path.read_text(encoding="utf-8")}


@router.put("/api/admin/users/{user_id}/soul")
async def admin_update_user_soul(user_id: str, body: dict, admin=Depends(admin_required)):
    content = body.get("content", "").strip()
    soul_path = WORKSPACES_ROOT / user_id / "SOUL.md"
    soul_path.parent.mkdir(parents=True, exist_ok=True)
    soul_path.write_text(content, encoding="utf-8")
    if _ws._client_pool:
        _ws._client_pool.invalidate_user(user_id)
    return {"ok": True}


# ── Tools & Skills Endpoints ──


@router.get("/api/admin/tools")
async def admin_list_tools(current_user: dict = Depends(get_current_user)):
    """Read tool definitions from config.yaml."""
    config_path = PROJECT_ROOT / "config.yaml"
    with open(config_path) as f:
        config = yaml.safe_load(f)
    tools = config.get("tools", [])
    tool_groups = config.get("tool_groups", [])
    return {"tools": tools, "tool_groups": tool_groups}


@router.get("/api/admin/users/{user_id}/skills")
async def admin_get_user_skills(user_id: str, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT skill_name FROM user_skills WHERE user_id = ? AND enabled = 1", (user_id,)
        ).fetchall()
        return {"skills": [r["skill_name"] for r in rows]}
    finally:
        conn.close()


@router.get("/api/admin/users/{user_id}/tools")
async def admin_get_user_tools(user_id: str, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT tool_name FROM user_tools WHERE user_id = ? AND enabled = 1", (user_id,)
        ).fetchall()
        return {"tools": [r["tool_name"] for r in rows]}
    finally:
        conn.close()


@router.post("/api/admin/skills")
async def admin_create_skill(body: dict, admin=Depends(admin_required)):
    """Register a new skill by creating its SKILL.md on disk."""
    name = body.get("name", "").strip()
    description = body.get("description", "")
    category = body.get("category", "custom")
    if not name:
        raise HTTPException(400, "Skill name required")
    skills_root = PROJECT_ROOT / "skills" / category / name
    skills_root.mkdir(parents=True, exist_ok=True)
    content = f"""---
name: {name}
description: {description}
category: {category}
---

# {name}

{description}
"""
    (skills_root / "SKILL.md").write_text(content, encoding="utf-8")
    return {"name": name, "description": description, "category": category, "ok": True}


@router.put("/api/admin/skills/{skill_name}")
async def admin_toggle_skill(skill_name: str, body: dict, admin=Depends(admin_required)):
    """Toggle a skill's enabled status via DeerFlowClient."""
    enabled = body.get("enabled", True)
    if _ws._client_instance is None:
        raise HTTPException(503, "Client not initialized")
    try:
        result = _ws._client_instance.update_skill(skill_name, enabled=enabled)
        return result
    except ValueError as e:
        raise HTTPException(404, str(e))


@router.get("/api/admin/skill-requests")
async def admin_list_skill_requests(admin=Depends(admin_required)):
    conn = get_conn()
    try:
        rows = conn.execute(
            """SELECT sr.*, u.display_name as user_display_name
               FROM skill_requests sr
               JOIN users u ON u.id = sr.user_id
               ORDER BY sr.created_at DESC"""
        ).fetchall()
        return {"requests": dicts_from_rows(rows)}
    finally:
        conn.close()


@router.put("/api/admin/skill-requests/{request_id}/approve")
async def admin_approve_skill_request(request_id: str, admin=Depends(admin_required)):
    conn = get_conn()
    user_id = None
    try:
        req = conn.execute("SELECT * FROM skill_requests WHERE id = ?", (request_id,)).fetchone()
        if not req:
            raise HTTPException(404, "Request not found")
        if req["status"] != "pending":
            raise HTTPException(400, "Request already processed")
        user_id = req["user_id"]
        conn.execute(
            "UPDATE skill_requests SET status = 'approved', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?",
            (admin["id"], request_id),
        )
        conn.execute(
            "INSERT OR IGNORE INTO user_skills (id, user_id, skill_name) VALUES (?, ?, ?)",
            (str(uuid.uuid4()), user_id, req["skill_name"]),
        )
        conn.commit()
    finally:
        conn.close()
    if user_id and _ws._client_pool:
        _ws._client_pool.invalidate_user(user_id)
    return {"ok": True}


@router.put("/api/admin/skill-requests/{request_id}/deny")
async def admin_deny_skill_request(request_id: str, body: dict, admin=Depends(admin_required)):
    note = body.get("note", "")
    conn = get_conn()
    try:
        req = conn.execute("SELECT * FROM skill_requests WHERE id = ?", (request_id,)).fetchone()
        if not req:
            raise HTTPException(404, "Request not found")
        if req["status"] != "pending":
            raise HTTPException(400, "Request already processed")
        conn.execute(
            "UPDATE skill_requests SET status = 'denied', review_note = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?",
            (note, admin["id"], request_id),
        )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}
