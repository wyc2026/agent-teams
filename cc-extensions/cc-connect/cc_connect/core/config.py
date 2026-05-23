"""TOML-based configuration loading.

Mirrors Go config/ package — reads config.toml and produces an AppConfig.
"""

from __future__ import annotations

import os
import tomllib
from pathlib import Path
from typing import Any

from cc_connect.core.message import AppConfig, ProjectConfig


def _resolve_path(path: str) -> str:
    """Resolve ~ and environment variables in paths."""
    path = os.path.expanduser(path)
    path = os.path.expandvars(path)
    return os.path.abspath(path)


def load_config(path: str) -> AppConfig:
    """Load and parse a cc-connect TOML config file."""
    path = _resolve_path(path)
    with open(path, "rb") as f:
        data = tomllib.load(f)

    cfg = AppConfig()
    cfg.log_level = data.get("log", {}).get("level", "info")
    cfg.data_dir = _resolve_path(data.get("data_dir", os.path.expanduser("~/.cc-connect")))

    for proj_data in data.get("projects", []):
        project = _parse_project(proj_data)
        cfg.projects.append(project)

    return cfg


def _parse_project(data: dict[str, Any]) -> ProjectConfig:
    agent_cfg = data.get("agent", {})
    agent_opts = agent_cfg.get("options", {})

    project = ProjectConfig(
        name=data.get("name", "default"),
        agent_type=agent_cfg.get("type", "claudecode"),
        agent_options=agent_opts,
        platforms=[],
        work_dir=agent_opts.get("work_dir", ""),
        mode=agent_opts.get("mode", "default"),
        language=data.get("language", data.get("lang", "auto")),
    )

    for plat_data in data.get("platforms", []):
        plat_type = plat_data.get("type", "")
        opts = plat_data.get("options", {})
        project.platforms.append({"type": plat_type, **opts})

    return project


def bootstrap_config(path: str) -> None:
    """Write a minimal example config to the given path."""
    config_dir = Path(path).parent
    config_dir.mkdir(parents=True, exist_ok=True)

    template = """# cc-connect configuration
# Python port — https://github.com/chenhg5/cc-connect

[log]
level = "info"

[[projects]]
name = "my-project"

[projects.agent]
type = "claudecode"

[projects.agent.options]
work_dir = "/path/to/your/project"
mode = "default"

# --- Choose at least one platform below ---

# Feishu / Lark (WebSocket, no public IP needed)
[[projects.platforms]]
type = "feishu"

[projects.platforms.options]
app_id = "your-feishu-app-id"
app_secret = "your-feishu-app-secret"

# Telegram (polling-based)
# [[projects.platforms]]
# type = "telegram"
# [projects.platforms.options]
# bot_token = "your-bot-token"

# Slack (Socket Mode)
# [[projects.platforms]]
# type = "slack"
# [projects.platforms.options]
# bot_token = "xoxb-..."
# app_token = "xapp-..."

# See: https://github.com/chenhg5/cc-connect/blob/main/config.example.toml
"""
    Path(path).write_text(template)
