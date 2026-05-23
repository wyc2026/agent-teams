"""CLI entry point — cc-connect command.

Usage:
    cc-connect                          Start with default config
    cc-connect --config <path>          Start with specific config
    cc-connect --version                Print version
    cc-connect config example           Print example config
    cc-connect config path              Print config path
    cc-connect list                     List registered agents and platforms
"""

from __future__ import annotations

import asyncio
import logging
import os
import signal
import sys
from typing import Any

from cc_connect import __version__
from cc_connect.core.config import bootstrap_config, load_config
from cc_connect.core.engine import Engine
from cc_connect.core.keystore import Keystore
from cc_connect.core.message import Language
from cc_connect.core.registry import registry

logger = logging.getLogger("cc_connect")

# Ensure agent and platform adapters are imported (they self-register)
import cc_connect.agent.claudecode  # noqa: F401
import cc_connect.agent.codex  # noqa: F401
import cc_connect.platform.feishu  # noqa: F401
import cc_connect.platform.dingtalk  # noqa: F401
import cc_connect.platform.wecom  # noqa: F401
import cc_connect.platform.telegram  # noqa: F401
import cc_connect.platform.slack  # noqa: F401


def resolve_config_path(explicit: str = "") -> str:
    """Determine which config file to use.

    Priority: --config flag → ./config.toml → ~/.cc-connect/config.toml
    """
    if explicit:
        return explicit
    if os.path.exists("config.toml"):
        return "config.toml"
    home = os.path.expanduser("~")
    return os.path.join(home, ".cc-connect", "config.toml")


def print_banner() -> None:
    version = __version__
    banner = f"""
  ___ ___        ___ ___  _ __  _ __   ___  ___| |_
 / __/ __|_____ / __/ _ \\| '_ \\| '_ \\ / _ \\/ __| __|
| (_| (_|_____|  (_| (_) | | | | | | |  __/ (__| |_
 \\___\\__|      \\___\\___/|_| |_|_| |_|\\___|\\___|\\__|  {version}

  Bridge messaging platforms to AI coding agents.
  Python port — supports Claude Code, Codex
  Platforms: Feishu, DingTalk, WeCom, Telegram, Slack
"""
    print(banner, file=sys.stderr)


def setup_logger(level: str = "info") -> None:
    levels = {
        "debug": logging.DEBUG,
        "info": logging.INFO,
        "warn": logging.WARNING,
        "warning": logging.WARNING,
        "error": logging.ERROR,
    }
    logging.basicConfig(
        level=levels.get(level, logging.INFO),
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )


async def run(config_path: str) -> None:
    """Main entry point — load config, create engines, and run."""
    if not os.path.exists(config_path):
        print(f"Config not found: {config_path}")
        print("Run 'cc-connect config example > config.toml' to create one.")
        sys.exit(1)

    cfg = load_config(config_path)
    setup_logger(cfg.log_level)

    print_banner()
    logger.info("loaded config from %s (%d project(s))", config_path, len(cfg.projects))

    engines: list[Engine] = []

    for proj in cfg.projects:
        agent_cls = registry.get_agent(proj.agent_type)
        agent = agent_cls()

        lang = Language.from_config(proj.language)

        engine = Engine(
            name=proj.name,
            data_dir=cfg.data_dir,
            language=lang,
        )
        engine.set_agent(agent)

        for plat_cfg in proj.platforms:
            _resolve_keystore_secrets(plat_cfg)
            plat_type = plat_cfg.pop("type")
            plat_cls = registry.get_platform(plat_type)
            platform = plat_cls(**plat_cfg)
            engine.add_platform(platform)

        engines.append(engine)

    # Start all engines
    for e in engines:
        await e.start()

    logger.info("cc-connect is running (%d engine(s))", len(engines))

    # Wait for shutdown
    shutdown_event = asyncio.Event()

    def _signal_handler() -> None:
        logger.info("shutdown signal received")
        shutdown_event.set()

    loop = asyncio.get_event_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, _signal_handler)
        except (ValueError, RuntimeError, NotImplementedError):
            # Windows or non-main-loop fallback
            pass

    await shutdown_event.wait()

    # Shut down cleanly
    logger.info("shutting down...")
    for e in engines:
        await e.stop()
    logger.info("bye")


def cmd_config_example() -> None:
    """Print example config."""
    print("""# cc-connect configuration
# Python port - https://github.com/chenhg5/cc-connect

[log]
level = "info"

[[projects]]
name = "my-project"

[projects.agent]
type = "claudecode"

[projects.agent.options]
work_dir = "/path/to/your/project"
mode = "default"

# --- Platforms ---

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
""")


def cmd_list() -> None:
    """List registered agents and platforms."""
    print("Registered agents:")
    for name in registry.agent_names:
        print(f"  - {name}")
    print()
    print("Registered platforms:")
    for name in registry.platform_names:
        print(f"  - {name}")


def print_version() -> None:
    print(f"cc-connect-py {__version__}")


_KEYSTORE = Keystore()

# Fields per platform type that support @keystore resolution
_KEYSTORE_FIELDS: dict[str, list[str]] = {
    "feishu": ["app_secret"],
    "lark": ["app_secret"],
    "dingtalk": ["client_secret"],
    "wecom": ["secret", "corp_secret"],
    "wecom-callback": ["corp_secret"],
    "telegram": ["bot_token"],
    "slack": ["bot_token", "app_token"],
}

# Platform aliases (type -> canonical field config)
_PLATFORM_ALIAS: dict[str, str] = {
    "lark": "feishu",
}


def _resolve_keystore_secrets(plat_cfg: dict[str, Any]) -> None:
    """Resolve @keystore markers in platform configs.

    When a platform field value is exactly "@keystore", read the actual
    secret from the cc-feishu-bridge shared encrypted keystore
    (~/.lark-channel/secrets.enc) using the app_id as the lookup key.

    This allows storing credentials in one place (the shared keystore)
    rather than in plaintext in config.toml.
    """
    plat_type = plat_cfg.get("type", "")
    canonical = _PLATFORM_ALIAS.get(plat_type, plat_type)
    fields = _KEYSTORE_FIELDS.get(canonical, _KEYSTORE_FIELDS.get(plat_type, []))
    app_id = plat_cfg.get("app_id", plat_cfg.get("client_id", plat_cfg.get("corp_id", "")))
    if not app_id:
        return

    for field in fields:
        if plat_cfg.get(field) == "@keystore":
            secret = _KEYSTORE.get_secret(app_id)
            if secret:
                plat_cfg[field] = secret
                logger.info(
                    "resolved %s from shared keystore for app_id=%s",
                    field, app_id[:8] + "...",
                )
            else:
                logger.warning(
                    "keystore has no secret for app_id=%s (%s), "
                    "run: lark-channel-bridge secrets set --app-id %s",
                    app_id, field, app_id,
                )


def main() -> None:
    if len(sys.argv) > 1:
        cmd = sys.argv[1]
        if cmd == "--version" or cmd == "-v":
            print_version()
            return
        elif cmd == "config" and len(sys.argv) > 2:
            if sys.argv[2] == "example":
                cmd_config_example()
                return
            elif sys.argv[2] == "path":
                print(resolve_config_path())
                return
        elif cmd == "list":
            cmd_list()
            return
        elif cmd == "--help" or cmd == "-h":
            print_usage()
            return

    # Default: run the application
    config_path = resolve_config_path()
    # Check for --config flag
    if "--config" in sys.argv:
        idx = sys.argv.index("--config")
        if idx + 1 < len(sys.argv):
            config_path = resolve_config_path(sys.argv[idx + 1])

    try:
        asyncio.run(run(config_path))
    except KeyboardInterrupt:
        pass


def print_usage() -> None:
    print(f"""cc-connect-py {__version__}

Bridge messaging platforms to AI coding agents.
Python port of github.com/chenhg5/cc-connect.

Usage:
  cc-connect [flags]
  cc-connect <command> [args]

Flags:
  --config <path>    Path to config file (default: ./config.toml or ~/.cc-connect/config.toml)
  --version          Print version and exit
  --help             Show this help message

Commands:
  config example     Print an annotated config example
  config path        Print the resolved config file path
  list               List registered agents and platforms

Examples:
  cc-connect                          Start with default config
  cc-connect --config /path/to.toml   Start with a specific config file
  cc-connect config example           Print example config
  cc-connect list                     List available adapters
""")


if __name__ == "__main__":
    main()
