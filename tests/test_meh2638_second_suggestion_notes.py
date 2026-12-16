"""
Module:   test_meh2638_second_suggestion_notes
Purpose:  MEH-2638 follow-up: when a second person suggests a business that is
          already a lead, their reason is appended to outreach_leads.notes as
          «המלצה נוספת: <reason>». That text is the suggester's too, so it goes
          with the same 180-day rule as suggestion_reason. The line itself
          stays as «המלצה נוספת» (the team keeps the fact, not the words);
          every other line of notes is the team's and is kept.
Touches:  The test DB (outreach_leads) via run_purge and POST
          /business-suggestions.
History:  MEH-2638 follow-up (creation, 09/12/2026).
"""

from datetime import date, datetime, time, timedelta, timezone

from app.models.models import OutreachLead
from app.routers.business_suggestions import SECOND_SUGGESTION_PREFIX
from app.services.retention_purge import run_purge
from app.utils.clock import ISRAEL_TZ

TODAY = date(2026, 12, 9)
P = SECOND_SUGGESTION_PREFIX


def _israel_noon_utc(days_ago: int) -> datetime:
    local = datetime.combine(
        TODAY - timedelta(days=days_ago), time(12), tzinfo=ISRAEL_TZ
    )
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def _lead(db, name, notes, *, status="declined", changed_days_ago=181):
    lead = OutreachLead(
        name=name,
        city="חיפה",
        source="community",
        status=status,
        notes=notes,
        status_changed_at=(
            _israel_noon_utc(changed_days_ago) if changed_days_ago is not None else None
        ),
    )
    db.add(lead)
    db.commit()
    return lead


def _notes(db, lead):
    db.expire_all()
    return db.get(OutreachLead, lead.id).notes


def test_181_days_after_close_the_second_reason_goes_and_team_lines_stay(db):
    notes = f"התקשרתי, לא ענו\n{P}: הלחם הכי טוב בעיר\n{P}\nלחזור אחרי החג"
    lead = _lead(db, "a", notes)
    result = run_purge(db, today=TODAY)
    assert _notes(db, lead) == f"התקשרתי, לא ענו\n{P}\n{P}\nלחזור אחרי החג"
    assert result.second_suggestions_erased == 1


def test_179_days_after_close_the_second_reason_stays(db):
    notes = f"{P}: הלחם הכי טוב בעיר"
    lead = _lead(db, "b", notes, changed_days_ago=179)
    run_purge(db, today=TODAY)
    assert _notes(db, lead) == notes


def test_open_lead_and_null_clock_keep_the_second_reason(db):
    notes = f"{P}: טעים"
    open_lead = _lead(db, "c", notes, status="new")
    no_clock = _lead(db, "d", notes, changed_days_ago=None)
    assert run_purge(db, today=TODAY).second_suggestions_erased == 0
    assert _notes(db, open_lead) == notes
    assert _notes(db, no_clock) == notes


def test_registered_counts_as_closed(db):
    lead = _lead(db, "e", f"{P}: טעים", status="registered")
    run_purge(db, today=TODAY)
    assert _notes(db, lead) == P


def test_a_reason_typed_on_two_lines_is_stored_on_one(client, db):
    """The erase works line by line, so a multi-line reason must not leave a
    second line behind. The writer folds whitespace before appending."""
    lead = _lead(db, "פלאפל של משה", None, status="new", changed_days_ago=None)
    r = client.post(
        "/business-suggestions",
        json={
            "name": "פלאפל של משה",
            "city": "חיפה",
            "phone": "0501234567",
            "reason": "הכי טוב\nבעיר\n\nבאמת",
        },
    )
    assert r.status_code == 201, r.text
    assert _notes(db, lead) == f"{P}: הכי טוב בעיר באמת"
