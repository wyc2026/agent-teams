"""Auth API routes — login, change-password, current user."""
from fastapi import APIRouter, Request, Depends, HTTPException
from webapp.database import get_conn
from webapp.auth import hash_password, verify_password, create_access_token, get_current_user
from webapp.state import log

router = APIRouter()


@router.post("/api/auth/login")
async def login(request: Request):
    body = await request.json()
    username = body.get("username", "")
    password = body.get("password", "")
    conn = get_conn()
    try:
        row = conn.execute(
            """SELECT u.*, r.name as role_name FROM users u JOIN roles r ON u.role_id = r.id WHERE u.username = ?""",
            (username,),
        ).fetchone()
    finally:
        conn.close()
    if row is None or not verify_password(password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="用户名或密码错误")
    user = dict(row)
    token = create_access_token({"user_id": user["id"], "role_id": user["role_id"]})
    return {
        "token": token,
        "user": {
            "id": user["id"],
            "username": user["username"],
            "display_name": user["display_name"],
            "role_id": user["role_id"],
            "role_name": user["role_name"],
        },
    }


@router.post("/api/auth/change-password")
async def change_password(request: Request, current_user: dict = Depends(get_current_user)):
    body = await request.json()
    old_pw = body.get("old_password", "")
    new_pw = body.get("new_password", "")
    if len(new_pw) < 4:
        raise HTTPException(status_code=400, detail="密码至少4位")
    conn = get_conn()
    try:
        row = conn.execute("SELECT password_hash FROM users WHERE id = ?", (current_user["id"],)).fetchone()
        if not row or not verify_password(old_pw, row["password_hash"]):
            raise HTTPException(status_code=400, detail="原密码错误")
        conn.execute("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?",
                     (hash_password(new_pw), current_user["id"]))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.get("/api/me")
async def get_me(current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        profile = conn.execute(
            "SELECT * FROM employee_profiles WHERE user_id = ?", (current_user["id"],)
        ).fetchone()
    finally:
        conn.close()
    return {
        "user": current_user,
        "profile": dict(profile) if profile else {},
    }
