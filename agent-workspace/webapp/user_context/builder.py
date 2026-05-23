"""UserContext dataclass and builder — queries all per-user data from the database."""

from __future__ import annotations

from dataclasses import dataclass, field

from webapp.database import get_conn, dict_from_row, dicts_from_rows


@dataclass
class UserContext:
    """Aggregated per-user context built from the database at chat time.

    The main agent receives this context injected into its message so it
    knows exactly who the user is, what they have access to, and what
    their current work looks like.
    """

    user_id: str
    display_name: str
    role_name: str
    department: str = ""
    job_title: str = ""
    bio: str = ""

    # Skills & tools — merged from role assignments + user overrides
    available_skills: set[str] = field(default_factory=set)
    available_tools: set[str] = field(default_factory=set)

    # MCP servers granted to this user
    mcp_servers: list[dict] = field(default_factory=list)

    # Projects & tasks
    projects: list[dict] = field(default_factory=list)
    tasks: list[dict] = field(default_factory=list)

    # Recent conversation thread IDs associated with this user
    recent_thread_ids: list[str] = field(default_factory=list)


class UserContextBuilder:
    """Builds a UserContext from database queries for a given user_id.

    Safe to call per-request — each build() opens its own connection.
    """

    def build(self, user_id: str) -> UserContext:
        conn = get_conn()
        try:
            # 1. User + role + profile
            user_row = conn.execute(
                """SELECT u.id, u.display_name, u.role_id,
                          r.name as role_name,
                          ep.job_title, ep.department, ep.bio
                   FROM users u
                   JOIN roles r ON u.role_id = r.id
                   LEFT JOIN employee_profiles ep ON ep.user_id = u.id
                   WHERE u.id = ?""",
                (user_id,),
            ).fetchone()
            if not user_row:
                raise ValueError(f"User not found: {user_id}")
            user = dict_from_row(user_row)

            # 2. Role-based skills
            role_skills = {
                row["skill_name"]
                for row in conn.execute(
                    "SELECT skill_name FROM role_skills WHERE role_id = ? AND enabled = 1",
                    (user["role_id"],),
                ).fetchall()
            }

            # 3. User-level skill overrides (replace same-named role skills)
            user_skills = {
                row["skill_name"]
                for row in conn.execute(
                    "SELECT skill_name FROM user_skills WHERE user_id = ? AND enabled = 1",
                    (user_id,),
                ).fetchall()
            }
            merged_skills: set[str] = (role_skills - user_skills) | user_skills

            # 4. Role-based tools
            role_tools = {
                row["tool_name"]
                for row in conn.execute(
                    "SELECT tool_name FROM role_tools WHERE role_id = ? AND enabled = 1",
                    (user["role_id"],),
                ).fetchall()
            }

            # 5. User-level tool overrides
            user_tools = {
                row["tool_name"]
                for row in conn.execute(
                    "SELECT tool_name FROM user_tools WHERE user_id = ? AND enabled = 1",
                    (user_id,),
                ).fetchall()
            }
            merged_tools: set[str] = (role_tools - user_tools) | user_tools

            # 6. MCP servers granted
            mcp_servers = dicts_from_rows(
                conn.execute(
                    """SELECT ms.name, ms.display_name, ms.description
                       FROM user_mcp_grants umg
                       JOIN mcp_servers ms ON ms.name = umg.server_name
                       WHERE umg.user_id = ? AND ms.enabled = 1""",
                    (user_id,),
                ).fetchall()
            )

            # 7. Projects (as creator or member)
            projects = dicts_from_rows(
                conn.execute(
                    """SELECT DISTINCT p.id, p.title, p.status,
                              p.created_at, p.updated_at
                       FROM projects p
                       LEFT JOIN project_members pm ON pm.project_id = p.id
                       WHERE p.creator_id = ? OR pm.user_id = ?
                       ORDER BY p.updated_at DESC
                       LIMIT 20""",
                    (user_id, user_id),
                ).fetchall()
            )

            # 8. Tasks (pending / in_progress)
            tasks = dicts_from_rows(
                conn.execute(
                    """SELECT t.id, t.title, t.status, t.priority,
                              p.title as project_title
                       FROM tasks t
                       LEFT JOIN projects p ON p.id = t.project_id
                       WHERE t.assignee_id = ?
                         AND t.status IN ('pending', 'in_progress')
                       ORDER BY t.priority DESC, t.created_at DESC
                       LIMIT 20""",
                    (user_id,),
                ).fetchall()
            )

            # 9. Recent threads (via work_records)
            recent_threads = [
                row["thread_id"]
                for row in conn.execute(
                    """SELECT DISTINCT thread_id
                       FROM work_records
                       WHERE user_id = ? AND thread_id IS NOT NULL
                       ORDER BY created_at DESC
                       LIMIT 10""",
                    (user_id,),
                ).fetchall()
                if row["thread_id"]
            ]

            return UserContext(
                user_id=user["id"],
                display_name=user["display_name"],
                role_name=user["role_name"],
                department=user.get("department") or "",
                job_title=user.get("job_title") or "",
                bio=user.get("bio") or "",
                available_skills=merged_skills,
                available_tools=merged_tools,
                mcp_servers=mcp_servers,
                projects=projects,
                tasks=tasks,
                recent_thread_ids=recent_threads,
            )
        finally:
            conn.close()
