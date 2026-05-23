"""ContextPromptFormatter — renders UserContext into an XML block prepended to the user message.

The formatted block is injected before the user's actual message text so the
main agent sees who the user is, what skills/tools they have, their active
projects, and assigned tasks — enabling personalized self-introductions and
context-aware assistance.
"""

from __future__ import annotations

from webapp.user_context.builder import UserContext


class ContextPromptFormatter:
    """Static methods for rendering UserContext into prompt-friendly XML."""

    @staticmethod
    def format_user_section(ctx: UserContext, max_projects: int = 10, max_tasks: int = 10) -> str:
        lines = []
        lines.append("<user_context>")

        # ── User profile ──
        lines.append("  <user_profile>")
        lines.append(f"    <display_name>{_escape_xml(ctx.display_name)}</display_name>")
        lines.append(f"    <role>{_escape_xml(ctx.role_name)}</role>")
        if ctx.department:
            lines.append(f"    <department>{_escape_xml(ctx.department)}</department>")
        if ctx.job_title:
            lines.append(f"    <job_title>{_escape_xml(ctx.job_title)}</job_title>")
        if ctx.bio:
            lines.append(f"    <bio>{_escape_xml(ctx.bio)}</bio>")
        lines.append("  </user_profile>")

        # ── Skills ──
        if ctx.available_skills:
            lines.append("  <available_user_skills>")
            for skill in sorted(ctx.available_skills):
                lines.append(f"    <skill>{_escape_xml(skill)}</skill>")
            lines.append("  </available_user_skills>")

        # ── Tools ──
        if ctx.available_tools:
            lines.append("  <available_user_tools>")
            for tool in sorted(ctx.available_tools):
                lines.append(f"    <tool>{_escape_xml(tool)}</tool>")
            lines.append("  </available_user_tools>")

        # ── MCP servers ──
        if ctx.mcp_servers:
            lines.append("  <granted_mcp_servers>")
            for srv in ctx.mcp_servers:
                name = srv.get("display_name") or srv.get("name", "")
                lines.append(f"    <server>{_escape_xml(name)}</server>")
            lines.append("  </granted_mcp_servers>")

        # ── Projects ──
        if ctx.projects:
            lines.append("  <active_projects>")
            for proj in ctx.projects[:max_projects]:
                pid = proj.get("id", "")
                status = proj.get("status", "active")
                title = proj.get("title", "")
                lines.append(
                    f'    <project id="{_escape_xml(pid)}"'
                    f' status="{_escape_xml(status)}">'
                    f"{_escape_xml(title)}</project>"
                )
            lines.append("  </active_projects>")

        # ── Tasks ──
        if ctx.tasks:
            lines.append("  <assigned_tasks>")
            for task in ctx.tasks[:max_tasks]:
                tid = task.get("id", "")
                status = task.get("status", "pending")
                priority = task.get("priority", "medium")
                title = task.get("title", "")
                lines.append(
                    f'    <task id="{_escape_xml(tid)}"'
                    f' status="{_escape_xml(status)}"'
                    f' priority="{_escape_xml(priority)}">'
                    f"{_escape_xml(title)}</task>"
                )
            lines.append("  </assigned_tasks>")

        # ── Recent conversations ──
        if ctx.recent_thread_ids:
            lines.append("  <recent_conversations>")
            for tid in ctx.recent_thread_ids[:5]:
                lines.append(f"    <thread>{_escape_xml(tid)}</thread>")
            lines.append("  </recent_conversations>")

        lines.append("</user_context>")
        return "\n".join(lines)

    @staticmethod
    def inject_user_context(message: str, ctx: UserContext) -> str:
        """Prepend the user-context XML block before the actual message text."""
        section = ContextPromptFormatter.format_user_section(ctx)
        return f"{section}\n\n{message}"


def _escape_xml(text: str) -> str:
    """Minimal XML-escaping for safe embedding in prompt tags."""
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )
