"""MCP server management API routes — admin CRUD + user grants + user credentials."""
import uuid
import json
from fastapi import APIRouter, Depends
from webapp.database import get_conn, dicts_from_rows
from webapp.auth import get_current_user
from webapp.routes.admin import admin_required

router = APIRouter()


@router.get("/api/mcp/servers")
async def list_mcp_servers(current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute("SELECT * FROM mcp_servers ORDER BY name").fetchall()
    finally:
        conn.close()
    return {"servers": dicts_from_rows(rows)}


@router.post("/api/mcp/servers")
async def create_mcp_server(body: dict, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO mcp_servers (name, display_name, description, type, command, args, url) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (body.get("name"), body.get("display_name"), body.get("description"),
             body.get("type", "stdio"), body.get("command"), json.dumps(body.get("args", [])), body.get("url", "")),
        )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.put("/api/mcp/servers/{name}")
async def update_mcp_server(name: str, body: dict, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        for key in ("display_name", "description", "type", "command", "url", "enabled"):
            if key in body:
                conn.execute(f"UPDATE mcp_servers SET {key} = ? WHERE name = ?", (body[key], name))
        if "args" in body:
            conn.execute("UPDATE mcp_servers SET args = ? WHERE name = ?", (json.dumps(body["args"]), name))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.delete("/api/mcp/servers/{name}")
async def delete_mcp_server(name: str, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM mcp_servers WHERE name = ?", (name,))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.get("/api/admin/users/{user_id}/mcp/grants")
async def get_user_mcp_grants(user_id: str, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        rows = conn.execute("SELECT server_name FROM user_mcp_grants WHERE user_id = ?", (user_id,)).fetchall()
    finally:
        conn.close()
    return {"grants": [r["server_name"] for r in rows]}


@router.put("/api/admin/users/{user_id}/mcp/grants")
async def set_user_mcp_grants(user_id: str, body: dict, admin=Depends(admin_required)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM user_mcp_grants WHERE user_id = ?", (user_id,))
        for server_name in body.get("servers", []):
            conn.execute(
                "INSERT INTO user_mcp_grants (id, user_id, server_name, granted_by) VALUES (?, ?, ?, ?)",
                (str(uuid.uuid4()), user_id, server_name, admin["id"]),
            )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.get("/api/user/mcp/credentials")
async def list_my_mcp_credentials(current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute(
            """SELECT ms.name, ms.display_name, ms.description, ms.type,
                      COALESCE(umc.api_key, '') as api_key, COALESCE(umc.extra_env, '{}') as extra_env,
                      CASE WHEN umc.id IS NOT NULL THEN 1 ELSE 0 END as configured
               FROM user_mcp_grants umg
               JOIN mcp_servers ms ON umg.server_name = ms.name
               LEFT JOIN user_mcp_credentials umc ON umc.server_name = ms.name AND umc.user_id = ?
               WHERE umg.user_id = ? AND ms.enabled = 1
               ORDER BY ms.name""",
            (current_user["id"], current_user["id"]),
        ).fetchall()
    finally:
        conn.close()
    return {"credentials": dicts_from_rows(rows)}


@router.get("/api/mcp/servers/granted")
async def list_granted_servers(current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT ms.* FROM user_mcp_grants umg JOIN mcp_servers ms ON umg.server_name = ms.name WHERE umg.user_id = ? AND ms.enabled = 1",
            (current_user["id"],),
        ).fetchall()
    finally:
        conn.close()
    return {"servers": dicts_from_rows(rows)}


@router.put("/api/user/mcp/credentials/{server_name}")
async def save_mcp_credential(server_name: str, body: dict, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO user_mcp_credentials (id, user_id, server_name, api_key, extra_env, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))",
            (str(uuid.uuid4()), current_user["id"], server_name,
             body.get("api_key", ""), json.dumps(body.get("extra_env", {}))),
        )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}
