"""Base platform utilities."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from cc_connect.core.interfaces import Engine

logger = logging.getLogger(__name__)


def make_session_key(platform: str, conversation_id: str) -> str:
    """Create a standard session key from platform name and conversation ID."""
    return f"{platform}:{conversation_id}"
