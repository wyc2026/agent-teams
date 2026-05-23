"""Work records and profile API routes."""
import uuid
from fastapi import APIRouter, Depends
from webapp.database import get_conn, dicts_from_rows
from webapp.auth import get_current_user

router = APIRouter()


@router.get("/api/work-records")
async def list_work_records(current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT * FROM work_records WHERE user_id = ? ORDER BY created_at DESC LIMIT 100",
            (current_user["id"],),
        ).fetchall()
    finally:
        conn.close()
    return {"records": dicts_from_rows(rows)}


@router.post("/api/work-records")
async def create_work_record(body: dict, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        wid = str(uuid.uuid4())
        conn.execute(
            "INSERT INTO work_records (id, user_id, thread_id, summary, record_type) VALUES (?, ?, ?, ?, ?)",
            (wid, current_user["id"], body.get("thread_id"), body.get("summary", ""), body.get("record_type", "manual")),
        )
        conn.commit()
    finally:
        conn.close()
    return {"id": wid, "ok": True}


@router.delete("/api/work-records/{record_id}")
async def delete_work_record(record_id: str, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM work_records WHERE id = ? AND user_id = ?", (record_id, current_user["id"]))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.put("/api/me/profile")
async def update_profile(body: dict, current_user: dict = Depends(get_current_user)):
    conn = get_conn()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO employee_profiles (user_id, job_title, department, phone, bio) VALUES (?, ?, ?, ?, ?)",
            (current_user["id"], body.get("job_title", ""), body.get("department", ""),
             body.get("phone", ""), body.get("bio", "")),
        )
        if "display_name" in body:
            conn.execute("UPDATE users SET display_name = ? WHERE id = ?", (body["display_name"], current_user["id"]))
        if "email" in body:
            conn.execute("UPDATE users SET email = ? WHERE id = ?", (body["email"], current_user["id"]))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}
