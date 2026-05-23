"""Cron scheduler — basic recurring task runner.

Mirrors Go core/cron.go — schedules prompts to be sent to agent sessions on
a timer.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from croniter import croniter
from datetime import datetime

if TYPE_CHECKING:
    from cc_connect.core.interfaces import Engine

logger = logging.getLogger(__name__)


@dataclass
class CronJob:
    """A scheduled task."""

    id: str
    project: str
    expression: str  # cron expression
    prompt: str
    session_key: str = ""
    silent: bool = False
    enabled: bool = True


class CronScheduler:
    """Manages and executes scheduled tasks."""

    def __init__(self) -> None:
        self._jobs: list[CronJob] = []
        self._engines: dict[str, Engine] = {}
        self._task: asyncio.Task | None = None
        self._running = False

    def add_job(self, job: CronJob) -> None:
        self._jobs.append(job)

    def remove_job(self, job_id: str) -> bool:
        for i, j in enumerate(self._jobs):
            if j.id == job_id:
                self._jobs.pop(i)
                return True
        return False

    def register_engine(self, project: str, engine: Engine) -> None:
        self._engines[project] = engine

    def start(self) -> None:
        if self._running:
            return
        self._running = True
        self._task = asyncio.create_task(self._run_loop())

    async def stop(self) -> None:
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def _run_loop(self) -> None:
        while self._running:
            now = datetime.now()
            for job in self._jobs:
                if not job.enabled:
                    continue
                try:
                    cron = croniter(job.expression, now)
                    next_run = cron.get_next(datetime)
                    # Check if this job should fire now (within 1 second tolerance)
                    if abs((next_run - now).total_seconds()) < 1:
                        await self._fire_job(job)
                except (ValueError, KeyError) as e:
                    logger.warning("cron job %s: invalid expression: %s", job.id, e)

            await asyncio.sleep(30)  # Check every 30 seconds

    async def _fire_job(self, job: CronJob) -> None:
        engine = self._engines.get(job.project)
        if not engine:
            logger.warning("cron: no engine for project %s", job.project)
            return

        logger.info("cron: firing job %s for project %s", job.id, job.project)
        # Find the right platform session key
        session_key = job.session_key or f"cron:{job.id}"
        await engine.handle_message("cron", session_key, job.prompt)
