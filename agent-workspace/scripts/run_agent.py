#!/usr/bin/env python3
"""Interactive DeerFlow agent for C-Life hardware device onboarding.

Usage:
    python scripts/run_agent.py
    > 帮我接入温度传感器
"""
import os
import sys
import time

# Ensure deerflow/ + hardware_tools/ are both importable
_HERE = os.path.dirname(os.path.abspath(__file__))
_PROJECT_ROOT = os.path.dirname(_HERE)  # hardware-integration-deerflow/
_AGENT_TEAMS = os.path.dirname(_PROJECT_ROOT)  # agent-teams/
for p in (_PROJECT_ROOT, _AGENT_TEAMS):
    if p not in sys.path:
        sys.path.insert(0, p)

# Ensure sandbox workspace lives under project (not hidden system path)
os.environ.setdefault("DEER_FLOW_HOME", os.path.join(_PROJECT_ROOT, ".deer-flow"))

from dotenv import load_dotenv

load_dotenv(os.path.join(_PROJECT_ROOT, ".env"))

from deerflow.client import DeerFlowClient


def main():
    config_path = os.path.join(_PROJECT_ROOT, "config.yaml")
    client = DeerFlowClient(
        config_path=config_path,
        model_name="deepseek-v3",
        subagent_enabled=False,
    )

    thread_id = f"hardware-{int(time.time())}"
    print("DeerFlow 硬件接入助手已启动。输入 exit 退出。\n")

    while True:
        try:
            user_input = input("> ")
        except (EOFError, KeyboardInterrupt):
            print()
            break

        if user_input.lower() in ("exit", "quit"):
            break
        if not user_input.strip():
            continue

        # Track per-id text chunks for clean rendering
        ai_chunks: dict[str, list[str]] = {}
        current_msg_id: str = ""

        for event in client.stream(user_input, thread_id=thread_id):
            if event.type == "end":
                usage = event.data.get("usage", {})
                if usage.get("total_tokens"):
                    print(f"\n[tokens: {usage['total_tokens']}]")
                break

            if event.type != "messages-tuple":
                continue

            data = event.data
            msg_type = data.get("type")
            msg_id = data.get("id") or ""

            if msg_type == "tool":
                name = data.get("name", "")
                content = data.get("content", "")
                first_line = content.split("\n")[0] if content else "(empty)"
                print(f"  [tool: {name}] {first_line[:200]}")

            elif msg_type == "ai":
                delta = data.get("content", "")
                tool_calls = data.get("tool_calls")

                if tool_calls:
                    for tc in tool_calls:
                        tc_name = tc.get("name", "")
                        tc_args = tc.get("args", {})
                        print(f"  [call: {tc_name}] {tc_args}")

                if delta:
                    ai_chunks.setdefault(msg_id, [])
                    # If it's a new id, flush previous id's text
                    if msg_id != current_msg_id and current_msg_id:
                        print("".join(ai_chunks.get(current_msg_id, [])), end="", flush=True)
                        ai_chunks[current_msg_id] = []
                    current_msg_id = msg_id
                    ai_chunks[msg_id].append(delta)
                    print(delta, end="", flush=True)

        # Flush final AI text
        if current_msg_id and ai_chunks.get(current_msg_id):
            remaining = "".join(ai_chunks[current_msg_id])
            if remaining:
                print(remaining, end="", flush=True)
        print()


if __name__ == "__main__":
    main()
