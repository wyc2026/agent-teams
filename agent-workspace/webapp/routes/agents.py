"""Agent management API routes — admin CRUD + user self-service + user agents query."""
import uuid
from fastapi import APIRouter, Depends, HTTPException
from webapp.database import get_conn, dicts_from_rows
from webapp.auth import get_current_user
from webapp.routes.admin import admin_required

router = APIRouter()


def _agent_to_dict(a) -> dict:
    """Convert an agent row (dict or sqlite3.Row) to API response format."""
    d = dict(a) if hasattr(a, 'keys') else a
    return {
        "id": d["id"],
        "name": d["name"],
        "description": d.get("description", ""),
        "agent_name": d["agent_name"],
        "avatar": d.get("avatar", "🤖"),
        "is_active": bool(d["is_active"]),
        "is_public": bool(d["is_public"]),
        "is_digital_twin": bool(d["is_digital_twin"]),
        "owner_id": d.get("owner_id"),
        "owner_name": d.get("owner_name"),
        "run_mode": d.get("run_mode", "cloud"),
        "created_at": d.get("created_at", ""),
    }


def _load_agent_skills(conn, agent_id: str) -> list[str]:
    rows = conn.execute(
        "SELECT skill_name FROM agent_skills WHERE agent_id = ? AND enabled = 1", (agent_id,)
    ).fetchall()
    return [r["skill_name"] for r in rows]


def _load_digital_twin_skills(conn, user_id: str) -> list[str]:
    """Digital twins inherit skills from their user's user_skills."""
    rows = conn.execute(
        "SELECT skill_name FROM user_skills WHERE user_id = ? AND enabled = 1", (user_id,)
    ).fetchall()
    return [r["skill_name"] for r in rows]


# ── Admin: List all agents ──


@router.get("/api/admin/agents")
async def admin_list_agents(
    type_filter: str | None = None,
    status_filter: str | None = None,
    admin=Depends(admin_required),
):
    conn = get_conn()
    try:
        where_clauses = []
        params = []
        if type_filter == "public":
            where_clauses.append("a.is_public = 1")
        elif type_filter == "private":
            where_clauses.append("a.is_public = 0 AND a.is_digital_twin = 0")
        elif type_filter == "twin":
            where_clauses.append("a.is_digital_twin = 1")
        if status_filter == "active":
            where_clauses.append("a.is_active = 1")
        elif status_filter == "inactive":
            where_clauses.append("a.is_active = 0")
        where_sql = (" WHERE " + " AND ".join(where_clauses)) if where_clauses else ""
        rows = conn.execute(
            f"""SELECT a.*, u.display_name as owner_name
                FROM agents a
                LEFT JOIN users u ON a.owner_id = u.id
                {where_sql}
                ORDER BY a.is_digital_twin, a.is_public DESC, a.name""",
            params,
        ).fetchall()
        agents = []
        for a in rows:
            d = _agent_to_dict(a)
            if a["is_digital_twin"] and a["user_id"]:
                d["skills"] = _load_digital_twin_skills(conn, a["user_id"])
            else:
                d["skills"] = _load_agent_skills(conn, a["id"])
            agents.append(d)
    finally:
        conn.close()
    return {"agents": agents}


# ── Admin: Create public agent ──


@router.post("/api/admin/agents")
async def admin_create_agent(body: dict, admin=Depends(admin_required)):
    name = (body.get("name") or "").strip()
    description = (body.get("description") or "").strip()
    avatar = (body.get("avatar") or "🤖").strip()
    agent_name = (body.get("agent_name") or "agent-" + uuid.uuid4().hex[:8]).strip()
    skill_names = body.get("skill_names", [])
    if not name:
        raise HTTPException(400, "Agent name required")
    agent_id = "agent-" + uuid.uuid4().hex[:8]
    conn = get_conn()
    try:
        conn.execute(
            "INSERT INTO agents (id, name, description, agent_name, avatar, is_active, is_public) VALUES (?, ?, ?, ?, ?, 1, 1)",
            (agent_id, name, description, agent_name, avatar),
        )
        for sk in skill_names:
            conn.execute(
                "INSERT INTO agent_skills (id, agent_id, skill_name) VALUES (?, ?, ?)",
                (str(uuid.uuid4()), agent_id, sk),
            )
        conn.commit()
    finally:
        conn.close()
    return {"id": agent_id, "ok": True}


# ── Admin: Update agent ──


@router.put("/api/admin/agents/{agent_id}")
async def admin_update_agent(agent_id: str, body: dict, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        existing = conn.execute("SELECT * FROM agents WHERE id = ?", (agent_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Agent not found")
        for key in ("name", "description", "avatar", "is_public", "run_mode"):
            if key in body:
                conn.execute(f"UPDATE agents SET {key} = ? WHERE id = ?", (body[key], agent_id))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


# ── Admin: Delete agent ──


@router.delete("/api/admin/agents/{agent_id}")
async def admin_delete_agent(agent_id: str, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        existing = conn.execute("SELECT * FROM agents WHERE id = ?", (agent_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Agent not found")
        if existing["is_public"]:
            raise HTTPException(400, "Cannot delete a public agent")
        if existing["is_digital_twin"]:
            raise HTTPException(400, "Cannot delete a digital twin")
        conn.execute("DELETE FROM agents WHERE id = ?", (agent_id,))
        conn.execute("DELETE FROM agent_skills WHERE agent_id = ?", (agent_id,))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


# ── Admin: Set agent skills ──


@router.put("/api/admin/agents/{agent_id}/skills")
async def admin_set_agent_skills(agent_id: str, body: dict, admin=Depends(admin_required)):
    skill_names = body.get("skill_names", [])
    conn = get_conn()
    try:
        existing = conn.execute("SELECT * FROM agents WHERE id = ?", (agent_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Agent not found")
        if existing["is_digital_twin"]:
            raise HTTPException(400, "Digital twin skills are inherited from user, cannot set directly")
        conn.execute("DELETE FROM agent_skills WHERE agent_id = ?", (agent_id,))
        for sk in skill_names:
            conn.execute(
                "INSERT INTO agent_skills (id, agent_id, skill_name) VALUES (?, ?, ?)",
                (str(uuid.uuid4()), agent_id, sk),
            )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


# ── Admin/User: Toggle agent activation ──


@router.put("/api/admin/agents/{agent_id}/activate")
async def admin_toggle_agent_activation(agent_id: str, body: dict, current_user: dict = Depends(get_current_user)):
    is_active = body.get("is_active", True)
    conn = get_conn()
    try:
        existing = conn.execute("SELECT * FROM agents WHERE id = ?", (agent_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Agent not found")
        # Check permission: admin can toggle any, user can toggle own
        is_admin = current_user["role_id"] == "role-admin"
        if not is_admin:
            if existing["is_public"]:
                raise HTTPException(403, "Only admin can toggle public agents")
            if existing["owner_id"] != current_user["id"]:
                raise HTTPException(403, "You do not own this agent")
        conn.execute("UPDATE agents SET is_active = ? WHERE id = ?", (1 if is_active else 0, agent_id))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


# ── User's associated agents (digital twin + private) ──


@router.get("/api/admin/users/{user_id}/agents")
async def admin_list_user_agents(user_id: str, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        rows = conn.execute(
            """SELECT a.*, u.display_name as owner_name
               FROM agents a
               LEFT JOIN users u ON a.owner_id = u.id
               WHERE (a.is_digital_twin = 1 AND a.user_id = ?) OR (a.owner_id = ? AND a.is_digital_twin = 0)
               ORDER BY a.is_digital_twin DESC, a.name""",
            (user_id, user_id),
        ).fetchall()
        agents = []
        for a in rows:
            d = _agent_to_dict(a)
            if a["is_digital_twin"] and a["user_id"]:
                d["skills"] = _load_digital_twin_skills(conn, a["user_id"])
            else:
                d["skills"] = _load_agent_skills(conn, a["id"])
            agents.append(d)
    finally:
        conn.close()
    return {"agents": agents}


# ── Self-service: My private agents ──


@router.get("/api/my/agents")
async def list_my_agents(current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute(
            """SELECT a.*, u.display_name as owner_name
               FROM agents a
               LEFT JOIN users u ON a.owner_id = u.id
               WHERE a.owner_id = ? AND a.is_digital_twin = 0
               ORDER BY a.name""",
            (current_user["id"],),
        ).fetchall()
        agents = []
        for a in rows:
            d = _agent_to_dict(a)
            d["skills"] = _load_agent_skills(conn, a["id"])
            agents.append(d)
    finally:
        conn.close()
    return {"agents": agents}


@router.post("/api/my/agents")
async def create_my_agent(body: dict, current_user: dict = Depends(get_current_user)):
    name = (body.get("name") or "").strip()
    description = (body.get("description") or "").strip()
    avatar = (body.get("avatar") or "🤖").strip()
    skill_names = body.get("skill_names", [])
    if not name:
        raise HTTPException(400, "Agent name required")
    agent_id = "agent-" + uuid.uuid4().hex[:8]
    conn = get_conn()
    try:
        conn.execute(
            "INSERT INTO agents (id, name, description, agent_name, avatar, is_active, is_public, owner_id) VALUES (?, ?, ?, ?, ?, 1, 0, ?)",
            (agent_id, name, description, agent_id, avatar, current_user["id"]),
        )
        for sk in skill_names:
            conn.execute(
                "INSERT INTO agent_skills (id, agent_id, skill_name) VALUES (?, ?, ?)",
                (str(uuid.uuid4()), agent_id, sk),
            )
        conn.commit()
    finally:
        conn.close()
    return {"id": agent_id, "ok": True}


@router.put("/api/my/agents/{agent_id}")
async def update_my_agent(agent_id: str, body: dict, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        existing = conn.execute("SELECT * FROM agents WHERE id = ?", (agent_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Agent not found")
        if existing["owner_id"] != current_user["id"]:
            raise HTTPException(403, "You do not own this agent")
        if existing["is_digital_twin"]:
            raise HTTPException(400, "Cannot edit digital twin via this endpoint")
        for key in ("name", "description", "avatar", "run_mode"):
            if key in body:
                conn.execute(f"UPDATE agents SET {key} = ? WHERE id = ?", (body[key], agent_id))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.delete("/api/my/agents/{agent_id}")
async def delete_my_agent(agent_id: str, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        existing = conn.execute("SELECT * FROM agents WHERE id = ?", (agent_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Agent not found")
        if existing["owner_id"] != current_user["id"]:
            raise HTTPException(403, "You do not own this agent")
        if existing["is_digital_twin"]:
            raise HTTPException(400, "Cannot delete digital twin")
        conn.execute("DELETE FROM agents WHERE id = ?", (agent_id,))
        conn.execute("DELETE FROM agent_skills WHERE agent_id = ?", (agent_id,))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.put("/api/my/agents/{agent_id}/skills")
async def set_my_agent_skills(agent_id: str, body: dict, current_user: dict = Depends(get_current_user)):
    skill_names = body.get("skill_names", [])
    conn = get_conn()
    try:
        existing = conn.execute("SELECT * FROM agents WHERE id = ?", (agent_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "Agent not found")
        if existing["owner_id"] != current_user["id"]:
            raise HTTPException(403, "You do not own this agent")
        conn.execute("DELETE FROM agent_skills WHERE agent_id = ?", (agent_id,))
        for sk in skill_names:
            conn.execute(
                "INSERT INTO agent_skills (id, agent_id, skill_name) VALUES (?, ?, ?)",
                (str(uuid.uuid4()), agent_id, sk),
            )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}
