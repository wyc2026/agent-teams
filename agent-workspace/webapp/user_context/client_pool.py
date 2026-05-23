"""ClientPool — thread-safe LRU cache of per-user DeerFlowClient instances.

Each user gets a dedicated :class:`DeerFlowClient` whose ``available_skills``
is set to the merged set from their role assignments + user-level overrides.
This ensures that when the AI announces its capabilities, it only mentions
skills the calling user is authorised to use.
"""

from __future__ import annotations

import hashlib
import threading
from collections import OrderedDict
from collections.abc import Callable
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from deerflow.client import DeerFlowClient


class ClientPool:
    """Thread-safe LRU cache of DeerFlowClient instances.

    Keys are constructed from ``user_id:skills_hash`` so that a user gets a
    new client when their admin-assigned skills change.
    """

    def __init__(
        self,
        factory: Callable[..., DeerFlowClient],
        max_size: int = 50,
    ):
        self._factory = factory
        self._max_size = max_size
        self._cache: OrderedDict[str, "DeerFlowClient"] = OrderedDict()
        self._lock = threading.Lock()

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _make_key(user_id: str, available_skills: set[str] | None) -> str:
        if available_skills is None:
            skills_hash = "all"
        else:
            skills_hash = hashlib.sha256(
                ",".join(sorted(available_skills)).encode()
            ).hexdigest()[:16]
        return f"{user_id}:{skills_hash}"

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def get_client(
        self,
        user_id: str,
        available_skills: set[str] | None = None,
    ) -> "DeerFlowClient":
        """Return a (possibly cached) client for *user_id* with the given skills.

        If the client does not exist yet, a new one is created via the factory
        and stored.  Concurrent calls for the same key will block only briefly
        on the lock after the first call.
        """
        key = self._make_key(user_id, available_skills)

        # Fast path — already cached.
        with self._lock:
            if key in self._cache:
                self._cache.move_to_end(key)
                return self._cache[key]

        # Slow path — create outside the lock to avoid holding it during I/O.
        client = self._factory(available_skills=available_skills)

        with self._lock:
            # Double-check after acquiring the lock.
            if key in self._cache:
                return self._cache[key]

            if len(self._cache) >= self._max_size:
                self._cache.popitem(last=False)
            self._cache[key] = client
        return client

    def invalidate_user(self, user_id: str) -> None:
        """Remove all cached entries for *user_id*.

        Call this when an admin changes the user's skill/tool assignments.
        The next chat request will create a fresh client with the new set.
        """
        prefix = f"{user_id}:"
        with self._lock:
            keys_to_remove = [k for k in self._cache if k.startswith(prefix)]
            for k in keys_to_remove:
                del self._cache[k]

    def invalidate_all(self) -> None:
        """Clear the entire cache.

        Call this when a role's skill/tool assignments change — it affects
        every user with that role.
        """
        with self._lock:
            self._cache.clear()
