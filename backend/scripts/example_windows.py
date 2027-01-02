"""Rows that a window needs before it opens: a sale to stop, a link to replace,
people on a date that is taken off.

Purpose:  The example data opens every page, but a question before a delete or a
          cancel opens only when there is something to lose. This adds one of
          each and prints «<route>\t<path>» lines, in the shape of
          scripts/example_links.py, for the pages that have an address of their own.
Used by:  the nightly check of every window (frontend/e2e/gallery/every-window),
          before the site is built, or a page kept from the build would still
          count the businesses without the ones added here.
Does NOT: run anywhere but on this computer's database (_refuse_remote), send
          an email, charge anyone, or upload a picture.
Related:  scripts/example_admin_queue.py (the same for the admin's forms) ·
          frontend/e2e/window-list.ts (the names and addresses used here) ·
          tests/test_example_windows.py.
History:  MEH-4467 (creation; Sapir 30/12/2026).
"""

from __future__ import annotations

import os
import sys
import uuid
from datetime import date, datetime, timedelta
from typing import Any
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app import pricing  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import Producer, Product, RescueOffer, User  # noqa: E402
from app.models.billing import BillableEvent, BusinessBilling  # noqa: E402
from app.models.billing_accounts import (  # noqa: E402
    BillingNotice,
    BillingStatement,
    BillingTrack,
)
from app.models.billing_payments import BillingAccountEntry  # noqa: E402
from app.models.email_events import EmailLog  # noqa: E402
from app.models.events import (  # noqa: E402
    Experience,
    GroupBuy,
    GroupBuyCommit,
    GroupBuyWaitlist,
    Registration,
)
from app.models.producer_staff import ProducerStaff  # noqa: E402
from app.models.product_order_feeds import ProducerOrderFeed  # noqa: E402
from app.models.product_order_payments import ProductOrderPayment  # noqa: E402
from app.models.product_orders import ProductOrder  # noqa: E402
from app.models.rescue import RescueOrder  # noqa: E402
from app.models.utc_datetime import as_utc  # noqa: E402
from app.schemas.order_handover import HandoverListIn  # noqa: E402
from app.services import (  # noqa: E402
    billing_month,
    one_time_secret,
    order_handover,
)
from app.services.billing_summary import Month  # noqa: E402
from app.services.email_log import address_hash  # noqa: E402
from app.services.product_order_facts import buyer_link  # noqa: E402
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now  # noqa: E402
from scripts.example_links import (  # noqa: E402
    CONSUMER,
    INVITED,
    OWNER,
    _biz,
    _draft,
    _one,
    _refuse_remote,
    _site_path,
    _user,
)

PHOTO = "https://res.cloudinary.com/demo/image/upload/sample.jpg"
VIDEO = "dQw4w9WgXcQ"
VIDEO_SHOP = "farm-by-weight-demo"
SALE_PRODUCT = "סלסלת ביצים (דמו)"
STAFF = "example-staff@example.com"
DATES = "סדנת פוקאצ'ות בכמה מועדים (דמו)"
FULL_GROUP = 'קמח שיפון, 5 ק"ג (דמו)'
BAG_CODE = "7001"
PENDING_ORDER = "/order/[id] (pending)"
FULL_PAGE = "/group-buys/[id] (waiting)"
ONE_PLACE = "/producer/dashboard/orders/day (one place)"
INVITED_PAGE = "/admin/producers/[id]/edit (invited)"
INVITED_SHOP = "מאפייה עם הזמנה שנשלחה (דמו)"
# Live, with a saved phone and no account: only there is «לניהול החנות» offered.
NO_OWNER_SHOP = "example-no-owner"
# The questions of «מתאים לכם» are on from this many published businesses
# (frontend/lib/personal-match.js; the test compares the two).
MATCH_FROM = 100
SHEKEL = 100
# One order, above the free amount by enough for its commission to be collected.
EXAMPLE_MONTH_ILS = 1500


def _password(user: Any) -> None:
    from app.auth import hash_password

    if password := os.environ.get("DEMO_CONSUMER_PASSWORD"):
        user.password_hash = hash_password(password)


def enough_businesses(db: Any) -> None:
    """Counted the way the list of businesses counts them."""
    from app.services.search_service import SearchFilters, search_result

    have = search_result(db, SearchFilters(limit=1)).total
    for n in range(have, MATCH_FROM):
        db.add(
            Producer(
                name=f"בית עסק לדוגמה {n}",
                slug=f"example-many-{n}",
                status="approved",
                kind="producer",
                city="תל אביב",
                has_physical_location=True,
                offers_delivery=False,
            )
        )


def no_owner(db: Any) -> None:
    """A live page whose owner can ask for it (access_request.can_request_ownership)."""
    db.add(
        Producer(
            name="בית עסק בלי חשבון (דמו)",
            slug=NO_OWNER_SHOP,
            status="approved",
            kind="producer",
            city="תל אביב",
            # The line is the last one of «אודות», and a page with no text has none.
            description="מאפייה שכונתית. לחמים ועוגות, נאפים בכל בוקר.",
            phone="050-0000051",
            has_physical_location=True,
            offers_delivery=False,
        )
    )
    db.flush()


def video_and_sale(db: Any) -> None:
    biz, now = _biz(db, VIDEO_SHOP), utc_now()
    biz.video_provider, biz.video_id, biz.video_verified_at = "youtube", VIDEO, now
    # A product of its own: a sale on one that 75-persona-farm-by-weight orders
    # changes the sum it counts.
    db.add(
        Product(
            producer_id=biz.id,
            name=SALE_PRODUCT,
            position=90,
            is_orderable=True,
            price_unit="unit",
            price_min=32,
            sale_price_agorot=25 * SHEKEL,
            sale_started_at=now - timedelta(days=1),
            sale_ends_at=now + timedelta(days=14),
        )
    )


def praise(biz: Any) -> None:
    biz.testimonial_images = [
        {
            "id": uuid.uuid4().hex,
            "url": PHOTO,
            "status": "approved",
            "created_at": utc_now().isoformat(),
        }
    ]


def staff_member(db: Any, biz: Any) -> None:
    """Someone who handles the shop's orders and may leave."""
    person = User(email=STAFF, name="Demo staff", role="consumer", email_verified=True)
    _password(person)
    db.add(person)
    db.flush()
    db.add(
        ProducerStaff(
            producer_id=biz.id,
            user_id=person.id,
            invited_email=STAFF,
            status="active",
            accepted_at=utc_now(),
            expires_at=utc_now() + timedelta(days=7),
        )
    )


def order_links(db: Any, biz: Any) -> str:
    """The shop's calendar link and the link for whoever hands the orders over;
    returns the day sheet that shows the second one."""
    _, stored = one_time_secret.new_token()
    db.add(ProducerOrderFeed(producer_id=biz.id, token_hash=stored))
    order = _one(
        db.query(ProductOrder).filter_by(idempotency_key="example-confirmed"), "order"
    )
    db.add(
        ProductOrderPayment(
            order_id=order.id,
            amount_agorot=20 * SHEKEL,
            method="cash",
            paid_on=israel_today(),
        )
    )
    day = as_utc(order.slot_start).astimezone(ISRAEL_TZ).date()
    wanted = HandoverListIn(day=day, fulfilment=order.fulfilment, place="")
    if order_handover.make_link(db, biz, wanted) is None:
        raise SystemExit("no handover list for the confirmed order")
    scope = "pickup" if order.fulfilment == "pickup" else "delivery"
    return f"/producer/dashboard/orders/day?d={day}&scope={scope}-unlabelled"


def waiting_order(db: Any) -> str:
    """The customer's page of an order that waits for the business: only that
    one can still be changed."""
    order = _one(
        db.query(ProductOrder).filter_by(idempotency_key="example-pending"), "order"
    )
    link = str(buyer_link(order))
    order.status_token_hash = one_time_secret.token_hash(link.split("#t=")[1])
    return _site_path(link)


def orders_to_close(db: Any) -> None:
    """An order whose hour passed and nobody came, and one whose final price is
    known only when it is weighed: each asks before it is closed or confirmed."""
    ready = _one(
        db.query(ProductOrder).filter_by(idempotency_key="example-ready"), "order"
    )
    ready.slot_start, ready.slot_end = (
        utc_now() - timedelta(hours=3),
        utc_now() - timedelta(hours=1),
    )
    pending = _one(
        db.query(ProductOrder).filter_by(idempotency_key="example-pending"), "order"
    )
    pending.items[0].price_is_estimate = True


def dates_with_people(db: Any) -> None:
    """A workshop on two dates, with people on the first one."""
    first = israel_today() + timedelta(days=16)
    sessions = [
        {
            "date": str(first + timedelta(days=d)),
            "time": "18:00",
            "participants_count": 0,
        }
        for d in (0, 7)
    ]
    workshop = Experience(
        title=DATES,
        description=DATES,
        host_user_id=_user(db, OWNER).id,
        event_date=first,
        event_time=datetime.strptime("18:00", "%H:%M").time(),
        city="תל אביב",
        status="approved",
        moderation_status="APPROVED",
        max_participants=12,
        is_recurring=True,
        sessions=sessions,
        registration_method="site_form",
    )
    db.add(workshop)
    db.flush()
    db.add(
        Registration(
            experience_id=workshop.id,
            name="Demo guest",
            phone="0500000000",
            email="example-guest@example.com",
            cancel_token=uuid.uuid4().hex,
            status="registered",
            party_size=2,
            session_date=first,
            session_time=workshop.event_time,
        )
    )


def group_buys(db: Any, biz: Any) -> str:
    """A group whose pickup is over, and a full one with a customer waiting."""
    now = utc_now()
    over = _one(
        db.query(GroupBuy).filter_by(producer_id=biz.id, status="funded"), "group"
    )
    over.deadline = now - timedelta(days=3)
    over.pickup_starts_at = now - timedelta(days=1, hours=3)
    over.pickup_ends_at = now - timedelta(days=1)
    full = GroupBuy(
        producer_id=_biz(db, VIDEO_SHOP).id,
        title=FULL_GROUP,
        product_name=FULL_GROUP,
        price_per_unit_regular=60,
        price_per_unit_group=45,
        min_participants=1,
        max_participants=1,
        deadline=now + timedelta(days=9),
        status="open",
    )
    db.add(full)
    db.flush()
    db.add(
        GroupBuyCommit(
            group_buy_id=full.id,
            user_id=_user(db, CONSUMER).id,
            quantity=1,
            pickup_code="3001",
        )
    )
    db.add(GroupBuyWaitlist(group_buy_id=full.id, user_id=_user(db, INVITED).id))
    return f"/group-buys/{full.id}"


def bag_not_collected(db: Any, biz: Any) -> None:
    """A bag whose hours ended earlier today, at whatever hour this runs."""
    from app.models.catalog import ProducerLocation

    place = _one(
        db.query(ProducerLocation).filter_by(producer_id=biz.id, is_primary=True),
        "main location",
    )
    today = israel_today()
    midnight = datetime.combine(today, datetime.min.time(), ISRAEL_TZ)
    passed = as_utc(utc_now()) - midnight
    offer = RescueOffer(
        producer_location_id=place.id,
        date=today,
        qty_total=2,
        qty_left=1,
        price_agorot=1500,
        pickup_start=midnight + passed / 4,
        pickup_end=midnight + passed / 2,
        cancel_until=midnight,
        status="active",
    )
    db.add(offer)
    db.flush()
    db.add(
        RescueOrder(
            offer_id=offer.id,
            user_id=_user(db, CONSUMER).id,
            qty=1,
            pickup_code=BAG_CODE,
            status="reserved",
        )
    )


def monthly_summary(db: Any, biz: Any) -> None:
    """Last month's summary, still open for a report, with one order in it.

    Every sum comes from the calculation the real summaries use, so the example
    cannot show a price the site would not charge. Charging has not begun, so
    it begins with that month for this calculation alone.
    """
    this_month = israel_today().replace(day=1)
    month: date = (this_month - timedelta(days=1)).replace(day=1)
    version, base = max(pricing.PRICE_LISTS), EXAMPLE_MONTH_ILS * SHEKEL
    db.add(BusinessBilling(producer_id=biz.id, state="active"))
    db.add(
        BillingNotice(
            producer_id=biz.id,
            kind="start",
            price_list_version=version,
            sent_at=utc_now() - timedelta(days=95),
            ends_on=month - timedelta(days=1),
        )
    )
    db.add(
        BillingTrack(
            producer_id=biz.id,
            track="commission",
            starts_on=month,
            price_list_version=version,
            chosen_by="owner",
        )
    )
    db.add(
        BillableEvent(
            producer_id=biz.id,
            kind="product_order",
            source_id=_one(
                db.query(ProductOrder.id).filter_by(idempotency_key="example-handed"),
                "order",
            )[0],
            occurred_at=datetime.combine(month, datetime.min.time(), ISRAEL_TZ)
            + timedelta(days=9, hours=12),
            base_amount_agorot=base,
            fee_agorot=pricing.booking_fee_agorot(base, pricing.PRICE_LISTS[version]),
            price_list_version=version,
        )
    )
    db.flush()
    statement = BillingStatement(producer_id=biz.id, producer_ref=biz.id, month=month)
    with patch.object(pricing, "CHARGING_FROM", month):
        owed = billing_month.compute(db, biz, Month(month.year, month.month))
    billing_month.fill_statement(db, statement, owed)
    statement.status = "sent"
    statement.sent_at = utc_now() - timedelta(days=1)
    statement.dispute_until = israel_today() + timedelta(days=6)
    db.add(statement)
    db.flush()
    # What the business owes, for the window where the team writes down a payment.
    db.add(
        BillingAccountEntry(
            producer_id=biz.id,
            producer_ref=biz.id,
            kind="charge",
            source=str(statement.id),
            amount_agorot=statement.total_agorot,
            happened_on=israel_today(),
        )
    )


def team_rows(db: Any) -> str:
    """For the team: an email that can go out again, a business that can be
    told about paying, and a page with a video, a product that waits for
    approval and an invitation to its owner."""
    buyer = _user(db, CONSUMER)
    db.add(
        EmailLog(
            kind="welcome",
            outcome="sent",
            user_id=buyer.id,
            recipient_hash=address_hash(buyer.email),
            recipient_domain="example.com",
            resend_email_id="example-email",
        )
    )
    # An order this month at a business that was never told about paying.
    db.add(
        BillableEvent(
            producer_id=_biz(db, "golan-cheese").id,
            kind="product_order",
            source_id=uuid.uuid4(),
            occurred_at=utc_now(),
            base_amount_agorot=100 * SHEKEL,
            fee_agorot=0,
            price_list_version=max(pricing.PRICE_LISTS),
        )
    )
    # Hidden, as a draft would pair with a business of the same name.
    shop = _draft(db, "invited")
    shop.name, shop.status, shop.images = INVITED_SHOP, "inactive", [PHOTO]
    shop.video_provider, shop.video_id = "youtube", VIDEO
    shop.video_verified_at = utc_now()
    shop.owner_invite_email = "example-invited-owner@example.com"
    shop.owner_invite_name = "בעלת המאפייה"
    shop.owner_invite_sent_at = utc_now()
    shop.owner_invite_expires_at = utc_now() + timedelta(days=30)
    shop.owner_invite_consent_note = "אישור לדוגמה"
    db.add(Product(producer_id=shop.id, name="לחם שממתין לאישור", is_draft=True))
    return f"/admin/producers/{shop.id}/edit"


def make_windows(db: Any) -> dict[str, str]:
    """Add the rows; the pages that have an address of their own, by route."""
    shop = _biz(db)
    no_owner(db)
    enough_businesses(db)
    video_and_sale(db)
    praise(shop)
    staff_member(db, shop)
    dates_with_people(db)
    bag_not_collected(db, shop)
    monthly_summary(db, shop)
    orders_to_close(db)
    made = {FULL_PAGE: group_buys(db, shop), PENDING_ORDER: waiting_order(db)}
    made[INVITED_PAGE] = team_rows(db)
    db.flush()
    return {**made, ONE_PLACE: order_links(db, shop)}


def main() -> None:
    _refuse_remote()
    db = SessionLocal()
    try:
        if db.query(User).filter_by(email=STAFF).first():
            sys.exit("already there: the rows are added once to a fresh database")
        made = make_windows(db)
        db.commit()
    finally:
        db.close()
    for route, path in made.items():
        print(f"{route}\t{path}")


if __name__ == "__main__":
    main()
