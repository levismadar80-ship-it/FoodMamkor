"""MEH-3180: the notice can be sent to every business (business terms §4 «launch»).

/admin/billing listed only businesses with a booking this month, so a business
without one had no button, and it would have been charged with no notice.
"""

from datetime import date, datetime, timezone
from uuid import uuid4

import pytest

from app import pricing
from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import BillingNotice
from app.services import billing_notice
from conftest import auth_header, make_producer, make_user

URL = "/admin/billing/notices"
LAST_DAY = date(2027, 5, 1)


@pytest.fixture
def admin(db):
    return make_user(db, role="admin", email="boss@mehamakor.co.il")


def _business(db, name, **owner):
    producer = make_producer(db, name=name)
    if owner is not None:
        user = make_user(db, role="producer", email=f"{uuid4().hex[:8]}@farm.co.il")
        user.producer_id = producer.id
        for field, value in owner.items():
            setattr(user, field, value)
    db.commit()
    return producer


def _notice(db, producer, kind="start", ends_on=LAST_DAY, day=2):
    notice = BillingNotice(
        producer_id=producer.id,
        producer_ref=producer.id,
        kind=kind,
        sent_at=datetime(2027, 3, day, 10, tzinfo=timezone.utc),
        ends_on=ends_on,
        price_list_version=1,
    )
    db.add(notice)
    db.commit()
    return notice


def _rows(client, admin):
    answer = client.get(URL, headers=auth_header(admin))
    assert answer.status_code == 200, answer.text
    return answer.json()["rows"]


def test_every_live_business_is_listed_with_or_without_a_booking(client, db, admin):
    quiet = _business(db, "בלי הזמנות")
    busy = _business(db, "עם הזמנה")
    db.add(
        BillableEvent(
            producer_id=busy.id,
            producer_ref=busy.id,
            kind="group_buy_order",
            source_id=uuid4(),
            occurred_at=datetime.now(timezone.utc),
            quantity=1,
            base_amount_agorot=1000,
            fee_agorot=50,
            price_list_version=1,
            status="counted",
        )
    )
    # Not businesses on the site: the send refuses them too.
    make_producer(db, name="ממתין", status="pending")
    make_producer(db, name="לבדיקה").is_test = True
    make_producer(db, name="מארגנת").kind = "organizer"
    db.commit()
    assert [(r["name"], r["producer_id"]) for r in _rows(client, admin)] == [
        ("בלי הזמנות", str(quiet.id)),
        ("עם הזמנה", str(busy.id)),
    ]


def test_every_business_the_list_offers_can_be_sent_and_no_other(
    client, db, admin, monkeypatch
):
    """The list and the send agree: a row with a button gets a notice, and a
    row without one is refused."""
    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", "whsec_x")
    monkeypatch.setattr(billing_notice, "send_email_result", lambda *a, **k: "sent")
    _business(db, "אפשר")
    _business(db, "מייל לא מאומת", email_verified=False)
    _business(db, "חסום", is_blocked=True)
    _business(db, "חשבון לבדיקה", is_test=True)
    make_producer(db, name="בלי בעלים")
    paying = _business(db, "כבר משלם")
    db.add(BusinessBilling(producer_id=paying.id, state="active"))
    db.commit()
    rows = _rows(client, admin)
    assert len(rows) == 6
    for row in rows:
        offered = (
            row["billing_state"] in ("launch", "notice")
            and row["notice_ends_on"] is None
            and not row["no_owner"]
        )
        assert offered is (row["name"] == "אפשר"), row
        answer = client.post(
            f"/admin/producers/{row['producer_id']}/billing/notice",
            headers=auth_header(admin),
        )
        assert (answer.status_code == 200) is offered, (row, answer.text)


def test_the_second_verified_owner_counts_when_the_first_is_not(client, db, admin):
    producer = _business(db, "שתי בעלות", email_verified=False)
    second = make_user(db, role="producer", email="second@farm.co.il")
    second.producer_id = producer.id
    db.commit()
    [row] = _rows(client, admin)
    assert row["no_owner"] is False


def test_each_business_shows_its_state_and_the_last_day_of_its_first_notice(
    client, db, admin
):
    notified, other, no_notice, untouched = (
        _business(db, name) for name in ("א", "ב", "ג", "ד")
    )
    for producer, state in (
        (notified, "notice"),
        (other, "active"),
        (no_notice, "page_only"),
    ):
        db.add(BusinessBilling(producer_id=producer.id, state=state))
    _notice(db, notified)
    # A later notice about something else never replaces the first one's day.
    _notice(db, notified, kind="price_change", ends_on=date(2027, 6, 1), day=3)
    _notice(db, other, kind="price_change", ends_on=date(2027, 6, 1))
    assert {
        r["name"]: (r["billing_state"], r["notice_ends_on"], r["no_owner"])
        for r in _rows(client, admin)
    } == {
        "א": ("notice", "2027-05-01", False),
        "ב": ("active", None, False),
        "ג": ("page_only", None, False),
        "ד": ("launch", None, False),
    }


def test_the_ones_not_told_yet_come_first(client, db, admin):
    _notice(db, _business(db, "א כבר קיבל"))
    _business(db, "ב עוד לא")
    assert [r["name"] for r in _rows(client, admin)] == ["ב עוד לא", "א כבר קיבל"]


def test_the_list_reads_the_database_the_same_number_of_times(client, db, admin):
    from sqlalchemy import event

    from app.services import billing_notice_reach

    def reads():
        seen = []
        listen = lambda *a: seen.append(a[2])  # noqa: E731
        event.listen(db.bind, "before_cursor_execute", listen)
        billing_notice_reach.everyone(db)
        event.remove(db.bind, "before_cursor_execute", listen)
        return len(seen)

    _business(db, "ראשון")
    db.expire_all()
    one = reads()
    for number in range(4):
        _business(db, f"עוד {number}")
    db.expire_all()
    assert reads() == one


def test_only_an_admin_reads_the_list(client, db):
    assert client.get(URL).status_code == 401
    owner = make_user(db, role="producer", email="owner@farm.co.il")
    assert client.get(URL, headers=auth_header(owner)).status_code == 403
