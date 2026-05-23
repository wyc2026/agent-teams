"""Session persistence — save/load agent sessions to JSON files.

Mirrors Go core/session.go — persists session metadata and message history.
Uses simple JSON files for portability.
"""

from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass, field, asdict
from datetime import datetime
from pathlib import Path
from typing import Optional

logger = logging.getLogger(__name__)


@dataclass
class SessionEntry:
    """A single session with an agent."""

    id: str
    project: str
    work_dir: str = ""
    created_at: str = ""
    updated_at: str = ""
    agent_type: str = ""
    message_count: int = 0


@dataclass
class SessionStoreData:
    sessions: list[SessionEntry] = field(default_factory=list)


class SessionStore:
    """Persists session metadata to a JSON file."""

    def __init__(self, path: str) -> None:
        self.path = path

    def load(self) -> SessionStoreData:
        if not os.path.exists(self.path):
            return SessionStoreData()
        try:
            with open(self.path) as f:
                data = json.load(f)
            sessions = []
            for s in data.get("sessions", []):
                sessions.append(SessionEntry(**s))
            return SessionStoreData(sessions=sessions)
        except (json.JSONDecodeError, KeyError) as e:
            logger.warning("corrupt session store %s: %s", self.path, e)
            return SessionStoreData()

    def save(self, data: SessionStoreData) -> None:
        Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        raw = {"sessions": [asdict(s) for s in data.sessions]}
        with open(self.path, "w") as f:
            json.dump(raw, f, indent=2, ensure_ascii=False)

    def add_session(self, entry: SessionEntry) -> None:
        data = self.load()
        now = datetime.now().isoformat()
        entry.created_at = entry.created_at or now
        entry.updated_at = now
        # Remove duplicate if exists
        data.sessions = [s for s in data.sessions if s.id != entry.id]
        data.sessions.append(entry)
        self.save(data)

    def update_session(self, session_id: str, **kwargs) -> None:
        data = self.load()
        for s in data.sessions:
            if s.id == session_id:
                for k, v in kwargs.items():
                    if hasattr(s, k):
                        setattr(s, k, v)
                s.updated_at = datetime.now().isoformat()
                break
        self.save(data)

    def list_sessions(self) -> list[SessionEntry]:
        data = self.load()
        return list(reversed(data.sessions))

    def get_session(self, session_id: str) -> Optional[SessionEntry]:
        data = self.load()
        for s in data.sessions:
            if s.id == session_id:
                return s
        return None
