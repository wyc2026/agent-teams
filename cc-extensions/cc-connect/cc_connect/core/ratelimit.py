"""Rate limiter — sliding window per session key.

Mirrors Go core/ratelimit.go.
"""

from __future__ import annotations

import time
from collections import defaultdict
from dataclasses import dataclass
from threading import Lock


@dataclass
class RateLimitConfig:
    max_messages: int = 20
    window_seconds: int = 60


class RateLimiter:
    """Sliding-window rate limiter per session key."""

    def __init__(self, config: RateLimitConfig | None = None) -> None:
        self.config = config or RateLimitConfig()
        self._buckets: dict[str, list[float]] = defaultdict(list)
        self._lock = Lock()

    def allow(self, session_key: str) -> bool:
        """Check if a message from session_key is allowed. Returns True if ok."""
        if self.config.max_messages <= 0:
            return True  # unlimited

        now = time.monotonic()
        window = self.config.window_seconds

        with self._lock:
            timestamps = self._buckets[session_key]
            # Prune old entries
            cutoff = now - window
            timestamps[:] = [t for t in timestamps if t > cutoff]

            if len(timestamps) >= self.config.max_messages:
                return False

            timestamps.append(now)
            return True

    def reset(self, session_key: str) -> None:
        with self._lock:
            self._buckets.pop(session_key, None)
