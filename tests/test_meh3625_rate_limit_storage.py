"""MEH-3625: two requests at once must not break the rate-limit counter.

limits 5.8.0 checks `timer.is_alive()` and starts a new timer with no lock, so
two threads could start the same Timer: «threads can only be started once», a
500 for that visitor (seen on /group-buys, staging). Upstream fixed it after
5.8.0 with the same lock; `app/rate_limit_storage.py` goes when it ships.
"""

import itertools
import threading
import time

from limits.storage import MemoryStorage

from app.rate_limit import limiter
from app.rate_limit_storage import SafeMemoryStorage

HITS = 8


def _slow_timer(base):
    """`base` whose `self.timer` answers late, so the race always happens."""

    class Slow(base):
        STORAGE_SCHEME = [f"slow{base.__name__.lower()}"]

        @property
        def timer(self):
            time.sleep(0.01)
            return self._timer

        @timer.setter
        def timer(self, value):
            self._timer = value

    return Slow()


def _hit_together(storage):
    time.sleep(0.05)  # the constructor's own timer ends
    errors = []
    gate = threading.Barrier(HITS)

    def hit():
        gate.wait()
        try:
            storage.incr("k", 60)
        except Exception as exc:  # noqa: BLE001 - the test reports any failure
            errors.append(repr(exc))

    threads = [threading.Thread(target=hit) for _ in range(HITS)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return errors


def test_the_site_limiter_uses_the_safe_storage():
    assert isinstance(limiter._storage, SafeMemoryStorage)


def test_hits_at_the_same_moment_all_count():
    storage = _slow_timer(SafeMemoryStorage)
    assert _hit_together(storage) == []
    assert storage.get("k") == HITS


class _FakeTimer:
    """A Timer that runs nothing. Starting a real one twice corrupts Python
    3.13's thread list, and pytest then crashes on exit."""

    def __init__(self, *_args):
        self.starts = itertools.count()

    def is_alive(self):
        return False

    def start(self):
        if next(self.starts):
            raise RuntimeError("threads can only be started once")


def test_the_library_alone_still_breaks(monkeypatch):
    """Red after a `limits` upgrade means upstream's lock is in: delete
    app/rate_limit_storage.py, this file, and `storage_uri` in rate_limit.py."""
    monkeypatch.setattr(threading, "Timer", _FakeTimer)
    errors = _hit_together(_slow_timer(MemoryStorage))
    assert any("threads can only be started once" in e for e in errors)


def test_a_key_that_vanishes_during_the_cleanup_does_not_break_it():
    storage = SafeMemoryStorage()

    class Vanishing(dict):
        def keys(self):
            return ["old", "gone"]

    storage.expirations = Vanishing(old=time.time() - 1)
    storage.storage["old"] = 3
    storage._MemoryStorage__expire_events()
    assert "old" not in storage.storage
