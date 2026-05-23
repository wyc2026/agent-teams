"""Internationalization — simple string table.

Mirrors Go core/i18n.go — provides translated system messages.
"""

from __future__ import annotations

from typing import Any

from cc_connect.core.message import Language

_TRANSLATIONS: dict[Language, dict[str, str]] = {
    Language.ENGLISH: {
        "welcome": "🤖 Agent session started. How can I help you?",
        "session_created": "Session {id} created (project: {project}, agent: {agent})",
        "session_resumed": "Resumed session {id}",
        "no_sessions": "No sessions found.",
        "sessions_list": "Sessions ({count}):",
        "agent_stopped": "Agent session stopped.",
        "error_occurred": "An error occurred: {error}",
        "command_not_found": "Unknown command: {cmd}. Type /help for available commands.",
        "help_text": (
            "Available commands:\n"
            "/help — Show this message\n"
            "/new — Start a new session\n"
            "/list — List sessions\n"
            "/switch <id> — Switch to a session\n"
            "/stop — Stop current session\n"
            "/version — Show version info"
        ),
        "version_info": "cc-connect-py {version}",
        "processing": "⏳ Processing...",
    },
    Language.CHINESE: {
        "welcome": "🤖 代理会话已启动。有什么可以帮助你的？",
        "session_created": "已创建会话 {id}（项目：{project}，代理：{agent}）",
        "session_resumed": "已恢复会话 {id}",
        "no_sessions": "没有找到会话。",
        "sessions_list": "会话列表（{count}）：",
        "agent_stopped": "代理会话已停止。",
        "error_occurred": "发生错误：{error}",
        "command_not_found": "未知命令：{cmd}。输入 /help 查看可用命令。",
        "help_text": (
            "可用命令：\n"
            "/help — 显示此消息\n"
            "/new — 开始新会话\n"
            "/list — 列出会话\n"
            "/switch <id> — 切换会话\n"
            "/stop — 停止当前会话\n"
            "/version — 显示版本信息"
        ),
        "version_info": "cc-connect-py {version}",
        "processing": "⏳ 处理中...",
    },
}

_MISSING = object()


class I18n:
    """Provides translated strings."""

    def __init__(self, language: Language = Language.AUTO) -> None:
        self.language = language

    def get(self, key: str, **kwargs: Any) -> str:
        # Try specific language first
        if self.language != Language.AUTO and self.language in _TRANSLATIONS:
            template = _TRANSLATIONS[self.language].get(key, _MISSING)
            if template is not _MISSING:
                return template.format(**kwargs)
        # Fall back to English
        template = _TRANSLATIONS[Language.ENGLISH].get(key, key)
        return template.format(**kwargs)
