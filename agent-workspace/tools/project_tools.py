"""AI tools for project and task management — registered in config.yaml."""
import os
import json
import uuid
import logging

from langchain.tools import tool

from tools.constants import _skill_script
from webapp.database import get_conn, dicts_from_rows

log = logging.getLogger("project_tools")


@tool("init_project", parse_docstring=True)
def init_project_tool(device_name: str, workspace_path: str | None = None) -> str:
    """Initialize a project workspace directory structure for device onboarding.
    Creates the docs/, output/, and deploy/ subdirectories under the given workspace path.

    Args:
        device_name: Name of the device (e.g. "temperature_sensor").
        workspace_path: Optional base path. Defaults to /workspace/<device_name>.
    """
    base = workspace_path or f"/workspace/{device_name}"
    dirs = [os.path.join(base, d) for d in ("docs", "output", "deploy")]
    created = []
    for d in dirs:
        os.makedirs(d, exist_ok=True)
        created.append(d)
    return f"Project workspace initialized at {base}\n  " + "\n  ".join(created)


@tool("create_project", parse_docstring=True)
def create_project_tool(title: str, description: str = "", thread_id: str = "") -> str:
    """Create a new project. Call this when the user's request involves a multi-step effort
    that would benefit from task breakdown, tracking, or team collaboration.

    Args:
        title: Project title.
        description: Optional project description.
        thread_id: Source conversation thread ID.
    """
    conn = get_conn()
    try:
        pid = str(uuid.uuid4())
        creator_id = "admin"
        conn.execute(
            "INSERT INTO projects (id, title, description, creator_id, created_by_ai, thread_id) VALUES (?, ?, ?, ?, 1, ?)",
            (pid, title, description, creator_id, thread_id or None),
        )
        conn.execute(
            "INSERT INTO project_members (id, project_id, user_id, role) VALUES (?, ?, ?, 'owner')",
            (str(uuid.uuid4()), pid, creator_id),
        )
        conn.commit()
    finally:
        conn.close()
    log.info("AI created project: %s — %s", pid, title)
    return json.dumps({"project_id": pid, "title": title, "ok": True})


@tool("create_task", parse_docstring=True)
def create_task_tool(title: str, project_id: str = "", assignee: str = "", priority: str = "medium", description: str = "", thread_id: str = "") -> str:
    """Create a task, optionally under a project. If assignee is a username, it's resolved to
    a user_id.

    Args:
        title: Task title.
        project_id: Optional project ID.
        assignee: Assignee username or display name.
        priority: Priority: low/medium/high/urgent.
        description: Task description.
        thread_id: Source conversation thread ID.
    """
    conn = get_conn()
    try:
        tid = str(uuid.uuid4())
        assignee_id = None
        if assignee:
            row = conn.execute("SELECT id FROM users WHERE username = ? OR display_name = ?", (assignee, assignee)).fetchone()
            if row:
                assignee_id = row["id"]
        conn.execute(
            "INSERT INTO tasks (id, project_id, title, description, priority, assignee_id, creator_id, created_by_ai, thread_id) VALUES (?, ?, ?, ?, ?, ?, 'admin', 1, ?)",
            (tid, project_id or None, title, description, priority, assignee_id, thread_id or None),
        )
        conn.commit()
    finally:
        conn.close()
    log.info("AI created task: %s — %s (assignee=%s)", tid, title, assignee)
    return json.dumps({"task_id": tid, "title": title, "assignee_id": assignee_id, "ok": True})


@tool("update_task_status", parse_docstring=True)
def update_task_status_tool(task_id: str, status: str) -> str:
    """Update a task's status: pending -> accepted -> in_progress -> completed.

    Args:
        task_id: Task ID.
        status: New status: pending/accepted/in_progress/completed/cancelled.
    """
    valid = ("pending", "accepted", "in_progress", "completed", "cancelled")
    if status not in valid:
        return json.dumps({"error": f"Invalid status. Valid: {', '.join(valid)}", "ok": False})
    conn = get_conn()
    try:
        conn.execute("UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ?", (status, task_id))
        conn.commit()
    finally:
        conn.close()
    return json.dumps({"ok": True})


@tool("get_project_report", parse_docstring=True)
def get_project_report_tool(project_id: str) -> str:
    """Generate a summary report for a project including task completion status.

    Args:
        project_id: Project ID.
    """
    conn = get_conn()
    try:
        project = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not project:
            return json.dumps({"error": "Project not found", "ok": False})
        tasks = dicts_from_rows(conn.execute(
            "SELECT t.*, u.display_name as assignee_name FROM tasks t LEFT JOIN users u ON t.assignee_id = u.id WHERE t.project_id = ? ORDER BY t.created_at",
            (project_id,),
        ).fetchall())
        members = dicts_from_rows(conn.execute(
            "SELECT u.display_name, pm.role FROM project_members pm JOIN users u ON pm.user_id = u.id WHERE pm.project_id = ?",
            (project_id,),
        ).fetchall())
    finally:
        conn.close()

    total = len(tasks)
    completed = sum(1 for t in tasks if t["status"] == "completed")
    in_progress = sum(1 for t in tasks if t["status"] in ("accepted", "in_progress"))
    pending = sum(1 for t in tasks if t["status"] == "pending")
    progress = f"{completed}/{total} 完成" if total else "暂无任务"

    report = (
        f"## 项目报告: {project['title']}\n\n"
        f"**状态:** {project['status']}\n"
        f"**进度:** {progress}\n"
        f"**完成:** {completed}, **进行中:** {in_progress}, **待办:** {pending}\n\n"
        f"**成员:** {', '.join(m['display_name'] for m in members)}\n\n"
        f"### 任务列表\n"
    )
    for t in tasks:
        assignee = t.get("assignee_name") or "未指派"
        report += f"- [{t['status']}] {t['title']} — {assignee}\n"
    return json.dumps({"report": report, "ok": True})


TOOL_DEFINITIONS = {
    "create_project": {
        "display_name": "Create Project",
        "group": "project",
        "function": create_project_tool,
        "parameters": {
            "title": {"type": "string", "description": "项目标题"},
            "description": {"type": "string", "description": "项目描述"},
            "thread_id": {"type": "string", "description": "来源对话线程ID"},
        },
        "required": ["title"],
    },
    "create_task": {
        "display_name": "Create Task",
        "group": "project",
        "function": create_task_tool,
        "parameters": {
            "title": {"type": "string", "description": "任务标题"},
            "project_id": {"type": "string", "description": "所属项目ID（可选，独立任务可不填）"},
            "assignee": {"type": "string", "description": "负责人用户名或显示名"},
            "priority": {"type": "string", "description": "优先级: low/medium/high/urgent"},
            "description": {"type": "string", "description": "任务描述"},
            "thread_id": {"type": "string", "description": "来源对话线程ID"},
        },
        "required": ["title"],
    },
    "update_task_status": {
        "display_name": "Update Task Status",
        "group": "project",
        "function": update_task_status_tool,
        "parameters": {
            "task_id": {"type": "string", "description": "任务ID"},
            "status": {"type": "string", "description": "新状态: pending/accepted/in_progress/completed/cancelled"},
        },
        "required": ["task_id", "status"],
    },
    "get_project_report": {
        "display_name": "Get Project Report",
        "group": "project",
        "function": get_project_report_tool,
        "parameters": {
            "project_id": {"type": "string", "description": "项目ID"},
        },
        "required": ["project_id"],
    },
}
