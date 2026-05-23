import os

# Root of all iot-cli skills
IOT_SKILLS_DIR = os.path.expanduser("~/Desktop/skills/iot-cli/skills")

# Common template paths
THING_MODEL_TEMPLATE = os.path.join(
    IOT_SKILLS_DIR, "thing-model-gen", "templates", "thing_model_template.json"
)
CONFIG_TEMPLATE = os.path.join(
    IOT_SKILLS_DIR, "thing-model-gen", "templates", "config_template.yaml"
)


def _skill_script(skill_name: str, script_name: str) -> str:
    return os.path.join(IOT_SKILLS_DIR, skill_name, "scripts", script_name)
