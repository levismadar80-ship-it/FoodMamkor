"""
Module:   test_meh2638_suggester_email_retention
Purpose:  MEH-2638 (Sapir 03/11): a suggester's name, email and reason are
          erased 180 days after the lead reaches declined or registered.
          The clock is outreach_leads.status_changed_at, which moves only
          when the status really changes; updated_at moves on every edit.
Touches:  The test DB (outreach_leads) via run_purge, PATCH
          /admin/outreach/{id} and the revision's own BACKFILL_SQL.
History:  MEH-2638 (creation, 09/12/2026).
"""

import importlib.util
from datetime import UTC, date, datetime, time, timedelta, timezone
from pathlib import Path

from sqlalchemy import text

from conftest import auth_header, make_user

from app.models.models import OutreachLead
from app.services.outreach_lead_registration import mark_lead_registered
from app.services.retention_purge import run_purge
from app.utils.clock import ISRAEL_TZ

# A fixed Israel "today" so the window edge is exact at any hour the suite runs
# (testing.md «Clock-dependent tests»).
TODAY = date(2026, 12, 9)

REVISION = (
    Path(__file__).resolve().parents[1]
    / "backend/alembic/versions/20261209_2200_5c7e9a1b3d24_meh2638_lead_status_changed_at.py"
)


def _israel_noon_utc(days_ago: int) -> datetime:
    """Aware UTC for 12:00 Israel time, `days_ago` Israel days before TODAY."""
    local = datetime.combine(
        TODAY - timedelta(days=days_ago), time(12), tzinfo=ISRAEL_TZ
    )
    return local.astimezone(timezone.utc)


def _lead(db, name, *, status="declined", changed_days_ago=None, **kw):
    fields = dict(
        name=name,
        city="חיפה",
        source="community",
        status=status,
        suggested_by_name="ממליצה",
        suggested_by_email=f"{name}@example.com",
        suggester_wants_update=True,
        suggestion_reason="אוכל מצוין",
        status_changed_at=(
            _israel_noon_utc(changed_days_ago) if changed_days_ago is not None else None
        ),
    )
    fields.update(kw)
    lead = OutreachLead(**fields)
    db.add(lead)
    db.commit()
    return lead


def _reload(db, lead):
    db.expire_all()
    return db.get(OutreachLead, lead.id)


def test_181_days_after_decline_the_suggester_is_erased_and_the_lead_kept(db):
    lead = _lead(
        db, "old", changed_days_ago=181, suggester_thanked_at=datetime(2026, 5, 1, tzinfo=UTC)
    )
    result = run_purge(db, today=TODAY)
    got = _reload(db, lead)
    assert result.suggesters_erased == 1
    assert (got.suggested_by_email, got.suggested_by_name, got.suggestion_reason) == (
        None,
        None,
        None,
    )
    # The lead and the non-personal bookkeeping stay.
    assert got.name == "old" and got.status == "declined"
    assert got.suggester_thanked_at == datetime(2026, 5, 1, tzinfo=UTC)


def test_179_and_180_days_after_decline_the_suggester_stays(db):
    a = _lead(db, "d179", changed_days_ago=179)
    b = _lead(db, "d180", changed_days_ago=180)
    assert run_purge(db, today=TODAY).suggesters_erased == 0
    assert _reload(db, a).suggested_by_email == "d179@example.com"
    assert _reload(db, b).suggested_by_email == "d180@example.com"


def test_registered_counts_like_declined(db):
    lead = _lead(db, "reg", status="registered", changed_days_ago=200)
    run_purge(db, today=TODAY)
    assert _reload(db, lead).suggested_by_email is None


def test_an_open_lead_keeps_its_suggester_however_old(db):
    leads = [
        _lead(db, s, status=s, changed_days_ago=400)
        for s in ("new", "contacted", "replied")
    ]
    assert run_purge(db, today=TODAY).suggesters_erased == 0
    assert all(_reload(db, x).suggested_by_email for x in leads)


def test_a_lead_with_no_recorded_move_is_never_erased(db):
    lead = _lead(db, "nul", changed_days_ago=None, created_at=datetime(2025, 1, 1, tzinfo=UTC))
    run_purge(db, today=TODAY)
    assert _reload(db, lead).suggested_by_email == "nul@example.com"


def test_declined_long_ago_and_edited_yesterday_is_still_erased(db, client):
    """The cell that separates status_changed_at from updated_at: an edit of
    another field yesterday must not restart the 180 days."""
    lead = _lead(db, "edited", changed_days_ago=181)
    admin = make_user(db, role="admin")
    r = client.patch(
        f"/admin/outreach/{lead.id}",
        json={"phone": "0501234567"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200
    # Re-sending the same status is not a move either.
    r = client.patch(
        f"/admin/outreach/{lead.id}",
        json={"status": "declined"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200
    run_purge(db, today=TODAY)
    assert _reload(db, lead).suggested_by_email is None


def test_a_real_status_change_stamps_the_clock(db, client):
    lead = _lead(db, "moving", status="contacted", changed_days_ago=None)
    admin = make_user(db, role="admin")
    r = client.patch(
        f"/admin/outreach/{lead.id}",
        json={"status": "declined"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200
    got = _reload(db, lead)
    assert got.status_changed_at is not None
    assert abs(got.status_changed_at - got.updated_at) < timedelta(seconds=5)


def test_registration_through_the_prefill_link_stamps_the_clock(db):
    lead = _lead(
        db,
        "viaLink",
        status="contacted",
        prefill_token="t" * 40,
        prefill_token_expires_at=datetime(2099, 1, 1, tzinfo=UTC),
    )
    assert mark_lead_registered(db, "t" * 40) is True
    db.commit()
    got = _reload(db, lead)
    assert got.status == "registered" and got.status_changed_at is not None


def _backfill_sql():
    spec = importlib.util.spec_from_file_location("meh2638_rev", REVISION)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.BACKFILL_SQL


def test_the_revision_stamps_every_terminal_lead_and_no_open_one(db):
    term = _lead(db, "term")
    bare = _lead(
        db,
        "bare",
        suggested_by_email=None,
        suggested_by_name=None,
        suggestion_reason=None,
    )
    open_ = _lead(db, "open", status="replied")
    db.execute(text(_backfill_sql()))
    db.commit()
    assert _reload(db, term).status_changed_at is not None
    assert _reload(db, bare).status_changed_at is not None
    assert _reload(db, open_).status_changed_at is None


def test_a_declined_lead_the_business_asks_about_again_keeps_its_clock(
    db, client, monkeypatch
):
    """The business asks for its own page (routers/business_suggestions.py). The
    form is open to anyone, so the lead stays declined until the admin decides
    (MEH-4900), and the status clock does not start again."""
    import app.routers.business_suggestions as bs

    monkeypatch.setattr(
        bs, "notify_admin_new_business_suggestion", lambda *a, **k: None
    )
    lead = _lead(db, "reopen", changed_days_ago=181, phone="0501112233")
    r = client.post(
        "/business-suggestions",
        json={
            "name": "reopen",
            "city": "חיפה",
            "phone": "0501112233",
            "own_business": True,
        },
    )
    assert r.status_code == 201, r.text
    got = _reload(db, lead)
    assert got.source == "self_request"  # the request was recorded
    assert got.status == "declined"
    assert got.status_changed_at < _israel_noon_utc(180)
