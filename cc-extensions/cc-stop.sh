#!/bin/bash
# cc-stop — 停止所有 cc-* 扩展后台服务
# 用法: bash cc-extensions/cc-stop.sh [service]
#       service: bridge | connect | webui | all (默认)

HERE="$(cd "$(dirname "$0")" && pwd)"
BRIDGE_CLI="$HERE/cc-feishu-bridge/bin/lark-channel-bridge.mjs"

stop_bridge() {
  echo "🛑 停止 cc-feishu-bridge..."
  if node "$BRIDGE_CLI" ps 2>/dev/null | grep -q lark-channel; then
    node "$BRIDGE_CLI" stop 2>/dev/null && echo "  ✓ cc-feishu-bridge 已停止"
  else
    echo "  - cc-feishu-bridge 未在运行"
    pkill -f "lark-channel-bridge" 2>/dev/null || true
  fi
}

stop_connect() {
  echo "🛑 停止 cc-connect..."
  local pids
  pids=$(pgrep -f "python.*cc_connect" 2>/dev/null || true)
  if [ -n "$pids" ]; then
    kill $pids 2>/dev/null
    echo "  ✓ cc-connect 已停止 (PID: $pids)"
  else
    echo "  - cc-connect 未在运行"
  fi
}

stop_webui() {
  echo "🛑 停止 claude-code-webui..."
  local pids
  pids=$(pgrep -f "deno.*claude-code-webui\|deno.*backend/cli" 2>/dev/null || true)
  if [ -n "$pids" ]; then
    kill $pids 2>/dev/null
    echo "  ✓ claude-code-webui 已停止 (PID: $pids)"
  else
    echo "  - claude-code-webui 未在运行"
  fi
}

case "${1:-all}" in
  bridge)  stop_bridge ;;
  connect) stop_connect ;;
  webui)   stop_webui ;;
  all)
    stop_bridge
    stop_connect
    stop_webui
    ;;
  *)
    echo "用法: $0 [bridge|connect|webui|all]"
    exit 1
    ;;
esac
