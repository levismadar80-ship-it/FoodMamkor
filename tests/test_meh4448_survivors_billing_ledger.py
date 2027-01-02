"""MEH-4448 — kill the app/services/billing_ledger.py mutants that survived
once the mutation harness ran for real (8/12/2026).

The biggest gap: `void_item_registrations` had 58 of 60 mutants survive. The
delete routes call `cancel_item_signups` first, which already voids every
active upcoming sign-up, so the route tests never saw what the function itself
does. It is checked directly here. Log text and the equivalent mutants are
explained in backend/mutation-survivors.txt.
"""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.models.billing import BillableEvent
from app.models.models import Registration
from app.services import billing_ledger
from app.services.billing_ledger import _Booking
from app.utils.clock import israel_today
from conftest import make_producer
from test_meh3179_billing_ledger import _no_emails  # noqa: F401 — autouse fixture
from test_meh2763_registrations import _event, _experience, _owner, _signup

EVENT = "event_registration"
EXPERIENCE = "experience_registration"


def _ledger_row(db, producer, kind, source_id, *, status="counted", voided_at=None):
    row = BillableEvent(
        producer_id=producer.id,
        source_id=source_id,
        price_list_version=1,
        kind=kind,
        occurred_at=datetime.now(timezone.utc),
        quantity=1,
        base_amount_agorot=1000,
        fee_agorot=50,
        status=status,
        voided_at=voided_at,
    )
    db.add(row)
    db.commit()
    return row


def _status(db, row):
    db.expire_all()
    return db.get(BillableEvent, row.id).status


def _capture(monkeypatch):
    seen = []
    monkeypatch.setattr(
        billing_ledger,
        "capture_background_exception",
        lambda exc, **kw: seen.append((type(exc).__name__, kw.get("task"))),
    )
    return seen


def _boom():
    raise RuntimeError("clock down")


# ── shekels_to_agorot ───────────────────────────────────────────────────────


def test_half_an_agora_rounds_up_not_to_even():
    # Kills `rounding=ROUND_HALF_UP → None / default` (banker's rounding).
    assert billing_ledger.shekels_to_agorot("0.005") == 1
    assert billing_ledger.shekels_to_agorot("0.025") == 3


# ── _record ─────────────────────────────────────────────────────────────────


def _booking(producer, kind=EVENT, source_id=None, quantity=1):
    return _Booking(
        producer_id=producer.id,
        kind=kind,
        source_id=source_id or uuid4(),
        quantity=quantity,
        base_amount_agorot=1000,
    )


def test_record_writes_every_column_it_owns(db):
    # Kills producer_ref / occurred_at / created_at / status set to None or dropped.
    producer = make_producer(db)
    before = datetime.now(timezone.utc) - timedelta(seconds=5)
    billing_ledger._record(db, _booking(producer))
    db.commit()
    (row,) = db.query(BillableEvent).all()
    assert row.producer_ref == producer.id
    assert row.status == "counted"
    for at in (row.occurred_at, row.created_at):
        assert at is not None and at.tzinfo is not None and at >= before


def test_record_dedupes_on_kind_and_source_together(db, monkeypatch):
    # Kills dropping either half of the duplicate check and `== → !=`. (The
    # `query(None)` mutant is equivalent: SELECT NULL still returns a row on a
    # match; see backend/mutation-survivors.txt.) A broken check still leaves one
    # row (the unique constraint refuses the second insert), but it reports a
    # failure on every duplicate, so no failure may be reported here.
    seen = _capture(monkeypatch)
    producer = make_producer(db)
    source = uuid4()
    billing_ledger._record(db, _booking(producer, EVENT, source))
    billing_ledger._record(db, _booking(producer, EVENT, source))  # same: skipped
    billing_ledger._record(db, _booking(producer, EXPERIENCE, source))  # other kind
    billing_ledger._record(db, _booking(producer, EVENT, uuid4()))  # other source
    db.commit()
    assert db.query(BillableEvent).count() == 3
    assert seen == []


def test_a_failed_record_is_reported_with_its_task(db, monkeypatch):
    # Kills `task="billing_ledger.record"` mutated or dropped.
    seen = _capture(monkeypatch)
    monkeypatch.setattr(billing_ledger, "utc_now", _boom)
    billing_ledger._record(db, _booking(make_producer(db)))
    assert seen == [("RuntimeError", "billing_ledger.record")]


def test_an_experience_signup_is_one_booking(db):
    # Kills `quantity=1 → 2` in record_experience_registration.
    producer = make_producer(db)
    reg = SimpleNamespace(id=uuid4(), session_date=None)
    workshop = SimpleNamespace(price_per_person=120, event_date=None)
    billing_ledger.record_experience_registration(db, reg, workshop, producer.id)
    db.commit()
    assert db.query(BillableEvent).one().quantity == 1


def test_a_product_order_with_a_zero_total_counts_zero(db):
    # Kills `max(…, 0) → max(…, 1)` in record_product_order_handed.
    producer = make_producer(db)
    order = SimpleNamespace(
        source="site",
        final_total_agorot=None,
        estimated_total_agorot=0,
        producer_id=producer.id,
        id=uuid4(),
        created_at=None,
    )
    billing_ledger.record_product_order_handed(db, order)
    db.commit()
    assert db.query(BillableEvent).one().base_amount_agorot == 0


# ── count_bag_and_commit ────────────────────────────────────────────────────


def test_a_rescue_order_whose_offer_is_gone_counts_nothing_and_does_not_crash(db):
    # Kills `offer is not None → or True` and `location is not None → or True`.
    billing_ledger.count_bag_and_commit(
        db, SimpleNamespace(offer=None, qty=2, id=uuid4(), created_at=None)
    )
    no_location = SimpleNamespace(location=None, price_agorot=1000)
    billing_ledger.count_bag_and_commit(
        db, SimpleNamespace(offer=no_location, qty=2, id=uuid4(), created_at=None)
    )
    assert db.query(BillableEvent).count() == 0


@pytest.mark.parametrize(
    ("qty", "price", "want_qty", "want_base"),
    [(None, 1000, 1, 1000), (1, 1000, 1, 1000), (3, None, 3, 0), (2, 0, 2, 0)],
)
def test_a_rescue_order_counts_its_bags_and_value(db, qty, price, want_qty, want_base):
    # Kills `qty or 1 → or 2`, `max(…, 1) → max(…, 2)`, and the price
    # fallbacks `or 0 → or 1` and `max(…, 0) → max(…, 1)`.
    producer = make_producer(db)
    offer = SimpleNamespace(
        location=SimpleNamespace(producer_id=producer.id), price_agorot=price
    )
    billing_ledger.count_bag_and_commit(
        db, SimpleNamespace(offer=offer, qty=qty, id=uuid4(), created_at=None)
    )
    row = db.query(BillableEvent).one()
    assert (row.quantity, row.base_amount_agorot) == (want_qty, want_base)


# ── void ────────────────────────────────────────────────────────────────────


def test_void_touches_only_the_row_of_that_kind_and_source(db):
    # Kills dropping the kind or the source filter.
    producer = make_producer(db)
    source = uuid4()
    target = _ledger_row(db, producer, EVENT, source)
    other_kind = _ledger_row(db, producer, EXPERIENCE, source)
    other_source = _ledger_row(db, producer, EVENT, uuid4())
    billing_ledger.void(db, kind=EVENT, source_id=source, item_date=None)
    db.commit()
    assert _status(db, target) == "voided"
    assert _status(db, other_kind) == "counted"
    assert _status(db, other_source) == "counted"


def test_voiding_a_voided_row_keeps_its_first_void_date(db):
    # Kills dropping `status == "counted"`: a second cancel must not move
    # the date the booking was voided.
    producer = make_producer(db)
    source = uuid4()
    old = datetime(2026, 1, 1, tzinfo=timezone.utc)
    done = _ledger_row(db, producer, EVENT, source, status="voided", voided_at=old)
    billing_ledger.void(db, kind=EVENT, source_id=source, item_date=None)
    db.commit()
    db.expire_all()
    assert db.get(BillableEvent, done.id).voided_at == old


def test_a_failed_void_is_reported_with_the_error_and_its_task(db, monkeypatch):
    # Kills `capture(exc → None)`, task mutated or dropped.
    seen = _capture(monkeypatch)
    monkeypatch.setattr(billing_ledger, "utc_now", _boom)
    billing_ledger.void(db, kind=EVENT, source_id=uuid4(), item_date=None)
    assert seen == [("RuntimeError", "billing_ledger.void")]


# ── void_item_registrations, called directly ────────────────────────────────


def _signed_up(client, db, item, path, n):
    for i in range(n):
        r = client.post(
            f"/{path}/{item.id}/registrations",
            json=_signup(email=f"v{i}@example.com", phone=f"052-765432{i}"),
        )
        assert r.status_code == 201, r.text
    col = Registration.event_id if path == "events" else Registration.experience_id
    return (
        db.query(Registration)
        .filter(col == item.id)
        .order_by(Registration.created_at)
        .all()
    )


def _row_of(db, reg, kind):
    return db.query(BillableEvent).filter_by(kind=kind, source_id=reg.id).one()


def test_upcoming_item_voids_by_each_signups_own_date(client, db):
    # Kills: `upcoming` mutated (None, `is None and`), the per-date test
    # (`day > today`, `day is None`, forced either way), `if not ids → if ids`,
    # the status values and keys of the update, and the kind filter.
    # (A listed date exists only on an experience: ck_registrations_session_experience.)
    host = _owner(db)
    ex = _experience(
        db, host, price_per_person=120, event_date=israel_today() + timedelta(days=5)
    )
    plain, today, past = _signed_up(client, db, ex, "experiences", 3)
    today.session_date = israel_today()
    past.session_date = israel_today() - timedelta(days=1)
    db.commit()
    other_kind = _ledger_row(db, make_producer(db), EVENT, plain.id)
    billing_ledger.void_item_registrations(db, ex, kind=EXPERIENCE)
    db.commit()
    db.expire_all()
    assert _row_of(db, plain, EXPERIENCE).status == "voided"
    assert _row_of(db, plain, EXPERIENCE).voided_at is not None
    assert _row_of(db, today, EXPERIENCE).status == "voided"
    assert _row_of(db, past, EXPERIENCE).status == "counted"
    assert _status(db, other_kind) == "counted"


def test_an_event_on_today_is_upcoming(client, db):
    # Kills `event_date >= today → > today`, and checks the event column.
    owner = _owner(db)
    ev = _event(db, owner, price=200, event_date=israel_today() + timedelta(days=5))
    (reg,) = _signed_up(client, db, ev, "events", 1)
    ev.event_date = israel_today()
    db.commit()
    billing_ledger.void_item_registrations(db, ev, kind=EVENT)
    db.commit()
    db.expire_all()
    assert _row_of(db, reg, EVENT).status == "voided"


def test_a_past_item_keeps_undated_signups_and_voids_a_later_date(client, db):
    host = _owner(db)
    ex = _experience(
        db, host, price_per_person=120, event_date=israel_today() + timedelta(days=5)
    )
    kept, later = _signed_up(client, db, ex, "experiences", 2)
    ex.event_date = israel_today() - timedelta(days=1)
    later.session_date = israel_today() + timedelta(days=3)
    db.commit()
    billing_ledger.void_item_registrations(db, ex, kind=EXPERIENCE)
    db.commit()
    db.expire_all()
    assert _row_of(db, kept, EXPERIENCE).status == "counted"
    assert _row_of(db, later, EXPERIENCE).status == "voided"


def test_an_experience_is_matched_by_its_own_column(client, db):
    # Kills `kind == "event_registration"` forced true / false or mutated.
    host = _owner(db)
    ex = _experience(db, host, price_per_person=120)
    (reg,) = _signed_up(client, db, ex, "experiences", 1)
    billing_ledger.void_item_registrations(db, ex, kind=EXPERIENCE)
    db.commit()
    db.expire_all()
    assert _row_of(db, reg, EXPERIENCE).status == "voided"


def test_an_already_voided_row_keeps_its_void_date(client, db):
    # Kills dropping `status == "counted"` (or `!=`).
    owner = _owner(db)
    ev = _event(db, owner, price=200, event_date=israel_today() + timedelta(days=5))
    (reg,) = _signed_up(client, db, ev, "events", 1)
    row = _row_of(db, reg, EVENT)
    old = datetime(2026, 1, 1, tzinfo=timezone.utc)
    row.status, row.voided_at = "voided", old
    db.commit()
    billing_ledger.void_item_registrations(db, ev, kind=EVENT)
    db.commit()
    db.expire_all()
    assert _row_of(db, reg, EVENT).voided_at == old


def test_a_failed_item_void_is_reported_with_the_error_and_its_task(
    client, db, monkeypatch
):
    owner = _owner(db)
    ev = _event(db, owner, price=200, event_date=israel_today() + timedelta(days=5))
    _signed_up(client, db, ev, "events", 1)
    seen = _capture(monkeypatch)
    monkeypatch.setattr(billing_ledger, "utc_now", _boom)
    billing_ledger.void_item_registrations(db, ev, kind=EVENT)
    assert seen == [("RuntimeError", "billing_ledger.void_item")]
