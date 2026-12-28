"""MEH-4406: the editor's pick ends by itself after 12 months; nobody reviews it.

Shown-failing: with the `ended` UPDATE removed from expire_editor_picks,
test_a_pick_past_twelve_months_ends goes red (the pick stays True).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from conftest import make_producer

from app.services.admin_producer_reads import REVIEW_WINDOW_DAYS
from app.services.editor_pick_expiry import expire_editor_picks

NOW = datetime(2026, 12, 20, 9, 0, tzinfo=timezone.utc)


def _pick(db, name: str, at: datetime | None):
    producer = make_producer(db, name=name)
    producer.is_recommended = True
    producer.recommended_at = at
    producer.recommended_note = "סיפור יפה"
    db.commit()
    return producer


def test_a_pick_past_twelve_months_ends(db):
    old = _pick(db, "ותיק", NOW - timedelta(days=REVIEW_WINDOW_DAYS + 1))
    started, ended = expire_editor_picks(db, now=NOW)
    db.refresh(old)
    assert (started, ended) == (0, 1)
    assert old.is_recommended is False
    assert old.recommended_at is None
    # The admin's reason stays, for when the mark is given again.
    assert old.recommended_note == "סיפור יפה"


def test_a_pick_inside_the_window_stays(db):
    fresh = _pick(db, "טרי", NOW - timedelta(days=REVIEW_WINDOW_DAYS - 1))
    assert expire_editor_picks(db, now=NOW) == (0, 0)
    db.refresh(fresh)
    assert fresh.is_recommended is True


def test_an_undated_pick_starts_its_clock_and_ends_a_year_later(db):
    legacy = _pick(db, "ישן בלי תאריך", None)
    assert expire_editor_picks(db, now=NOW) == (1, 0)
    db.refresh(legacy)
    assert legacy.is_recommended is True
    assert legacy.recommended_at is not None
    later = NOW + timedelta(days=REVIEW_WINDOW_DAYS + 1)
    assert expire_editor_picks(db, now=later) == (0, 1)
    db.refresh(legacy)
    assert legacy.is_recommended is False


def test_a_business_without_the_mark_is_untouched(db):
    plain = make_producer(db, name="רגיל")
    plain.recommended_at = NOW - timedelta(days=900)
    db.commit()
    assert expire_editor_picks(db, now=NOW) == (0, 0)
    db.refresh(plain)
    assert plain.is_recommended is False
    assert plain.recommended_at is not None


def test_a_crash_is_rolled_back_and_reported_not_raised(monkeypatch):
    """The run sits inside the group-buy expiry job: an error here must not
    end that job or the scheduler thread."""
    from app.services import editor_pick_expiry as mod

    seen: list[str] = []

    class _Db:
        def query(self, *_a):
            raise RuntimeError("db down")

        def rollback(self):
            seen.append("rollback")

    monkeypatch.setattr(
        mod, "capture_background_exception", lambda exc, task: seen.append(task)
    )
    mod.run_editor_pick_expiry(_Db())
    assert seen == ["rollback", "editor_pick_expiry"]


def test_a_failed_rollback_is_still_not_raised(monkeypatch):
    """A dead connection makes rollback() raise too; that must not escape, or
    the caller's finally skips db.close() and the scheduler sees the error."""
    from app.services import editor_pick_expiry as mod

    seen: list[str] = []

    class _DeadDb:
        def query(self, *_a):
            raise RuntimeError("db down")

        def rollback(self):
            raise RuntimeError("connection gone")

    monkeypatch.setattr(
        mod, "capture_background_exception", lambda exc, task: seen.append(task)
    )
    mod.run_editor_pick_expiry(_DeadDb())
    assert seen == ["editor_pick_expiry"]
