#!/bin/bash
# cc-start — 启动所有 cc-* 扩展后台服务
# 用法: bash cc-extensions/cc-start.sh [service]
#       service: bridge | connect | webui | all (默认)

set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
LOG_DIR="$HERE/logs"
mkdir -p "$LOG_DIR"

BRIDGE_CLI="$HERE/cc-feishu-bridge/bin/lark-channel-bridge.mjs"

start_bridge() {
  echo "🔄 启动 cc-feishu-bridge..."
  if node "$BRIDGE_CLI" ps 2>/dev/null | grep -q lark-channel; then
    echo "  ✓ cc-feishu-bridge 已在运行"
  else
    nohup node "$BRIDGE_CLI" run --skip-check-lark-cli > "$LOG_DIR/bridge.log" 2>&1 &
    echo "  ✓ cc-feishu-bridge 已启动 (PID: $!)"
  fi
}

start_connect() {
  echo "🔄 启动 cc-connect..."
  if pgrep -f "python.*cc_connect" >/dev/null 2>&1; then
    echo "  ✓ cc-connect 已在运行"
  else
    cd "$HERE/cc-connect"
    python3 -m cc_connect 2>"$LOG_DIR/connect.log" &
    echo "  ✓ cc-connect 已启动 (PID: $!)"
  fi
}

start_webui() {
  echo "🔄 启动 claude-code-webui..."
  WEBUI_DIR="$HERE/claude-code-webui"
  if [ -f "$WEBUI_DIR/backend/deno.json" ]; then
    cd "$WEBUI_DIR/backend"
    deno task dev 2>"$LOG_DIR/webui-backend.log" &
    echo "  ✓ claude-code-webui 后端已启动 (PID: $!)"
  else
    echo "  ⚠ claude-code-webui 后端尚未就绪 (需要 Deno)"
  fi
}

case "${1:-all}" in
  bridge)  start_bridge ;;
  connect) start_connect ;;
  webui)   start_webui ;;
  all)
    start_bridge
    start_connect
    start_webui
    echo ""
    echo "所有 cc-* 扩展已启动。日志: $LOG_DIR"
    echo "停止: bash cc-extensions/cc-stop.sh"
    ;;
  *)
    echo "用法: $0 [bridge|connect|webui|all]"
    exit 1
    ;;
esac
