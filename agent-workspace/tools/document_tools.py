import os
import subprocess

from langchain.tools import tool

from tools.constants import _skill_script


@tool("convert_doc", parse_docstring=True)
def convert_doc_tool(source_path: str, output_path: str | None = None) -> str:
    """Convert a protocol document (PDF, DOCX, XLSX, HTML, TXT) to Markdown.

    Use /workspace paths for persistent storage (e.g., /workspace/docs/<device>/protocol_text.md).

    Args:
        source_path: Path to the source document file.
        output_path: Optional output path for the converted markdown file.
                     Defaults to protocol_text.md in the same directory.
    """
    script = _skill_script("doc_converter", "convert.py")
    cmd = ["python", script, source_path]
    if output_path:
        cmd.extend(["--output", output_path])
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if result.returncode != 0:
        return f"Error: {result.stderr.strip() or result.stdout.strip()}"
    out = output_path or "protocol_text.md"
    if os.path.exists(out):
        return f"Converted to {out} ({os.path.getsize(out)} bytes)."
    return result.stdout.strip() or "Document converted successfully."


@tool("check_requirements", parse_docstring=True)
def check_requirements_tool(doc_path: str, output_path: str | None = None) -> str:
    """Analyze protocol text against the hardware onboarding requirements checklist.

    Args:
        doc_path: Path to the protocol_text.md file.
        output_path: Optional output path for the requirements checklist.
                     Defaults to req_checklist.md.
    """
    script = _skill_script("req_check", "check_requirements.py")
    cmd = ["python", script, doc_path]
    if output_path:
        cmd.extend(["--output", output_path])
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if result.returncode != 0:
        return f"Error: {result.stderr.strip() or result.stdout.strip()}"
    out = output_path or "req_checklist.md"
    if os.path.exists(out):
        return f"Requirements checklist saved to {out}."
    return result.stdout.strip() or "Requirements checked."
