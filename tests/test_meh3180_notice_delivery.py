"""MEH-3180: a billing notice whose email bounced is not a notice.

Nobody is charged without a written notice (business terms §4 «launch»). Resend's
reports were kept, and nothing compared them with the notices, so a bounced one
looked like one that arrived.
"""

from datetime import datetime, timedelta, timezone

import pytest

from app import pricing
from app.models.billing import BusinessBilling
from app.models.billing_accounts import BillingNotice
from app.models.email_events import EmailEvent
from app.models.models import Producer
from app.services import billing_notice, billing_notice_reach, billing_track
from app.services import email as email_service
from conftest import auth_header, make_producer, make_user
from test_meh3839_resend_events import SECRET, _event, _post


@pytest.fixture
def admin(db):
    return make_user(db, role="admin", email="boss@mehamakor.co.il")


@pytest.fixture
def owner(db):
    producer = make_producer(db, name="משק הדגן")
    user = make_user(db, role="producer", email="owner@farm.co.il")
    user.producer_id = producer.id
    db.commit()
    return user


@pytest.fixture
def resend(monkeypatch):
    """The real send, up to Resend's own answer."""
    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", "whsec_x")
    monkeypatch.setattr(email_service.settings, "resend_api_key", "re_test")
    monkeypatch.setattr(
        email_service, "_call_resend", lambda *a, **k: {"id": "re_mail_1"}
    )


def _send(client, admin, owner):
    answer = client.post(
        f"/admin/producers/{owner.producer_id}/billing/notice",
        headers=auth_header(admin),
    )
    assert answer.status_code == 200, answer.text


def _report(db, kind, mail_id="re_mail_1", at=None):
    db.add(
        EmailEvent(
            svix_id=f"{kind}-{mail_id}",
            event_type=kind,
            resend_email_id=mail_id,
            created_at=at or datetime.now(timezone.utc),
        )
    )
    db.commit()


def _undelivered(client, admin):
    rows = client.get("/admin/billing/notices", headers=auth_header(admin)).json()[
        "rows"
    ]
    return {r["name"]: r["undelivered"] for r in rows}


@pytest.mark.parametrize(
    "kind, flagged",
    [
        ("email.bounced", True),
        ("email.suppressed", True),
        ("email.failed", True),
        ("email.delivered", False),
        ("email.complained", False),  # it arrived
        ("email.delivery_delayed", False),  # still on its way
    ],
)
def test_a_notice_that_did_not_arrive_is_flagged(
    client, db, admin, owner, resend, kind, flagged
):
    _send(client, admin, owner)
    assert _undelivered(client, admin) == {"משק הדגן": False}
    _report(db, kind)
    billing_notice_reach.keep_undelivered(db)
    assert _undelivered(client, admin) == {"משק הדגן": flagged}
    notice = db.query(BillingNotice).one()
    assert (notice.undelivered_at is not None) is flagged
    assert (notice.ends_on is None) is flagged
    assert (notice.sent_at is None) is flagged


def test_the_flag_outlives_the_thirty_days_of_the_report(
    client, db, admin, owner, resend
):
    _send(client, admin, owner)
    bounced_at = datetime(2027, 3, 2, 10, tzinfo=timezone.utc)
    _report(db, "email.bounced", at=bounced_at)
    assert billing_notice_reach.keep_undelivered(db) == 1
    assert billing_notice_reach.keep_undelivered(db) == 0  # once
    db.query(EmailEvent).delete()  # what retention_purge does after 30 days
    db.commit()
    assert _undelivered(client, admin) == {"משק הדגן": True}
    assert db.query(BillingNotice).one().undelivered_at == bounced_at


def test_another_email_that_bounced_flags_nothing(client, db, admin, owner, resend):
    _send(client, admin, owner)
    _report(db, "email.bounced", mail_id="re_other")
    # A notice from before the column has no id, and matches no report.
    db.query(BillingNotice).update({"resend_email_id": None})
    _report(db, "email.failed", mail_id=None)
    assert billing_notice_reach.keep_undelivered(db) == 0
    assert _undelivered(client, admin) == {"משק הדגן": False}


def test_the_newest_notice_decides_and_it_comes_first(client, db, admin, owner):
    first = datetime(2027, 3, 2, 10, tzinfo=timezone.utc)
    arrived_later = make_producer(db, name="א הגיע אחר כך")
    for producer_id, kind, days, missed in (
        (arrived_later.id, "start", 0, first),
        (arrived_later.id, "price_change", 1, None),
        (owner.producer_id, "start", 0, None),
        (owner.producer_id, "price_change", 1, first + timedelta(days=1)),
    ):
        db.add(
            BillingNotice(
                producer_id=producer_id,
                kind=kind,
                sent_at=None if missed else first + timedelta(days=days),
                ends_on=None if missed else (first + timedelta(days=60)).date(),
                price_list_version=1,
                undelivered_at=missed,
            )
        )
    db.commit()
    assert list(_undelivered(client, admin).items()) == [
        ("משק הדגן", True),
        ("א הגיע אחר כך", False),
    ]


def test_an_email_that_did_not_leave_keeps_no_id_of_the_one_before(monkeypatch):
    monkeypatch.setattr(email_service.settings, "resend_api_key", "re_test")
    monkeypatch.setattr(
        email_service, "_call_resend", lambda *a, **k: {"id": "re_mail_1"}
    )
    email_service.send_email_result(
        "a@farm.co.il", "נושא", "תוכן", kind="billing_notice"
    )
    assert email_service.last_email_id() == "re_mail_1"

    def refuse(*a, **k):
        raise RuntimeError("down")

    monkeypatch.setattr(email_service, "_call_resend", refuse)
    email_service.send_email_result(
        "a@farm.co.il", "נושא", "תוכן", kind="billing_notice"
    )
    assert email_service.last_email_id() is None


def _run_the_day(db, monkeypatch, today):
    from app.services import billing_track, capabilities

    monkeypatch.setattr(billing_notice, "is_rest_day", lambda day: False)
    for module in (billing_notice, billing_notice_reach, billing_track, capabilities):
        monkeypatch.setattr(module, "israel_today", lambda: today)
    billing_notice.run_billing_notice_job()
    db.expire_all()


def _state(db, owner):
    return (
        db.query(BusinessBilling.state)
        .filter(BusinessBilling.producer_id == owner.producer_id)
        .scalar()
    )


@pytest.mark.parametrize("came_back", [True, False])
def test_a_notice_that_came_back_never_stops_or_charges_the_business(
    client, db, admin, owner, resend, monkeypatch, came_back
):
    """Its days do not run: not told, the business stays as it was."""
    _send(client, admin, owner)
    last_day = db.query(BillingNotice).one().ends_on
    if came_back:
        _report(db, "email.bounced")
        _run_the_day(db, monkeypatch, last_day - timedelta(days=55))
    _run_the_day(db, monkeypatch, last_day + timedelta(days=1))
    assert (_state(db, owner) == "notice") is came_back
    # And no price of a later month counts from it.
    told = billing_track.lists_told(db, owner.producer_id)
    assert bool(told) is not came_back


def test_it_can_be_sent_again_and_its_days_start_then(
    client, db, admin, owner, resend, monkeypatch
):
    _send(client, admin, owner)
    # The same press again, while the first one counts, is refused.
    url = f"/admin/producers/{owner.producer_id}/billing/notice"
    assert client.post(url, headers=auth_header(admin)).status_code == 409
    _report(db, "email.bounced")
    billing_notice_reach.keep_undelivered(db)
    monkeypatch.setattr(
        email_service, "_call_resend", lambda *a, **k: {"id": "re_mail_2"}
    )
    later = billing_notice.utc_now() + timedelta(days=10)
    monkeypatch.setattr(billing_notice, "utc_now", lambda: later)
    _send(client, admin, owner)
    db.expire_all()
    notice = db.query(BillingNotice).one()
    first_day = later.astimezone(billing_notice.ISRAEL_TZ).date()
    assert (notice.ends_on - first_day).days == pricing.current_price_list().notice_days
    assert _undelivered(client, admin) == {"משק הדגן": False}
    # The old report is about the old email; the new one can come back too.
    assert billing_notice_reach.keep_undelivered(db) == 0
    _report(db, "email.bounced", mail_id="re_mail_2")
    assert billing_notice_reach.keep_undelivered(db) == 1
    assert _undelivered(client, admin) == {"משק הדגן": True}


def test_an_owner_who_approved_the_terms_was_told(client, db, admin, owner, resend):
    _send(client, admin, owner)
    last_day = db.query(BillingNotice).one().ends_on
    producer = db.get(Producer, owner.producer_id)
    version = db.query(BillingNotice).one().price_list_version
    billing_notice.record_choice(db, producer, "commission", version, owner.id)
    _report(db, "email.bounced")
    assert billing_notice_reach.keep_undelivered(db) == 1
    assert db.query(BillingNotice).one().ends_on == last_day


def test_a_notice_that_already_ran_out_is_flagged_and_not_reopened(
    client, db, admin, owner, resend, monkeypatch
):
    _send(client, admin, owner)
    last_day = db.query(BillingNotice).one().ends_on
    _report(db, "email.bounced")
    monkeypatch.setattr(
        billing_notice_reach, "israel_today", lambda: last_day + timedelta(days=1)
    )
    billing_notice_reach.keep_undelivered(db)
    notice = db.query(BillingNotice).one()
    assert (notice.ends_on, notice.undelivered_at is None) == (last_day, False)


@pytest.mark.parametrize("days, sent", [(6, False), (8, True)])
def test_a_notice_of_the_daily_run_waits_a_week_before_it_tries_again(
    db, owner, resend, days, sent
):
    came_back = datetime(2027, 6, 1, 10, tzinfo=timezone.utc)
    db.add(
        BillingNotice(
            producer_id=owner.producer_id,
            producer_ref=owner.producer_id,
            kind="price_change",
            about="2",
            price_list_version=2,
            undelivered_at=came_back,
        )
    )
    db.commit()
    letter = billing_notice._Letter(
        "price_change",
        "נושא",
        "תוכן",
        came_back.date() + timedelta(days=90),
        2,
        came_back + timedelta(days=days),
        "2",
    )
    producer = db.get(Producer, owner.producer_id)
    if not sent:
        with pytest.raises(billing_notice.AlreadySent):
            billing_notice._send_letter(db, producer, owner, letter)
        return
    notice = billing_notice._send_letter(db, producer, owner, letter)
    assert (notice.ends_on, notice.undelivered_at) == (letter.ends_on, None)


def test_the_daily_run_keeps_what_did_not_arrive(db, owner, monkeypatch):
    from datetime import date

    db.add(
        BillingNotice(
            producer_id=owner.producer_id,
            producer_ref=owner.producer_id,
            kind="start",
            sent_at=datetime(2027, 3, 2, 10, tzinfo=timezone.utc),
            ends_on=date(2027, 5, 1),
            price_list_version=1,
            resend_email_id="re_mail_1",
        )
    )
    _report(db, "email.bounced")
    monkeypatch.setattr(billing_notice, "is_rest_day", lambda day: False)
    billing_notice.run_billing_notice_job()
    db.expire_all()
    assert db.query(BillingNotice).one().undelivered_at is not None


def test_the_report_takes_the_notice_back_when_it_comes_in(
    client, db, admin, owner, resend, monkeypatch
):
    """Not only on the next morning: until then the admin would see it as sent."""
    monkeypatch.setattr(email_service.settings, "resend_webhook_secret", SECRET)
    _send(client, admin, owner)
    body = _event(
        "email.bounced",
        to=owner.email,
        email_id="re_mail_1",
        tags={"kind": billing_notice.KIND_NOTICE},
    )
    assert _post(client, body).status_code == 200
    db.expire_all()
    assert db.query(BillingNotice).one().ends_on is None
    assert _undelivered(client, admin) == {"משק הדגן": True}
