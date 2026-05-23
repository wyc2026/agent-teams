"""cc-connect: Bridge messaging platforms to AI coding agents.

Python port of the Go project github.com/chenhg5/cc-connect.

Architecture:

    CLI (cc-connect) → Engine → Agent (Claude Code, Codex, ...)
                           ↕
                    Platform (Feishu, Telegram, Slack, ...)

The Engine routes messages between platforms and AI coding agents.
Agents and platforms register themselves via a plugin registry.
"""

__version__ = "0.1.0"
