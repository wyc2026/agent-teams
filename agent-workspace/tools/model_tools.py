import os
import subprocess

from langchain.tools import tool

from tools.constants import (
    _skill_script,
    CONFIG_TEMPLATE,
    THING_MODEL_TEMPLATE,
)


@tool("detect_device_type", parse_docstring=True)
def detect_device_type_tool(protocol_text_path: str) -> str:
    """Detect the device's networking capability and integration method.

    Analyzes the protocol text to determine whether the device connects via
    direct WiFi (clink), cloud-to-cloud bridge (clink_cloud), or Home Assistant
    (clife_home).

    Args:
        protocol_text_path: Path to the protocol_text.md file.
    """
    script = _skill_script("thing-model-gen", "detect_device_type.py")
    result = subprocess.run(
        ["python", script, protocol_text_path, "--verbose"],
        capture_output=True, text=True, timeout=120,
    )
    if result.returncode != 0:
        return f"Error: {result.stderr.strip() or result.stdout.strip()}"
    return result.stdout.strip()


@tool("generate_thing_model", parse_docstring=True)
def generate_thing_model_tool(
    middle_table_path: str,
    output_path: str | None = None,
    integration_mode: str = "ha",
) -> str:
    """Generate thing_model.json from a middle_table.md.

    Use /workspace paths for persistent storage (e.g., /workspace/output/<device>/thing_model.json).

    Args:
        middle_table_path: Path to the middle_table.md file.
        output_path: Optional output path for the thing_model.json.
                     Defaults to thing_model.json.
        integration_mode: Integration mode. One of 'ha', 'wifi', 'cloud'.
                          Defaults to 'ha'.
    """
    script = _skill_script("thing-model-gen", "generate_thing_model.py")
    cmd = [
        "python", script,
        middle_table_path,
        "--template", THING_MODEL_TEMPLATE,
        "--integration-mode", integration_mode,
    ]
    if output_path:
        cmd.extend(["--output", output_path])
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if result.returncode != 0:
        return f"Error: {result.stderr.strip() or result.stdout.strip()}"
    out = output_path or "thing_model.json"
    if os.path.exists(out):
        return f"Thing model generated: {out}"
    return result.stdout.strip() or "Thing model generated."


@tool("generate_config_yaml", parse_docstring=True)
def generate_config_yaml_tool(
    middle_table_path: str,
    output_path: str | None = None,
) -> str:
    """Generate device_config.yaml from a middle_table.md.

    Args:
        middle_table_path: Path to the middle_table.md file.
        output_path: Optional output path for the device_config.yaml.
                     Defaults to device_config.yaml.
    """
    script = _skill_script("thing-model-gen", "generate_config_yaml.py")
    cmd = [
        "python", script,
        middle_table_path,
        "--template", CONFIG_TEMPLATE,
    ]
    if output_path:
        cmd.extend(["--output", output_path])
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if result.returncode != 0:
        return f"Error: {result.stderr.strip() or result.stdout.strip()}"
    out = output_path or "device_config.yaml"
    if os.path.exists(out):
        return f"Device config generated: {out}"
    return result.stdout.strip() or "Device config generated."
