"""Data models and message types used throughout the system."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Optional


class Language(str, Enum):
    AUTO = "auto"
    ENGLISH = "en"
    CHINESE = "zh"
    TRADITIONAL_CHINESE = "zh-TW"
    JAPANESE = "ja"
    SPANISH = "es"

    @classmethod
    def from_config(cls, value: str) -> Language:
        mapping = {
            "en": cls.ENGLISH,
            "english": cls.ENGLISH,
            "zh": cls.CHINESE,
            "chinese": cls.CHINESE,
            "zh-TW": cls.TRADITIONAL_CHINESE,
            "zh_TW": cls.TRADITIONAL_CHINESE,
            "zhtw": cls.TRADITIONAL_CHINESE,
            "ja": cls.JAPANESE,
            "japanese": cls.JAPANESE,
            "es": cls.SPANISH,
            "spanish": cls.SPANISH,
        }
        return mapping.get(value.lower(), cls.AUTO)


@dataclass
class Attachment:
    """A file or image attached to a message."""

    path: str
    mime_type: str = "application/octet-stream"
    title: str = ""


@dataclass
class IncomingMessage:
    """A message received from a platform."""

    platform: str
    session_key: str
    text: str
    user_id: str = ""
    attachments: list[Attachment] = field(default_factory=list)


@dataclass
class ProviderConfig:
    """API provider configuration for model access."""

    name: str
    api_key: str = ""
    base_url: str = ""
    model: str = ""
    models: list[dict] = field(default_factory=list)
    thinking: Optional[bool] = None


@dataclass
class ProjectConfig:
    """Configuration for a single project."""

    name: str
    agent_type: str
    agent_options: dict = field(default_factory=dict)
    platforms: list[dict] = field(default_factory=list)
    work_dir: str = ""
    mode: str = "default"
    language: str = "auto"


@dataclass
class AppConfig:
    """Top-level application configuration."""

    projects: list[ProjectConfig] = field(default_factory=list)
    log_level: str = "info"
    data_dir: str = ""
