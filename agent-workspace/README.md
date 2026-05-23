# DeerFlow 硬件接入方案

使用 DeerFlow AI agent 编排引擎驱动硬件设备接入 C-Life IoT 平台。

## 快速开始

```bash
cd hardware-integration-deerflow
source scripts/setup.sh
python scripts/run_agent.py
> 帮我接入温度传感器
```

## 目录结构

```
hardware-integration-deerflow/
├── config.yaml               # DeerFlow 配置（模型 + 自定义工具 + skill 路径）
├── extensions_config.json     # 技能启用/禁用配置
├── .env                      # API Keys
│
├── skills/public/
│   └── hardware-onboarding -> # 符号链接到 iot-cli/skills/hardware-onboarding/
│
├── hardware_tools/           # 自定义 DeerFlow 工具
│   ├── project_tools.py      # Phase 0: 项目初始化
│   ├── document_tools.py     # Phase 1: 文档转换 + 需求检查
│   ├── model_tools.py        # Phase 2: 物模型生成
│   └── deployment_tools.py   # Phase 2.5+: 原型验证 + 部署
│
└── scripts/
    ├── run_agent.py          # 交互式 agent 入口
    └── setup.sh              # 环境配置
```

---

# 技能设计与开发部署方案

## 一、整体架构

```
┌─────────────────────────────────────────────────────────┐
│                    DeerFlow Agent 引擎                    │
│  (deerflow/ - 不可修改的内核)                             │
│                                                         │
│  ┌─────────────┐  ┌──────────┐  ┌────────────────────┐ │
│  │ 模型工厂     │  │ 工具加载  │  │ Skill 注入系统      │ │
│  │ (LLM 实例)  │  │ (config) │  │ (SKILL.md → prompt) │ │
│  └─────────────┘  └──────────┘  └────────────────────┘ │
└──────────────────────┬──────────────────────────────────┘
                       │ 扩展点
          ┌────────────┼────────────┐
          ▼            ▼            ▼
   ┌──────────┐ ┌──────────┐ ┌──────────┐
   │ Custom   │ │ Symlink  │ │ DeerFlow │
   │ Tools    │ │ Skill    │ │ Client   │
   │ (Python) │ │ Bridge   │ │ (config) │
   └──────────┘ └──────────┘ └──────────┘
          │            │
          ▼            ▼
   ┌─────────────────────────────────────┐
   │     业务 Skill 层                    │
   │                                     │
   │  skills/public/                     │
   │  ├── hardware-onboarding/   (已有)   │
   │  ├── device-diagnostics/   (规划)   │
   │  ├── data-analytics/       (规划)   │
   │  ├── firmware-manager/     (规划)   │
   │  └── ...                            │
   └─────────────────────────────────────┘
```

### 扩展机制总结

| 扩展点 | 机制 | 不改内核 |
|--------|------|---------|
| 自定义工具 | `config.yaml` 的 `tools[]` + `use:` 反射路径 | 是 |
| 领域知识 | SKILL.md (YAML frontmatter + Markdown) → agent 提示词注入 | 是 |
| 符号链接桥接 | `skills/public/<name>/` → 指向 iot-cli 的 skill 目录 | 是 |
| 配置隔离 | `DeerFlowClient(config_path=...)` 独立 config 实例 | 是 |

---

## 二、Skill 开发规范

### 2.1 Skill 目录结构

每个业务 skill 独立一个目录，遵循统一格式：

```
skills/public/<skill-name>/
├── SKILL.md                  # 必选：技能定义（YAML frontmatter + 工作流描述）
├── scripts/                  # 可选：Python 或 Shell 脚本
│   ├── step_one.py
│   └── step_two.py
├── templates/                # 可选：输出模板（JSON/YAML/MD）
├── references/               # 可选：参考文档
└── evals/                    # 可选：评估用例
```

### 2.2 SKILL.md 格式

```yaml
---
name: my-business-skill
description: 一句话描述此技能的用途
allowed-tools:
  - bash
  - read_file
  - write_file
  - my_custom_tool  # 在 config.yaml 中注册的自定义工具
---
# 技能工作流

## 阶段 1: 数据准备
用 `bash` 执行数据采集脚本。

## 阶段 2: 分析处理
用自定义工具分析数据。
```

**关键规则：**
- `name` 和 `description` 是必填字段
- `allowed-tools` 列出该技能可使用的工具（鹿流按此白名单约束 agent）
- 多余的字段（如 `type`, `commands`）被忽略，不影响解析

### 2.3 三种 Skill 类型

| 类型 | 特点 | 示例 |
|------|------|------|
| **编排型** | 无自有脚本，调用其他技能。只有 SKILL.md | `hardware-onboarding` |
| **执行型** | 有自有脚本，通过 subprocess 或 cli 调用 | `doc-converter`, `thing-model-gen` |
| **混合型** | 既有 SKILL.md，又有 cli/ 目录注册 CLI 命令 | `device-sim`（有 CLI 命令） |

### 2.4 自定义工具开发

每个工具是对外部命令的 `subprocess.run()` 封装：

```python
# hardware_tools/my_tool.py
from langchain.tools import tool

@tool("tool_name", parse_docstring=True)
def my_tool(param1: str, param2: int = 10) -> str:
    """工具描述 — 会被 LLM 看到并用于决策。

    Args:
        param1: 参数说明。
        param2: 参数说明，带默认值。
    """
    import subprocess
    result = subprocess.run(
        ["python", "/path/to/script.py", param1, str(param2)],
        capture_output=True, text=True, timeout=60,
    )
    if result.returncode != 0:
        return f"Error: {result.stderr.strip()}"
    return result.stdout.strip()
```

然后在 `config.yaml` 中注册：

```yaml
tools:
  - name: my_tool
    display_name: My Tool
    use: hardware_tools.my_tool:my_tool
    group: hardware
    disabled: false
```

### 2.5 开发步骤

1. **确定 skill 类型**：编排型 / 执行型 / 混合型
2. **创建目录**：在 `skills/public/<name>/` 下创建 SKILL.md
3. **编写 SKILL.md**：定义工作流、allowed-tools、各阶段说明
4. **（可选）开发工具**：在 `hardware_tools/` 下添加工具函数，注册到 `config.yaml`
5. **（可选）创建符号链接**：如果 skill 在 iot-cli 中已有，用 ln -s 桥接
6. **（可选）编写脚本**：在 `scripts/` 下添加执行脚本
7. **注册到 extensions_config.json**：启用该 skill

---

## 三、部署方案

### 3.1 开发环境（当前）

```
hardware-integration-deerflow/     ← 独立项目目录
├── config.yaml                    ← 独立配置
├── extensions_config.json         ← skill 启用状态
├── skills/public/ → symlinks →    ← 桥接到 iot-cli skills
└── hardware_tools/                ← 自定义工具
```

运行方式：
```bash
source scripts/setup.sh        # 激活 venv + 设置 PYTHONPATH + 创建符号链接
python scripts/run_agent.py     # 交互式 agent
```

### 3.2 生产部署（方案）

```
┌──────────────────────────────────────────────────┐
│               生产环境拓扑                         │
│                                                   │
│  ┌──────────────┐     ┌──────────────────────┐   │
│  │ DeerFlow      │     │  技能注册中心          │   │
│  │ Server        │     │  (extensions_config)  │   │
│  │ (Docker)      │────▶│                      │   │
│  │               │     │  - hardware-onboarding│   │
│  │  config.yaml  │     │  - device-diagnostics │   │
│  │  + tools/     │     │  - data-analytics     │   │
│  └──────────────┘     └──────────────────────┘   │
│         │                                         │
│         ▼                                         │
│  ┌──────────────────────────┐                     │
│  │  技能存储卷 (Volume)      │                     │
│  │  /skills/public/         │                     │
│  │  ├── hardware-onboarding/│                     │
│  │  ├── device-diagnostics/ │                     │
│  │  └── ...                 │                     │
│  └──────────────────────────┘                     │
└──────────────────────────────────────────────────┘
```

**关键配置项（config.yaml）：**

```yaml
skills:
  path: /skills                # 技能目录（容器内挂载路径）
  container_path: /mnt/skills  # 技能容器虚拟路径
```

### 3.3 三种部署模式

| 模式 | 适用场景 | 优点 | 缺点 |
|------|---------|------|------|
| **内嵌模式**（当前） | 开发/测试 | 简单，直接调用 | 需要 Python 环境 |
| **单容器模式** | 小团队（<10人） | 部署简单，Docker 打包 | 扩缩容有限 |
| **多容器 + 技能卷** | 多个业务线 | 技能独立更新，可热加载 | 需要 K8s |

### 3.4 技能打包与分发

对于需要分发的 skill，可以打包为 `.skill` 文件（ZIP 归档）：

```
# 手动打包
cd skills/public/my-skill
zip -r my-skill.skill .

# 安装
deerflow-client install-skill my-skill.skill
# 或通过 claude-code: /plugin install my-skill.skill
```

`.skill` 包结构：
```
my-skill.skill
├── SKILL.md          # 必选
├── scripts/          # 可选
├── templates/        # 可选
└── references/       # 可选
```

---

## 四、与 DeerFlow 的协作模式

### 4.1 数据流

```
用户请求 → DeerFlow Agent
           ├─ 加载 Skill (SKILL.md → 系统提示词)
           ├─ 注册工具 (config.yaml → 工具列表)
           ├─ 初始化沙箱 (LocalSandbox)
           │
           ├─ Phase N: 调用 custom_tool()
           │   └─ subprocess.run → iot-cli 脚本 → 结果
           │
           ├─ Phase N+1: 读取产物 (read_file)
           │   └─ 检查输出 → AI 分析 → 决策下一步
           │
           └─ 完成 → 输出物清单
```

### 4.2 SKILL.md 的作用

SKILL.md 注入到 agent 的**系统提示词**中，告诉 agent：

1. **有什么能力** — 该 skill 是做什么的
2. **按什么流程** — 分阶段的工作流步骤
3. **用什么工具** — allowed-tools 白名单
4. **注意什么** — 边界条件、用户交互点

Agent 根据 SKILL.md 的内容自主决定调用哪些工具、按什么顺序执行。

### 4.3 多 Skill 协作

当 agent 加载了多个 skill，每个 skill 的 SKILL.md 都被注入到系统提示词中。
Agent 会根据用户意图和 SKILL.md 的描述，选择合适的 skill 执行。

Skill 之间不应有依赖关系（独立原则），所有编排由 agent 的 LLM 推理完成。

---

## 五、开发路线图

### Phase 1: 硬件接入流水线（当前）

```
skills/public/hardware-onboarding/  ← 已有（来自 iot-cli）
hardware_tools/                      ← 已创建
config.yaml + extensions_config.json ← 已创建
scripts/run_agent.py                 ← 已创建
```

### Phase 2: 更多业务 Skill（规划）

按优先级排列：

| Skill | 说明 | 复杂度 |
|-------|------|--------|
| `device-diagnostics` | 设备故障诊断，读取日志 + 分析 | 低 |
| `data-analytics` | 设备数据分析，趋势报告 | 中 |
| `firmware-manager` | OTA 固件管理流程 | 中 |
| `scene-trigger` | 场景联动配置助手 | 高 |

每个新 skill 的开发步骤：
1. 在 `skills/public/<name>/` 创建 SKILL.md
2. 如果需要新工具，在 `hardware_tools/` 添加并注册到 `config.yaml`
3. 在 `extensions_config.json` 启用
4. 测试：`python scripts/run_agent.py` 验证 agent 行为

### Phase 3: 部署运维（未来）

- Docker 容器化
- 技能热更新（无需重启 agent）
- 调用链追踪（LangSmith/Langfuse）
- Token 用量统计

---

## 六、验证方式

1. **环境检查**：`source scripts/setup.sh && which python && python -c "import deerflow; print('ok')"`
2. **技能加载**：`python -c "from deerflow.client import DeerFlowClient; c = DeerFlowClient(config_path='config.yaml'); print(c.list_skills())"`
3. **交互运行**：`python scripts/run_agent.py` → 输入"帮我接入温度传感器"
4. **工具测试**：`python -c "from hardware_tools.project_tools import init_project_tool; print(init_project_tool.invoke({'device_name': 'test-device'}))"`
