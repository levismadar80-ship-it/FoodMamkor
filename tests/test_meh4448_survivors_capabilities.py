"""MEH-4448 — kill the app/services/capabilities.py mutant that survived the
first real mutation run: an item dated today still takes sign-ups. The
`cast()` type strings in bags_open are equivalent (cast does nothing at run
time) and are explained in backend/mutation-survivors.txt.
"""

from datetime import date, timedelta

from app.services import capabilities

_TODAY = date(2026, 12, 8)


def test_an_item_dated_today_is_still_running(monkeypatch):
    monkeypatch.setattr(capabilities, "israel_today", lambda: _TODAY)
    assert capabilities.is_running(True, _TODAY) is True
    assert capabilities.is_running(True, _TODAY - timedelta(days=1)) is False
    assert capabilities.is_running(False, _TODAY) is False
