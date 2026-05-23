"""Plugin registry — agents and platforms register themselves here.

Mirrors the Go core/registry.go design. Registration happens at import
time via an explicit registry pattern (not side-effect imports), so
callers must import the adapters they need.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from cc_connect.core.interfaces import Agent, Platform

logger = logging.getLogger(__name__)


class Registry:
    """Holds all registered Agent and Platform factories."""

    def __init__(self) -> None:
        self._agents: dict[str, type[Agent]] = {}
        self._platforms: dict[str, type[Platform]] = {}

    # ── Agents ───────────────────────────────────────────────────────────────

    def register_agent(self, name: str, cls: type[Agent]) -> None:
        if name in self._agents:
            logger.warning("overwriting registered agent %r", name)
        self._agents[name] = cls

    def get_agent(self, name: str) -> type[Agent]:
        try:
            return self._agents[name]
        except KeyError:
            msg = f"unknown agent type {name!r}; registered: {list(self._agents)}"
            raise ValueError(msg) from None

    @property
    def agent_names(self) -> list[str]:
        return list(self._agents)

    # ── Platforms ────────────────────────────────────────────────────────────

    def register_platform(self, name: str, cls: type[Platform]) -> None:
        if name in self._platforms:
            logger.warning("overwriting registered platform %r", name)
        self._platforms[name] = cls

    def get_platform(self, name: str) -> type[Platform]:
        try:
            return self._platforms[name]
        except KeyError:
            msg = f"unknown platform type {name!r}; registered: {list(self._platforms)}"
            raise ValueError(msg) from None

    @property
    def platform_names(self) -> list[str]:
        return list(self._platforms)


# Module-level singleton
registry = Registry()
