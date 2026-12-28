"""MEH-4423 (business types, T8): a workshop host with no products can submit.

A studio that sells only workshops has nothing to put in a product catalog.
The submit gate asked for one product from every business, so she could never
send her page for review. A workshop of hers that is not rejected now counts as
the offering, in the server gate, the admin list and the client mirror's field.
"""

from datetime import timedelta

from app.models.models import Experience, Product
from app.services.admin_draft_missing import attach_draft_missing
from app.services.submission_gate import MISSING_PRODUCT, submission_missing_items
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_submit_ready_producer


def _no_products(db, producer):
    db.query(Product).filter(Product.producer_id == producer.id).delete()
    db.commit()
    db.refresh(producer)


def _workshop(db, host, status="pending", **kw):
    ex = Experience(
        title="סדנת אפייה בשאור",
        description="סדנה מעשית של שלוש שעות, כל משתתפת יוצאת עם כיכר",
        host_user_id=host.id,
        event_date=kw.pop("event_date", israel_today() + timedelta(days=10)),
        location_type="home",
        city="פרדס חנה",
        status=status,
        is_active=kw.pop("is_active", True),
        participants_count=0,
        registration_method="site_form",
        **kw,
    )
    db.add(ex)
    db.commit()
    return ex


def test_control_no_product_and_no_workshop_is_missing_the_offering(db):
    producer, _user = make_submit_ready_producer(db)
    _no_products(db, producer)
    assert submission_missing_items(producer) == [MISSING_PRODUCT]


def test_a_pending_workshop_counts_as_the_offering(db):
    producer, user = make_submit_ready_producer(db)
    _no_products(db, producer)
    _workshop(db, user, status="pending")
    assert submission_missing_items(producer) == []


def test_an_approved_workshop_counts_as_the_offering(db):
    producer, user = make_submit_ready_producer(db)
    _no_products(db, producer)
    _workshop(db, user, status="approved")
    assert submission_missing_items(producer) == []


def test_a_workshop_waiting_for_changes_counts(db):
    producer, user = make_submit_ready_producer(db)
    _no_products(db, producer)
    _workshop(db, user, status="changes_requested")
    assert submission_missing_items(producer) == []


def test_a_cancelled_workshop_does_not_count(db):
    producer, user = make_submit_ready_producer(db)
    _no_products(db, producer)
    _workshop(db, user, status="approved", is_active=False)
    assert submission_missing_items(producer) == [MISSING_PRODUCT]


def test_a_past_one_off_workshop_does_not_count(db):
    producer, user = make_submit_ready_producer(db)
    _no_products(db, producer)
    _workshop(
        db, user, status="approved", event_date=israel_today() - timedelta(days=1)
    )
    assert submission_missing_items(producer) == [MISSING_PRODUCT]


def test_a_recurring_workshop_counts_after_its_first_date(db):
    producer, user = make_submit_ready_producer(db)
    _no_products(db, producer)
    _workshop(
        db,
        user,
        status="approved",
        event_date=israel_today() - timedelta(days=30),
        is_recurring=True,
    )
    assert submission_missing_items(producer) == []


def test_a_rejected_workshop_does_not_count(db):
    producer, user = make_submit_ready_producer(db)
    _no_products(db, producer)
    _workshop(db, user, status="rejected")
    assert submission_missing_items(producer) == [MISSING_PRODUCT]


def test_someone_elses_workshop_does_not_count(db):
    producer, _user = make_submit_ready_producer(db)
    _no_products(db, producer)
    _other, other_user = make_submit_ready_producer(db, name="סטודיו אחר")
    _workshop(db, other_user)
    assert submission_missing_items(producer) == [MISSING_PRODUCT]


def test_submit_passes_for_a_workshop_only_host(client, db):
    producer, user = make_submit_ready_producer(db)
    _no_products(db, producer)
    _workshop(db, user)
    res = client.post("/producers/me/submit-for-review", headers=auth_header(user))
    assert res.status_code == 200, res.text


def test_producers_me_exposes_the_workshop_count(client, db):
    """The client gate mirror (lib/submission-gate.js) reads this field."""
    _producer, user = make_submit_ready_producer(db)
    body = client.get("/producers/me", headers=auth_header(user)).json()
    assert body["owner_experiences_count"] == 0
    _workshop(db, user)
    body = client.get("/producers/me", headers=auth_header(user)).json()
    assert body["owner_experiences_count"] == 1


def test_admin_list_counts_workshops_in_one_query(db):
    """Two drafts, one workshop each: still one query for the counts."""
    from sqlalchemy import event

    drafts = []
    for name in ("סטודיו א", "סטודיו ב"):
        producer, user = make_submit_ready_producer(db, name=name)
        _no_products(db, producer)
        producer.has_owner = True
        _workshop(db, user)
        drafts.append(producer)
    seen = []

    def _count(conn, cursor, statement, *a):
        if "experiences" in statement:
            seen.append(statement)

    engine = db.get_bind()
    event.listen(engine, "before_cursor_execute", _count)
    try:
        attach_draft_missing(db, drafts)
    finally:
        event.remove(engine, "before_cursor_execute", _count)
    assert [p.draft_missing for p in drafts] == [[], []]
    assert len(seen) == 1


def test_admin_list_counts_the_workshop_too(db):
    producer, user = make_submit_ready_producer(db)
    _no_products(db, producer)
    producer.has_owner = True  # transient, set by the admin list query
    attach_draft_missing(db, [producer])
    assert producer.draft_missing == [MISSING_PRODUCT]
    _workshop(db, user)
    attach_draft_missing(db, [producer])
    assert producer.draft_missing == []
