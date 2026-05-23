# CC-Connect (Python Port)

Python 实现，将 [CC-Connect](https://github.com/chenhg5/cc-connect)（Go 项目）的核心架构移植到 Python 语言，用于连接 AI 编程代理与即时消息平台。

## Architecture

```
CLI (cc-connect) → Engine → Agent (Claude Code, Codex, ...)
                       ↕
                Platform (Feishu, Telegram, Slack, ...)
```

- **Engine**: 消息路由中枢，将平台消息转发给 AI 代理，并将响应流式送回
- **Agent**: AI 编程代理适配器（Claude Code、Codex），通过 PTY 管理子进程
- **Platform**: 消息平台适配器（飞书、Telegram、Slack），接收和发送消息

## Quick Start

```bash
# Install
pip install -r requirements.txt
pip install -e .

# Create config
cc-connect config example > config.toml
# Edit config.toml with your credentials

# Run
cc-connect
```

## Commands

| Command | Description |
|---------|-------------|
| `cc-connect` | Start the bridge |
| `cc-connect --config <path>` | Start with specific config |
| `cc-connect --version` | Print version |
| `cc-connect config example` | Print example config |
| `cc-connect config path` | Print config file path |
| `cc-connect list` | List registered adapters |

## Supported Agents

| Agent | Status | Notes |
|-------|--------|-------|
| Claude Code (`claudecode`) | ✅ PTY-based | `claude` or `claude code` CLI |
| Codex CLI (`codex`) | ✅ PTY-based | OpenAI Codex CLI |

## Supported Platforms

| Platform | Status | Method |
|----------|--------|--------|
| Feishu/Lark (`feishu`) | ✅ Stub | WebSocket event subscription |
| Telegram (`telegram`) | ✅ Stub | Long polling |
| Slack (`slack`) | ✅ Stub | Socket Mode |

> **Note**: Platform adapters are stubs — they implement the interface and log
> messages but don't yet connect to real APIs. See the source TODOs for
> integration points.

## Project Structure

```
cc_connect/
├── __init__.py         # Package metadata
├── __main__.py         # CLI entry point
├── core/
│   ├── interfaces.py   # Abstract base classes (Agent, Platform, Engine, etc.)
│   ├── message.py      # Data models
│   ├── registry.py     # Plugin registry
│   ├── engine.py       # Message routing engine
│   ├── config.py       # TOML configuration
│   ├── session.py      # Session persistence
│   ├── i18n.py         # Internationalization
│   ├── ratelimit.py    # Rate limiting
│   └── cron.py         # Cron scheduler
├── agent/
│   ├── base.py         # PTY process management (os.fork + os.openpty)
│   ├── claudecode.py   # Claude Code adapter
│   └── codex.py        # Codex CLI adapter
└── platform/
    ├── base.py         # Shared utilities
    ├── feishu.py       # Feishu/Lark adapter
    ├── telegram.py     # Telegram adapter
    └── slack.py        # Slack adapter (Socket Mode)
```

## Compared to the Go Version

| Aspect | Go (Original) | Python (Port) |
|--------|---------------|---------------|
| **Concurrency** | goroutines + channels | asyncio tasks + queues |
| **PTY management** | `creack/pty` library | `os.openpty()` + `os.fork()` |
| **Deployment** | Single static binary | Requires Python + pip |
| **Platform adapters** | 14 platforms (full) | 3 platforms (architecture stubs) |
| **Agent adapters** | 12 agent types (full) | 2 agent types (full PTY impl) |
| **Performance** | ~30-50MB RSS | ~80-150MB RSS (estimated) |
| **Type safety** | Compile-time | Runtime (type hints for static analysis) |

## License

[MIT](LICENSE)
