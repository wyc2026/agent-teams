#!/usr/bin/env bash
# Setup script for hardware-integration-deerflow
# Source this file before running run_agent.py:
#   source scripts/setup.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
AGENT_TEAMS_DIR="$HOME/Desktop/skills/agent-teams"
IOT_CLI_SKILLS="$HOME/Desktop/skills/iot-cli/skills"

# 1. Activate deerflow virtual environment
DEERFLOW_VENV="$AGENT_TEAMS_DIR/deerflow/.venv"
if [ -f "$DEERFLOW_VENV/bin/activate" ]; then
    source "$DEERFLOW_VENV/bin/activate"
    echo "[ok] deerflow venv activated"
else
    echo "[warn] deerflow venv not found at $DEERFLOW_VENV"
    echo "       Run: cd $AGENT_TEAMS_DIR/deerflow && python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements-test.txt"
fi

# 2. Set PYTHONPATH so deerflow + hardware_tools are importable
export PYTHONPATH="$PROJECT_DIR:$AGENT_TEAMS_DIR${PYTHONPATH:+:$PYTHONPATH}"
echo "[ok] PYTHONPATH=$PYTHONPATH"

# 3. Set DEER_FLOW_HOME so sandbox workspace lives under the project
export DEER_FLOW_HOME="$PROJECT_DIR/.deer-flow"
echo "[ok] DEER_FLOW_HOME=$DEER_FLOW_HOME"

# 4. Create persistent workspace directories
mkdir -p "$PROJECT_DIR/workspace"
echo "[ok] workspace directory ready at $PROJECT_DIR/workspace"
echo "    (maps to /workspace inside the sandbox — use this for files you want to keep)"

# 5. Create symlink bridge from iot-cli skills -> DeerFlow skills/public/
SKILL_PUBLIC="$PROJECT_DIR/skills/public"
mkdir -p "$SKILL_PUBLIC"
if [ -L "$SKILL_PUBLIC/hardware-onboarding" ]; then
    echo "[ok] symlink already exists: $SKILL_PUBLIC/hardware-onboarding"
elif [ -d "$SKILL_PUBLIC/hardware-onboarding" ]; then
    echo "[ok] directory already exists: $SKILL_PUBLIC/hardware-onboarding"
else
    ln -s "$IOT_CLI_SKILLS/hardware-onboarding" "$SKILL_PUBLIC/hardware-onboarding"
    echo "[ok] symlink created: $SKILL_PUBLIC/hardware-onboarding -> $IOT_CLI_SKILLS/hardware-onboarding"
fi

echo ""
echo "=== 环境就绪 ==="
echo "运行: python scripts/run_agent.py"
