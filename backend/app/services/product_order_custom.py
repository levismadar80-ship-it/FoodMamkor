"""
Module:   product_order_custom
Purpose:  Write a buyer's custom request («בקשה להזמנה אישית», MEH-4390): an
          order with no lines, for a whole day with the hour agreed later, at
          an estimate of 0 that only a proposal the buyer accepts can price.
Touches:  product_orders (one row), its birth event and owed messages, and the
          phone code it spends.
Does NOT: price anything, auto-confirm, start a weekly repeat, take a slot
          from the day's cap, or check stock (there are no lines). Lead time
          per product does not apply: the business's `custom_lead_days` does.
Related:  services/product_order_create.py (every helper reused: phone proof,
          standing, caps, the business lock, idempotency);
          services/product_order_actions.py (confirm refused, a proposal needs
          a total); schemas/product_order_custom.py.
History:  MEH-4390 (creation; parent MEH-4389, plan reviewed by Fable 07/12).
"""

from datetime import UTC, date, datetime, timedelta

from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.data.cities import canonical_city
from app.models.models import Producer, User
from app.models.product_orders import ProducerOrderSettings, ProductOrder
from app.schemas.product_order_custom import CustomRequestIn
from app.services import image_ownership
from app.services import product_order_delivery as delivery
from app.services import product_order_phone as phone_codes
from app.services.hebrew_calendar import is_rest_day
from app.services.one_time_secret import token_hash
from app.services.people_photos import ORDERS  # MEH-4839
from app.services.product_order_clock import answer_deadline, business_rest_end
from app.services.product_order_create import (
    KEY_REUSED_DETAIL,
    NOT_FOUND_DETAIL,
    RESTING_DETAIL,
    Created,
    _check_business_burst,
    _check_business_room,
    _check_buyer,
    _conflict,
    spend_code,
    _creator,
    _locked_business,
    _refuse_own_business,
    _replayed,
    status_token_for,
)
from app.services.product_order_guards import (
    order_settings,
    product_orders_enabled,
)
from app.services.product_order_menu import closed_days, takes_orders
from app.services.product_order_slots import DAY_SPAN_ENDS, DAY_SPAN_STARTS
from app.services.product_order_state import record_created
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now

# The business needs time to price a custom request (Fable, 07/12): 48 hours,
# counted outside Shabbat and the festivals like an order's 24.
CUSTOM_ANSWER_WINDOW = timedelta(hours=48)
# How far ahead a request may be for: an event cake is booked months ahead.
CUSTOM_MAX_DAYS_AHEAD = 180

# api_error_detail, not bare sentences (MEH-1943): the copy lives in
# frontend/messages/*.json under error.api.<code>, word for word.
TOO_FAR_DETAIL = api_error_detail(
    "custom_request_too_far",
    "אפשר לבקש עד {days} ימים קדימה",
    days=CUSTOM_MAX_DAYS_AHEAD,
)
CLOSED_DAY_DETAIL = api_error_detail(
    "custom_request_closed_day", "בית העסק סגור ביום הזה. צריך לבחור יום אחר"
)
NO_DELIVERY_DETAIL = api_error_detail(
    "custom_request_no_delivery", "בית העסק לא שולח משלוחים. אפשר לבחור איסוף"
)
IMAGE_DETAIL = api_error_detail(
    "custom_request_image", "אפשר לצרף רק תמונה שהעליתם כאן, אחרי כניסה לחשבון"
)


def custom_request_too_soon_detail(first: date) -> dict[str, Any]:
    """Names the first day that is possible, not a count: «לפחות 1 ימים» read
    wrong for a business that asks for one day or two (MEH-4467)."""
    return api_error_detail(
        "custom_request_too_soon",
        "בית העסק מקבל בקשות אישיות רק מ-{day} והלאה. צריך לבחור תאריך אחר",
        day=f"{first.day}/{first.month}",
    )


def _day_span(day: date) -> tuple[datetime, datetime]:
    """The day as stored: naive UTC over the default day span (08:00-20:00
    Israel), as a day order without windows (product_order_slots.windows_for)."""
    start = datetime.combine(day, DAY_SPAN_STARTS, tzinfo=ISRAEL_TZ)
    end = datetime.combine(day, DAY_SPAN_ENDS, tzinfo=ISRAEL_TZ)
    return (
        start.astimezone(UTC),
        end.astimezone(UTC),
    )


def _check_gate(row: ProducerOrderSettings) -> None:
    """Only a business that switched custom requests on takes one. The same
    404 as a business that takes no orders: nothing to tell a stranger."""
    if not row.custom_requests:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NOT_FOUND_DETAIL
        )


def _check_day(producer: Producer, row: ProducerOrderSettings, day: date) -> None:
    """At least `custom_lead_days` Israel days ahead, at most 180; not a date
    she closed or a vacation day; not Shabbat or a festival for an observant
    business (Friday and an eve stay open, the hour is agreed)."""
    today = israel_today()
    lead = int(row.custom_lead_days)
    first = today + timedelta(days=lead)
    if day < first:
        raise _conflict(custom_request_too_soon_detail(first))
    if day > today + timedelta(days=CUSTOM_MAX_DAYS_AHEAD):
        raise _conflict(TOO_FAR_DETAIL)
    if closed_days(producer).covers(day):
        raise _conflict(CLOSED_DAY_DETAIL)
    if row.shabbat_observant and is_rest_day(day):
        raise _conflict(CLOSED_DAY_DETAIL)


def _check_image(body: CustomRequestIn, user: User | None) -> str | None:
    """A photo only from a logged-in buyer, and only one she uploaded for an
    order (MEH-4839): never a URL that points elsewhere."""
    if body.image_url is None:
        return None
    if user is None or not image_ownership.is_own_person_photo(
        user, body.image_url, ORDERS
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=IMAGE_DETAIL
        )
    return body.image_url


def _delivery_place(
    db: Session, producer: Producer, body: CustomRequestIn
) -> tuple[str | None, str | None]:
    """A delivery only to a city the business delivers to; the fee is part of
    the price the business proposes, so none is computed here."""
    if body.fulfilment != "delivery":
        return None, None
    if not delivery.can_price_some_city(db, producer):
        raise _conflict(NO_DELIVERY_DETAIL)
    # The buyer's city must be one the business delivers to (Fable review):
    # the same «served» half of the order's quote, without a fee or minimum.
    city = canonical_city(body.delivery_city) or ""
    try:
        delivery.refuse_unserved(delivery.facts_for(db, producer, city), city)
    except delivery.DeliveryRefused as refused:
        raise _conflict(refused.detail) from refused
    return city, body.delivery_address


def custom_request_lead_days(
    db: Session, producer: Producer, viewer: User | None = None
) -> int | None:
    """The business page's answer (MEH-4390): the days ahead a custom request
    needs, or None when the business takes none. The same gate as the route
    (takes_orders and the switch), so the row never opens a form that 404s."""
    if not product_orders_enabled():
        return None
    row = order_settings(db, producer.id)
    if row is None or not row.custom_requests:
        return None
    if not takes_orders(producer, row, viewer):
        return None
    return int(row.custom_lead_days)


def create_custom_request(
    db: Session,
    body: CustomRequestIn,
    user: User | None,
    device: str | None = None,  # MEH-3684, as in create_order
    buyer_locale: str | None = None,  # MEH-4467, as in create_order
) -> Created:
    """Write the request and return it with the buyer's status token. Every
    check an order makes of the buyer runs here too: her own business,
    the phone proof and standing (no-shows, 3 open per phone), the business's
    200 open, Shabbat for an observant business, the idempotency key."""
    _refuse_own_business(body, user)  # type: ignore[arg-type]
    phone = phone_codes.canonical_phone(body.phone)
    key = str(body.idempotency_key)
    token = status_token_for(key)

    phone_codes.lock_phone(db, phone)
    replay = _replayed(db, body, phone)  # type: ignore[arg-type]
    if replay is not None:
        return Created(replay, token)
    image_url = _check_image(body, user)
    # The site-wide ownership check too (MEH-3247), which every route that
    # stores an image calls; _check_image is the stricter one.
    image_ownership.assert_own_new_images(user, body.image_url, kind=ORDERS)
    code_row = _check_buyer(db, body, user, phone, None, device)  # type: ignore[arg-type]

    producer, row = _locked_business(db, body.producer_id, user)
    _check_gate(row)
    now = utc_now()
    if business_rest_end(bool(row.shabbat_observant), now) is not None:
        raise _conflict(RESTING_DETAIL)
    _check_business_room(db, producer.id)
    _check_business_burst(db, producer.id)
    _check_day(producer, row, body.day)
    city, address = _delivery_place(db, producer, body)
    start, end = _day_span(body.day)

    order = ProductOrder(
        producer_id=producer.id,
        user_id=user.id if user is not None else None,
        customer_name=body.customer_name,
        customer_phone=phone,
        fulfilment=body.fulfilment,
        delivery_city=city,
        delivery_address=address,
        slot_start=start,
        slot_end=end,
        time_coordinated=True,
        note=body.text,
        estimated_total_agorot=0,
        delivery_fee_agorot=0,
        expires_at=answer_deadline(
            now, CUSTOM_ANSWER_WINDOW.total_seconds() / 3600, end
        ),
        status_token_hash=token_hash(token),
        idempotency_key=key,
        items=[],
        source="site",
        cancel_cutoff_hours=row.cancel_cutoff_hours,
        is_custom=True,
        guests=body.guests,
        inspiration_image_url=image_url,
        buyer_locale=buyer_locale,
    )
    db.add(order)
    try:
        db.flush()
    except IntegrityError as clash:
        db.rollback()
        raise _conflict(KEY_REUSED_DETAIL) from clash
    record_created(db, order, _creator(user, None))
    proof_id = spend_code(db, code_row, user, phone)
    db.commit()
    return Created(order, token, guest_proof_id=proof_id)
