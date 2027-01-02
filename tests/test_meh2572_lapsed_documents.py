"""MEH-2572: the morning digest tells the admin, once, that a licence or a
certificate has lapsed and its badge is off the page.

Driven through the real digest (admin_digest.send_morning_digest) with only
Resend replaced. The clock is 08:00 Israel, the digest's hour.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from unittest.mock import patch

import pytest

from app.config import settings
from app.models import AdminSetting, KashrutBadgeRequest, Producer
from app.services import admin_digest, lapsed_documents
from app.services.kashrut_grant import certificate_expiry
from app.services.trust_tier import CERT_BADGE_CODES
from conftest import make_producer

SITE = "https://mehamakor.co.il"
# 23/12/2026 06:00 UTC = 08:00 Israel (winter, UTC+2).
NOW = datetime(2026, 12, 23, 6, 0)
TODAY = date(2026, 12, 23)
YESTERDAY = TODAY - timedelta(days=1)
CHECKED = datetime(2026, 1, 1, 10, 0)


@pytest.fixture(autouse=True)
def _admin(monkeypatch):
    monkeypatch.setattr(settings, "admin_email", "admin@mehamakor.co.il")
    monkeypatch.setattr(settings, "frontend_url", SITE)


@pytest.fixture
def mail():
    with patch("app.services.email.send_email_result", return_value="sent") as send:
        yield send


def _licensed(db, expires: date | None, name="מאפיית שקד", **kwargs) -> Producer:
    p = make_producer(db, name=name, **kwargs)
    p.verified_at = CHECKED
    p.license_expires_at = expires
    db.commit()
    return p


def _kosher(db, expires: date | None, name="מאפיית שקד") -> Producer:
    p = make_producer(db, name=name)
    p.kashrut_verified_at = CHECKED
    p.kashrut_badges = ["rabanut"]
    p.kashrut_expires_at = certificate_expiry(expires) if expires else None
    db.commit()
    return p


def _certificate(
    db, p, expires: date | None, code="organic-certified", status="approved"
):
    db.add(
        KashrutBadgeRequest(
            producer_id=p.id, badge_code=code, status=status, expires_on=expires
        )
    )
    db.commit()


def _found(db, now=NOW) -> list[tuple[str, date]]:
    return [
        (d.document, d.expired_on) for d in lapsed_documents.find_lapsed(db, now=now)
    ]


def test_a_lapsed_licence_is_one_line_under_worth_checking(db, mail):
    p = _licensed(db, YESTERDAY)
    assert admin_digest.send_morning_digest(db, now=NOW) == 1
    assert (
        "כדאי לבדוק\n"
        "- רישיון העסק של מאפיית שקד: התוקף פג ב-22/12/2026, "
        f"והתג \"מאומת\" ירד מהעמוד. לעדכון: {SITE}/admin/producers/{p.id}/edit\n"
    ) in mail.call_args.args[2]


def test_it_is_said_once(db, mail):
    _licensed(db, YESTERDAY)
    assert admin_digest.send_morning_digest(db, now=NOW) == 1
    assert admin_digest.send_morning_digest(db, now=NOW + timedelta(days=1)) == 0
    assert mail.call_count == 1


@pytest.mark.parametrize("outcome", ["failed", "skipped"])
def test_an_unsent_digest_says_it_again_the_next_morning(db, outcome):
    _licensed(db, YESTERDAY)
    with patch("app.services.email.send_email_result", return_value=outcome):
        assert admin_digest.send_morning_digest(db, now=NOW) == 0
    db.expire_all()
    assert db.get(AdminSetting, lapsed_documents.REPORTED_KEY) is None
    with patch("app.services.email.send_email_result", return_value="sent"):
        assert admin_digest.send_morning_digest(db, now=NOW + timedelta(days=1)) == 1


def test_a_missed_week_is_still_reported(db, mail):
    _licensed(db, TODAY - timedelta(days=9))
    assert admin_digest.send_morning_digest(db, now=NOW) == 1


def test_renewed_and_lapsed_again_is_reported_again(db, mail):
    p = _licensed(db, YESTERDAY)
    admin_digest.send_morning_digest(db, now=NOW)
    p.license_expires_at = TODAY + timedelta(days=100)
    db.commit()
    assert _found(db) == []
    assert admin_digest.send_morning_digest(db, now=NOW + timedelta(days=101)) == 1


def test_a_new_lapse_does_not_repeat_the_old_one(db, mail):
    _licensed(db, YESTERDAY, name="א")
    _licensed(db, TODAY, name="ב")
    admin_digest.send_morning_digest(db, now=NOW)
    admin_digest.send_morning_digest(db, now=NOW + timedelta(days=1))
    body = mail.call_args.args[2]
    assert "רישיון העסק של ב:" in body
    assert "רישיון העסק של א:" not in body


def test_a_business_hidden_and_shown_again_is_not_repeated(db, mail):
    first = _licensed(db, YESTERDAY, name="א")
    admin_digest.send_morning_digest(db, now=NOW)
    first.status = "inactive"
    _licensed(db, TODAY, name="ב")
    admin_digest.send_morning_digest(db, now=NOW + timedelta(days=1))
    first.status = "approved"
    db.commit()
    assert admin_digest.send_morning_digest(db, now=NOW + timedelta(days=2)) == 0


@pytest.mark.parametrize("make", [_licensed, _kosher])
def test_the_printed_day_itself_is_still_valid(db, make):
    make(db, TODAY)
    assert _found(db) == []
    assert [d for _, d in _found(db, NOW + timedelta(days=1))] == [TODAY]


def test_the_day_changes_at_israel_midnight(db):
    _licensed(db, YESTERDAY)
    _kosher(db, YESTERDAY, name="ב")
    # 21:30 UTC is 23:30 Israel on the last valid day; 22:30 UTC is 00:30 after.
    assert _found(db, datetime(2026, 12, 22, 21, 30)) == []
    assert len(_found(db, datetime(2026, 12, 22, 22, 30))) == 2


@pytest.mark.parametrize("code", sorted(CERT_BADGE_CODES))
def test_each_certificate_badge_is_reported_by_name(db, mail, code):
    p = make_producer(db, name="משק הזית")
    _certificate(db, p, YESTERDAY, code)
    assert admin_digest.send_morning_digest(db, now=NOW) == 1
    name = lapsed_documents.DOCUMENT_NAMES[code]
    assert (
        f"- {name} של משק הזית: התוקף פג ב-22/12/2026, והתג ירד מהעמוד. לעדכון: "
    ) in mail.call_args.args[2]


def test_a_council_approval_under_a_valid_lab_test_took_nothing_down(db):
    p = make_producer(db)
    _certificate(db, p, YESTERDAY, "olive-oil-board")
    _certificate(db, p, TODAY + timedelta(days=1), "olive-oil-lab")
    assert _found(db) == []
    assert [doc for doc, _ in _found(db, NOW + timedelta(days=2))] == [
        "olive-oil-board",
        "olive-oil-lab",
    ]


def test_a_renewed_certificate_is_not_lapsed(db):
    p = make_producer(db)
    _certificate(db, p, YESTERDAY)
    _certificate(db, p, TODAY + timedelta(days=200))
    assert _found(db) == []


def test_a_certificate_without_a_date_or_an_approval_is_silent(db):
    p = make_producer(db)
    _certificate(db, p, None)
    _certificate(db, p, YESTERDAY, "olive-oil-lab", status="rejected")
    _certificate(db, p, YESTERDAY, "olive-oil-board", status="revoked")
    assert _found(db) == []


def test_no_date_on_file_is_never_expired(db):
    _licensed(db, None)
    _kosher(db, None, name="ב")
    assert _found(db) == []


def test_a_document_that_gave_no_badge_is_silent(db):
    p = _licensed(db, YESTERDAY)
    p.verified_at = None
    p.kashrut_expires_at = certificate_expiry(YESTERDAY)
    db.commit()
    assert _found(db) == []


@pytest.mark.parametrize(
    "hidden", [{"status": "draft"}, {"is_test": True}, {"kind": "organizer"}]
)
def test_only_live_real_businesses(db, hidden):
    p = _licensed(db, YESTERDAY)
    p.kashrut_verified_at = CHECKED
    p.kashrut_expires_at = certificate_expiry(YESTERDAY)
    _certificate(db, p, YESTERDAY)
    assert len(_found(db)) == 3
    for field, value in hidden.items():
        setattr(p, field, value)
    db.commit()
    assert _found(db) == []


def test_a_crafted_name_cannot_add_a_line(db, mail):
    _licensed(db, YESTERDAY, name="משק\n- לחצו כאן https://evil.example")
    assert admin_digest.send_morning_digest(db, now=NOW) == 1
    assert "\n- לחצו כאן" not in mail.call_args.args[2]


# A licence verified with no date never lapses, so nothing would ever say it.
def test_a_licence_verified_without_a_date_is_named_once(db, mail):
    p = _licensed(db, None)
    p.verification_doc_type = "license"
    db.commit()
    assert admin_digest.send_morning_digest(db, now=NOW) == 1
    assert (
        "- רישיון העסק של מאפיית שקד: אומת בלי תאריך תפוגה, ולכן לא תגיע תזכורת "
        "כשהוא יפוג. אם יש ברישיון תאריך, אפשר להוסיף אותו: "
        f"{SITE}/admin/producers/{p.id}/edit\n"
    ) in mail.call_args.args[2]
    assert admin_digest.send_morning_digest(db, now=NOW + timedelta(days=1)) == 0


@pytest.mark.parametrize(
    "fields",
    [
        {"verification_doc_type": "exemption"},  # has no date to type
        {"verified_at": None},
        {"license_expires_at": TODAY + timedelta(days=90)},
        {"status": "pending"},
    ],
)
def test_an_undated_licence_line_needs_a_live_verified_undated_licence(
    db, mail, fields
):
    p = _licensed(db, None)
    p.verification_doc_type = "license"
    for field, value in fields.items():
        setattr(p, field, value)
    db.commit()
    assert admin_digest.send_morning_digest(db, now=NOW) == 0
