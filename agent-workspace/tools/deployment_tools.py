import os
import subprocess

from langchain.tools import tool

from tools.constants import _skill_script


@tool("run_proto_quick", parse_docstring=True)
def run_proto_quick_tool(
    config_path: str,
    thing_model_path: str | None = None,
    device_type: str = "0x81",
    mac: str = "AA:BB:CC:DD:EE:FF",
    output_path: str | None = None,
) -> str:
    """Run rapid protocol validation (proto-quick) to verify thing model mappings.

    Uses the clink-gateway-py engine to simulate protocol parsing and verify
    that the thing model and device config match the protocol spec.

    Args:
        config_path: Path to the device_config.yaml.
        thing_model_path: Optional path to the thing_model.json.
        device_type: Device type hex code. Defaults to '0x81'.
        mac: Device MAC address. Defaults to 'AA:BB:CC:DD:EE:FF'.
        output_path: Optional path for the validation report.
    """
    script = _skill_script("proto-quick", "validate_protocol.py")
    cmd = ["python", script, "--config", config_path]
    if thing_model_path:
        cmd.extend(["--thing-model", thing_model_path])
    cmd.extend(["--device-type", device_type, "--mac", mac])
    if output_path:
        cmd.extend(["--output", output_path])
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if result.returncode != 0:
        return f"Error: {result.stderr.strip() or result.stdout.strip()}"
    return result.stdout.strip() or "Proto-quick validation complete."


@tool("create_deploy_dir", parse_docstring=True)
def create_deploy_dir_tool(
    device_name: str,
    network_type: str = "clink",
    deploy_root: str = "/workspace/deploy",
    has_connector: bool = False,
    has_java_service: bool = False,
) -> str:
    """Create the deployment directory structure for a device.

    Use /workspace/deploy as deploy_root so files are persistently stored.

    Args:
        device_name: Name of the device.
        network_type: Network type. One of 'clink', 'clink_cloud', 'clife_home', 'both'.
                      Defaults to 'clink'.
        deploy_root: Root deploy directory. Defaults to /workspace/deploy.
        has_connector: Whether the device has a protocol connector.
        has_java_service: Whether the device has a Java microservice.
    """
    script = _skill_script("deployment", "create_deploy_dir.py")
    cmd = [
        "python", script,
        "--device-name", device_name,
        "--deploy-root", deploy_root,
        "--network-type", network_type,
    ]
    if has_connector:
        cmd.append("--has-connector")
    if has_java_service:
        cmd.append("--has-java-service")
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if result.returncode != 0:
        return f"Error: {result.stderr.strip() or result.stdout.strip()}"
    return result.stdout.strip() or f"Deploy directory created for '{device_name}'."


@tool("prepare_env", parse_docstring=True)
def prepare_env_tool(
    device_name: str,
    output_dir: str = "/workspace/output",
    profile: str = "test",
) -> str:
    """Prepare the test environment for a device.

    Checks that all prerequisites for device simulation testing are met.
    Use /workspace/output as output_dir so files are persistently stored.

    Args:
        device_name: Name of the device.
        output_dir: Output directory. Defaults to /workspace/output.
        profile: Test profile. Defaults to 'test'.
    """
    script = _skill_script("test-env", "prepare_env.py")
    cmd = [
        "python", script,
        "--device-name", device_name,
        "--output-dir", output_dir,
        "--profile", profile,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if result.returncode != 0:
        return f"Error: {result.stderr.strip() or result.stdout.strip()}"
    return result.stdout.strip() or "Test environment ready."


@tool("adapt_simulator", parse_docstring=True)
def adapt_simulator_tool(
    template_path: str,
    thing_model_path: str,
    output_path: str | None = None,
) -> str:
    """Adapt a simulator template for device E2E testing.

    Args:
        template_path: Path to the simulator template YAML.
        thing_model_path: Path to the thing_model.json.
        output_path: Optional output path for the adapted simulator config.
                     Defaults to simulator_config.yaml.
    """
    script = _skill_script("simulator-templates", "adapt_template.py")
    cmd = [
        "python", script,
        "--template", template_path,
        "--thing-model", thing_model_path,
    ]
    if output_path:
        cmd.extend(["--output", output_path])
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if result.returncode != 0:
        return f"Error: {result.stderr.strip() or result.stdout.strip()}"
    out = output_path or "simulator_config.yaml"
    if os.path.exists(out):
        return f"Simulator config adapted: {out}"
    return result.stdout.strip() or "Simulator config adapted."
