"""
Module:   test_meh2303_retention_purge
Purpose:  MEH-2079 chunk C (MEH-2303) — the daily retention purge: raw views
          and clicks past 90 days that the roll-up already owns, alert_log
          rows past 30 days, and the owner's totals unchanged across a purge.
Touches:  The test DB via `db` and the owner dashboard endpoint via `client`.
Does NOT: re-test the roll-up itself (tests/test_meh2283_analytics_rollup.py).
Related:  backend/app/services/retention_purge.py;
          backend/app/startup.py::_run_retention_purge_job.
History:  MEH-2303 (creation, 22/10); MEH-4841 (people with no account).

WHAT DISCRIMINATES WHAT
-----------------------
`test_an_unrolled_day_is_kept_even_past_retention` is the construction for the
watermark guard: D[91] is past retention but above the watermark, so a purge
that only checked age would delete it. The 89/90/91 cases pin the window edge,
and the alert-log 29/31 cases pin the 30-day window.
"""

from __future__ import annotations

import inspect
import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from conftest import auth_header, make_producer, make_user

from app.models.models import (
    AlertLog,
    ContactClick,
    InboundMessage,
    OutreachLead,
    ProducerAnalyticsDaily,
    ProducerPageView,
    ProducerWhatsAppClick,
)
from app.models.producer_staff import ProducerStaff
from app.models.product_order_notes import ProducerCustomerNote
from app.models.product_order_repeats import ProductOrderRepeat
from app.models.product_orders import (
    ProductOrder,
    ProductOrderEvent,
    ProductOrderItem,
)
from app.routers.business_suggestions import _update_existing_for_own_request
from app.schemas.schemas import BusinessSuggestionCreate
from app.services import retention_messages, retention_purge
from app.services.analytics import israel_day_of
from app.services.analytics_rollup import rollup_watermark, run_rollup
from app.services.retention_purge import run_purge
from app.services.product_order_state import DELETED_BUYER_NAME
from app.services.user_phone_verify import is_opted_out
from app.utils.clock import ISRAEL_TZ

ANCHOR = date(2026, 9, 6)
D = {n: ANCHOR - timedelta(days=n) for n in range(130)}  # D[1] = yesterday
NOW = datetime(2026, 9, 6, 10, 0, tzinfo=timezone.utc)  # for the alert-log window


def _utc(day: date, hour: int = 12) -> datetime:
    local = datetime.combine(day, datetime.min.time(), tzinfo=ISRAEL_TZ).replace(
        hour=hour
    )
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def _view(db, pid, ip, day, *, referrer=None):
    db.add(
        ProducerPageView(
            producer_id=pid, viewer_ip_hash=ip, referrer=referrer, created_at=_utc(day)
        )
    )


def _click(db, pid, day):
    db.add(ProducerWhatsAppClick(producer_id=pid, clicked_at=_utc(day)))


def _view_days(db):
    return sorted(
        d for (d,) in db.query(israel_day_of(ProducerPageView.created_at)).all()
    )


def _click_days(db):
    return sorted(
        d for (d,) in db.query(israel_day_of(ProducerWhatsAppClick.clicked_at)).all()
    )


def test_deletes_rolled_days_past_retention_and_keeps_the_window_edge(db):
    p = make_producer(db)
    for n in (91, 90, 89, 1):
        _view(db, p.id, f"{n:064d}", D[n])
    for n in (91, 89):
        _click(db, p.id, D[n])
    db.commit()
    run_rollup(db, today=ANCHOR)
    assert rollup_watermark(db) == D[1]  # CONTROL: every seeded day is owned

    result = run_purge(db, today=ANCHOR, now=NOW)

    assert result.raw_boundary_day == D[90]
    assert (result.views_deleted, result.clicks_deleted) == (1, 1)
    assert _view_days(db) == [D[90], D[89], D[1]]
    assert _click_days(db) == [D[89]]


def test_an_unrolled_day_is_kept_even_past_retention(db):
    p = make_producer(db)
    for n in (95, 91):
        _view(db, p.id, f"{n:064d}", D[n])
        _click(db, p.id, D[n])
    # The aggregate owns everything up to D[93] only — D[91] was never rolled.
    db.add(ProducerAnalyticsDaily(producer_id=p.id, day=D[93]))
    db.commit()

    result = run_purge(db, today=ANCHOR, now=NOW)

    assert result.raw_boundary_day == D[92]
    assert (result.views_deleted, result.clicks_deleted) == (1, 1)
    assert _view_days(db) == [D[91]]
    assert _click_days(db) == [D[91]]


def test_nothing_raw_is_deleted_before_any_roll_up(db):
    p = make_producer(db)
    _view(db, p.id, "a" * 64, D[120])
    _click(db, p.id, D[120])
    db.commit()

    result = run_purge(db, today=ANCHOR, now=NOW)

    assert result.raw_boundary_day is None
    assert (result.views_deleted, result.clicks_deleted) == (0, 0)
    assert db.query(ProducerPageView).count() == 1
    assert db.query(ProducerWhatsAppClick).count() == 1


def test_alert_log_keeps_30_days(db):
    p = make_producer(db)
    user = make_user(db, email="alerts@example.com")
    for days_ago in (29, 31):
        db.add(
            AlertLog(
                user_id=user.id,
                producer_id=p.id,
                channel="push",
                alert_type="new_product",
                sent_at=NOW - timedelta(days=days_ago),
            )
        )
    db.commit()

    result = run_purge(db, today=ANCHOR, now=NOW)

    assert result.alerts_deleted == 1
    (kept,) = db.query(AlertLog.sent_at).all()
    assert kept[0] == NOW - timedelta(days=29)


def test_a_second_run_deletes_nothing_more(db):
    p = make_producer(db)
    for n in (100, 1):
        _view(db, p.id, f"{n:064d}", D[n])
    db.commit()
    run_rollup(db, today=ANCHOR)

    first = run_purge(db, today=ANCHOR, now=NOW)
    second = run_purge(db, today=ANCHOR, now=NOW)

    assert first.views_deleted == 1
    assert (second.views_deleted, second.clicks_deleted, second.alerts_deleted) == (
        0,
        0,
        0,
    )


def test_the_owners_totals_do_not_move_across_a_purge(client, db):
    p = make_producer(db)
    user = make_user(db, email="purge-owner@example.com", role="producer")
    user.producer_id = p.id
    db.commit()
    _view(db, p.id, "a" * 64, D[100])
    _view(db, p.id, "b" * 64, D[100], referrer="search")
    _view(db, p.id, "a" * 64, D[95])
    _view(db, p.id, "c" * 64, D[5])
    _click(db, p.id, D[100])
    _click(db, p.id, D[3])
    db.commit()
    run_rollup(db, today=ANCHOR)

    def totals():
        body = client.get("/producers/me/analytics", headers=auth_header(user)).json()
        return (
            body["profile_views"]["total"],
            body["search_appearances"]["total"],
            body["whatsapp_clicks"]["total"],
        )

    before = totals()
    assert before == (4, 1, 2)  # CONTROL: the seed is what the numbers read

    result = run_purge(db, today=ANCHOR, now=NOW)

    assert (result.views_deleted, result.clicks_deleted) == (3, 1)
    assert totals() == before, "the owner's numbers must not move"


def _contact(db, pid, uid, day):
    db.add(
        ContactClick(
            producer_id=pid,
            user_id=uid,
            method="phone",
            ip_hash="f" * 64,
            clicked_at=_utc(day),
        )
    )


def test_contact_clicks_past_retention_lose_ip_hash_and_user_id(db):
    # MEH-3244: anonymised, not deleted — the table has no aggregate column,
    # so deleting rows would shrink the owner's all-time contact count.
    # No roll-up has run: anonymising loses no count, so it needs no watermark.
    p = make_producer(db)
    user = make_user(db, email="contact-purge@example.com")
    for n in (91, 90, 1):
        _contact(db, p.id, user.id, D[n])
    db.commit()

    result = run_purge(db, today=ANCHOR, now=NOW)

    assert result.contact_clicks_anonymized == 1
    rows = sorted(
        db.query(
            israel_day_of(ContactClick.clicked_at),
            ContactClick.ip_hash,
            ContactClick.user_id,
        ).all()
    )
    assert len(rows) == 3, "no contact-click row is deleted"
    assert rows[0] == (D[91], None, None)
    assert rows[1] == (D[90], "f" * 64, user.id), "the window edge is kept as-is"
    assert rows[2] == (D[1], "f" * 64, user.id)

    again = run_purge(db, today=ANCHOR, now=NOW)
    assert again.contact_clicks_anonymized == 0


def test_contact_click_total_does_not_move_across_a_purge(client, db):
    p = make_producer(db)
    owner = make_user(db, email="contact-owner@example.com", role="producer")
    owner.producer_id = p.id
    db.commit()
    _contact(db, p.id, None, D[100])
    _contact(db, p.id, None, D[2])
    db.commit()

    def total():
        body = client.get("/producers/me/analytics", headers=auth_header(owner)).json()
        return body["contact_clicks"]["total"]

    assert total() == 2  # CONTROL
    assert run_purge(db, today=ANCHOR, now=NOW).contact_clicks_anonymized == 1
    assert total() == 2, "the owner's contact total must not move"


def test_scheduler_registration_and_crash_isolation(monkeypatch, db):
    from apscheduler.triggers.cron import CronTrigger

    from app import startup

    src = inspect.getsource(startup)
    assert "meh_2303_retention_purge_daily" in src
    # MEH-3155: the trigger is built from a shared crontab constant now, so
    # assert the REGISTERED trigger fires when CronTrigger(hour=2, minute=30)
    # did, instead of grepping the source for one spelling of it.
    _assert_registered_fires_like(
        startup,
        "meh_2303_retention_purge_daily",
        CronTrigger(hour=2, minute=30, timezone="UTC"),
    )

    captured: list[str] = []

    def boom(_db):
        raise RuntimeError("synthetic purge failure")

    class _NonClosing:
        def __init__(self, real):
            self._real = real

        def __getattr__(self, name):
            if name == "close":
                return lambda: None
            return getattr(self._real, name)

    monkeypatch.setattr(retention_purge, "run_purge", boom)
    monkeypatch.setattr(
        startup, "capture_background_exception", lambda exc, task: captured.append(task)
    )
    monkeypatch.setattr("app.database.SessionLocal", lambda: _NonClosing(db))
    startup._run_retention_purge_job()  # must not raise
    assert captured == ["retention_purge"]


def _assert_registered_fires_like(startup, job_id, expected):
    from datetime import datetime, timezone

    from apscheduler.schedulers.background import BackgroundScheduler

    sched = BackgroundScheduler(timezone="UTC")
    startup.register_scheduler_jobs(sched)  # never started
    trig = sched.get_job(job_id).trigger
    t = datetime(2026, 3, 26, 23, 0, tzinfo=timezone.utc)  # spans the DST switch
    for _ in range(5):
        got, want = (
            trig.get_next_fire_time(None, t),
            expected.get_next_fire_time(None, t),
        )
        assert got == want, (job_id, got, want)
        t = got


# ── MEH-4841: people and businesses with no account ──────────────────────────


def _guest_order(db, shop, *, closed_days_ago=None, **over):
    """An order as the site stores one. `closed_days_ago=None` = still open."""
    start = NOW - timedelta(days=(closed_days_ago or 0) + 1)
    fields = {
        "producer_id": shop.id,
        "customer_name": "דנה כהן",
        "customer_phone": "972501234567",
        "fulfilment": "delivery",
        "delivery_city": "חיפה",
        "delivery_address": "הגפן 3",
        "note": "בלי אגוזים",
        "owner_note": "אלרגית",
        "status_token_hash": uuid.uuid4().hex * 2,
        "pickup_code": "1234",
        "slot_start": start,
        "slot_end": start + timedelta(hours=2),
        "estimated_total_agorot": 8000,
        "status": "pending" if closed_days_ago is None else "handed",
        "closed_at": None
        if closed_days_ago is None
        else NOW - timedelta(days=closed_days_ago),
        **over,
    }
    order = ProductOrder(**fields)
    order.items.append(
        ProductOrderItem(name="חלה", qty=2, unit_price_agorot=4000, note="בלי שומשום")
    )
    db.add(order)
    db.commit()
    return order


def _customer_note(db, shop, phone="972501234567"):
    db.add(ProducerCustomerNote(producer_id=shop.id, phone=phone, note="אלרגית"))
    db.commit()


def test_an_old_guest_order_loses_the_person_and_keeps_the_sale(db):
    order = _guest_order(
        db,
        make_producer(db),
        closed_days_ago=731,
        proposal_note="דנה, אפשר בחמישי?",
        idempotency_key="k" * 32,
        inspiration_image_url="https://images.example.com/a.webp",
    )
    for actor, note in (
        ("customer", "דנה: כבר לא צריך"),
        ("business", "דנה ביקשה לבטל"),
        ("system", "expired"),
    ):
        order.events.append(
            ProductOrderEvent(to_status="cancelled", actor=actor, note=note)
        )
    db.commit()

    result = run_purge(db, today=ANCHOR, now=NOW)

    db.expire_all()
    assert result.guest_orders_erased == 1
    assert {e.actor: e.note for e in order.events} == {
        "customer": None,
        "business": None,
        "system": "expired",
    }
    assert (order.customer_name, order.customer_phone) == (DELETED_BUYER_NAME, "")
    for column in (
        "delivery_address",
        "note",
        "owner_note",
        "status_token_hash",
        "pickup_code",
        "proposal_note",
        "idempotency_key",
        "inspiration_image_url",
    ):
        assert getattr(order, column) is None, column
    [line] = order.items
    assert (line.name, line.qty, line.note) == ("חלה", 2, None)
    assert (order.status, order.estimated_total_agorot) == ("handed", 8000)
    # The second night finds nothing: an erased order is not taken again.
    assert run_purge(db, today=ANCHOR, now=NOW).guest_orders_erased == 0


def test_a_recent_an_open_and_an_account_order_keep_their_details(db):
    shop = make_producer(db)
    user = make_user(db)
    kept = [
        _guest_order(db, shop, closed_days_ago=729),
        _guest_order(db, shop, created_at=NOW - timedelta(days=900)),
        _guest_order(db, shop, closed_days_ago=800, user_id=user.id),
    ]

    result = run_purge(db, today=ANCHOR, now=NOW)

    db.expire_all()
    assert result.guest_orders_erased == 0
    assert {o.customer_phone for o in kept} == {"972501234567"}


def test_a_gift_forgets_its_recipient_a_month_after_the_order_closed(db):
    """MEH-4876: nobody has to ask, and the buyer's own details stay."""
    shop = make_producer(db)
    user = make_user(db)
    gift = {
        "gift_recipient_name": "נועה",
        "gift_recipient_phone": "972529876543",
        "gift_message": "מזל טוב",
        "user_id": user.id,
    }
    old = _guest_order(db, shop, closed_days_ago=31, **gift)
    recent = _guest_order(db, shop, closed_days_ago=29, **gift)
    future = {"slot_start": NOW, "slot_end": NOW + timedelta(hours=2)}
    still_open = _guest_order(db, shop, **gift, **future)
    past = {
        "slot_start": NOW - timedelta(days=32),
        "slot_end": NOW - timedelta(days=31),
    }
    # The business never closed it.
    forgotten = _guest_order(db, shop, status="confirmed", **past, **gift)
    plain = _guest_order(db, shop, closed_days_ago=31, user_id=user.id)

    assert run_purge(db, today=ANCHOR, now=NOW).gift_recipients_erased == 2

    db.expire_all()
    for column in (
        "gift_recipient_name",
        "gift_recipient_phone",
        "gift_message",
        "delivery_address",
    ):
        assert getattr(old, column) is getattr(forgotten, column) is None, column
        assert getattr(recent, column) and getattr(still_open, column), column
    assert old.customer_phone == "972501234567"
    assert plain.delivery_address
    assert run_purge(db, today=ANCHOR, now=NOW).gift_recipients_erased == 0


def test_more_old_guest_orders_than_one_batch_are_all_erased(db, monkeypatch):
    monkeypatch.setattr(retention_purge, "ORDER_BATCH_SIZE", 2)
    shop = make_producer(db)
    for n in range(5):
        _guest_order(db, shop, closed_days_ago=740 + n)
    assert run_purge(db, today=ANCHOR, now=NOW).guest_orders_erased == 5


def test_the_note_on_a_customer_goes_with_the_last_order_that_names_her(db):
    left, returns = make_producer(db), make_producer(db)
    for shop in (left, returns):
        _guest_order(db, shop, closed_days_ago=731)
        _customer_note(db, shop)
    _guest_order(db, returns, closed_days_ago=10)  # she still buys there
    _customer_note(db, left, phone="972507654321")  # someone else

    run_purge(db, today=ANCHOR, now=NOW)

    notes = db.query(ProducerCustomerNote.producer_id, ProducerCustomerNote.phone)
    assert set(notes) == {
        (returns.id, "972501234567"),
        (left.id, "972507654321"),
    }


@pytest.mark.parametrize(
    "bodies, still_out",
    [
        (["היי", "הסר\n"], True),
        (["STOP"], True),
        (["הסר", "אפשר להזמין?"], False),
    ],
)
def test_a_request_to_stop_outlives_the_purge(db, bodies, still_out):
    """The row is the only record of it; one she took back must not return."""
    for n, body in enumerate(bodies):
        at = NOW - timedelta(days=500 - n)
        db.add(InboundMessage(from_phone="972501234567", body=body, received_at=at))
    db.commit()
    assert is_opted_out(db, "972501234567") is still_out

    run_purge(db, today=ANCHOR, now=NOW)

    assert is_opted_out(db, "972501234567") is still_out
    assert db.query(InboundMessage).count() == int(still_out)


def test_a_business_that_asks_again_is_not_purged_as_an_old_lead(db):
    long_ago = datetime.now(timezone.utc) - timedelta(days=900)
    lead = OutreachLead(
        name="מאפייה", status="new", created_at=long_ago, updated_at=long_ago
    )
    db.add(lead)
    db.commit()
    _update_existing_for_own_request(
        lead, BusinessSuggestionCreate.model_construct(phone=None)
    )
    db.commit()

    assert run_purge(db).leads_deleted == 0


def test_a_lead_that_never_joined_goes_two_years_after_the_last_update(db):
    old, recent = NOW - timedelta(days=731), NOW - timedelta(days=729)
    for name, status, created, updated in (
        ("new, never touched", "new", old, old),
        ("contacted long ago", "contacted", old, old),
        ("no status recorded", None, old, old),
        ("handled since", "replied", old, recent),
        ("found recently", "new", recent, recent),
        ("asked us to stop", "declined", old, old),
        ("joined", "registered", old, old),
    ):
        db.add(
            OutreachLead(
                name=name, status=status, created_at=created, updated_at=updated
            )
        )
    db.commit()

    result = run_purge(db, today=ANCHOR, now=NOW)

    assert result.leads_deleted == 3
    assert {n for (n,) in db.query(OutreachLead.name)} == {
        "handled since",
        "found recently",
        "asked us to stop",
        "joined",
    }


def _repeat(db, shop, *, stopped_days_ago=None):
    """A weekly repeat. `stopped_days_ago=None` = still active."""
    stopped = stopped_days_ago is not None
    row = ProductOrderRepeat(
        producer_id=shop.id,
        customer_name="דנה כהן",
        customer_phone="972501234567",
        fulfilment="pickup",
        items=[{"product_id": str(uuid.uuid4()), "variant_id": None, "qty": 1}],
        last_slot_start=NOW - timedelta(days=900),
        state="stopped" if stopped else "active",
        stopped_by="customer" if stopped else None,
        stopped_at=NOW - timedelta(days=stopped_days_ago) if stopped else None,
        created_at=NOW - timedelta(days=1000),
    )
    db.add(row)
    db.commit()
    return row


def test_a_repeat_stopped_two_years_ago_loses_the_person(db):
    shop = make_producer(db)
    old = _repeat(db, shop, stopped_days_ago=731)
    kept = [_repeat(db, shop, stopped_days_ago=729), _repeat(db, shop)]

    assert run_purge(db, today=ANCHOR, now=NOW).stopped_repeats_erased == 1

    db.expire_all()
    assert (old.customer_name, old.customer_phone) == (DELETED_BUYER_NAME, "")
    assert (old.state, len(old.items)) == ("stopped", 1)
    assert {(r.customer_name, r.customer_phone) for r in kept} == {
        ("דנה כהן", "972501234567")
    }
    # The second night finds nothing: an erased one is not taken again.
    assert run_purge(db, today=ANCHOR, now=NOW).stopped_repeats_erased == 0


def test_an_unanswered_staff_invitation_goes_a_year_after_it_expired(db):
    shop = make_producer(db)

    def invite(email, status, expired_days_ago):
        row = ProducerStaff(
            producer_id=shop.id,
            invited_email=email,
            status=status,
            expires_at=NOW - timedelta(days=expired_days_ago),
        )
        db.add(row)

    invite("old@example.com", "pending", 366)
    invite("recent@example.com", "pending", 364)
    invite("open@example.com", "pending", -5)
    # Who could see the orders is a record, whatever the link's age.
    invite("member@example.com", "active", 800)
    invite("left@example.com", "revoked", 800)
    db.commit()

    assert run_purge(db, today=ANCHOR, now=NOW).staff_invites_deleted == 1
    assert {email for (email,) in db.query(ProducerStaff.invited_email)} == {
        "recent@example.com",
        "open@example.com",
        "member@example.com",
        "left@example.com",
    }


def test_a_night_that_would_empty_either_table_is_held(db, monkeypatch):
    """A wrong clock makes every row look old; both ask the ceiling first."""
    monkeypatch.setattr(retention_messages, "CEILING_ROWS", 1)
    monkeypatch.setattr(retention_messages, "report_ops_alert", lambda *a: None)
    shop = make_producer(db)
    repeat = _repeat(db, shop, stopped_days_ago=900)
    db.add(
        ProducerStaff(
            producer_id=shop.id,
            invited_email="old@example.com",
            status="pending",
            expires_at=NOW - timedelta(days=900),
        )
    )
    db.commit()

    result = run_purge(db, today=ANCHOR, now=NOW)

    assert (result.stopped_repeats_erased, result.staff_invites_deleted) == (0, 0)
    db.refresh(repeat)
    assert repeat.customer_name == "דנה כהן"
    assert db.query(ProducerStaff).count() == 1
