# guard-ok: new module; backend/pyproject.toml [tool.mypy].files is edit-denied for CC, and this file goes when limits ships its own lock
"""Module:   rate_limit_storage
Purpose:  The in-memory rate-limit counter, safe when requests hit it together.
Touches:  process memory only.
Does NOT: change any limit, key or window.
Related:  app/rate_limit.py (the only user) · tests/test_meh3625_rate_limit_storage.py
History:  MEH-3625 (23/12/2026).

limits 5.8.0 looks at `timer.is_alive()` and starts a timer with no lock
between the two, so two threads can start the same one: RuntimeError, a 500 for
that visitor. Upstream added this lock after 5.8.0 (limits/storage/memory.py on
master, `_timer_lock`), not released yet. Delete this file and the
`storage_uri` in rate_limit.py once a release carries it. The overrides carry
the library's private (name-mangled) names; the test fails if they change.
"""

import threading
from typing import Any

from limits.storage import MemoryStorage


class SafeMemoryStorage(MemoryStorage):
    """`memory://` with the cleanup timer started under a lock."""

    STORAGE_SCHEME = ["safememory"]

    def __init__(
        self, uri: str | None = None, wrap_exceptions: bool = False, **options: Any
    ) -> None:
        self._timer_lock = threading.Lock()
        super().__init__(uri, wrap_exceptions=wrap_exceptions, **options)

    def _MemoryStorage__schedule_expiry(self) -> None:  # noqa: N802 - overrides the library's private name
        with self._timer_lock:
            super()._MemoryStorage__schedule_expiry()  # type: ignore[misc]  # name-mangled in the library

    def _MemoryStorage__expire_events(self) -> None:  # noqa: N802 - overrides the library's private name
        # A request may drop a key while the cleanup walks the list. The next
        # hit starts another cleanup, so what this one missed goes then.
        try:
            super()._MemoryStorage__expire_events()  # type: ignore[misc]  # name-mangled in the library
        except KeyError:
            pass
