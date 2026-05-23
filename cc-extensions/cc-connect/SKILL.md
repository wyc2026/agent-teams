# CC-Connect — 消息平台 ↔ AI 编程代理桥接工具

将飞书、钉钉、企业微信、Telegram、Slack 等即时通讯平台的用户消息，桥接到 Claude Code / Codex 等 AI 编程代理，实现通过聊天界面远程操控 AI 编程代理。

## 架构

```
用户 --消息--> 平台适配器 --消息--> 引擎 --消息--> 代理会话 (PTY)
                (注册模式)        (路由)       (Claude Code / Codex)
```

## 功能特性

- **多平台消息收发**: 飞书 / 钉钉 / 企业微信 / Telegram / Slack
- **AI 编程代理**: Claude Code / Codex PTY 子进程管理
- **流式输出**: 钉钉 AI Card 流式更新、飞书卡片消息
- **会话管理**: 多会话隔离、定时任务、速率限制
- **i18n**: 中英文双语系统提示

## 使用方式

```bash
# 安装依赖
cd cc-connect && pip install -r requirements.txt

# 从模板生成配置文件
python -m cc_connect config example > config.toml

# 编辑 config.toml 填入平台凭证和代理配置

# 启动
python -m cc_connect
```

## 配置说明

配置文件 `config.toml` 采用 TOML 格式，支持多项目管理：

```toml
[log]
level = "info"

[[projects]]
name = "my-project"

[projects.agent]
type = "claudecode"  # 或 "codex"

[projects.agent.options]
work_dir = "/path/to/project"
mode = "default"

[[projects.platforms]]
type = "feishu"
# app_id / app_secret ...

[[projects.platforms]]
type = "dingtalk"
# client_id / client_secret ...
```

支持的平台类型: `feishu` / `dingtalk` / `wecom` / `wecom_ws` / `wecom_callback` / `telegram` / `slack`

## 文件结构

```
cc-connect/
├── cc_connect/
│   ├── core/          # 引擎核心: 配置、消息、会话、i18n、速率限制
│   ├── agent/         # AI 代理适配: Claude Code / Codex (PTY)
│   └── platform/      # 平台适配: 飞书/钉钉/企业微信/Telegram/Slack
├── pyproject.toml
├── requirements.txt
├── config.example.toml
└── README.md
```
