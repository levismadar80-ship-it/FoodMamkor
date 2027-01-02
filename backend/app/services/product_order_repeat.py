"""
Module:   product_order_repeat
Purpose:  A buyer's weekly repeat of an order (MEH-3933): start one from her
          order, stop one (her, the business, or three skipped weeks in a
          row), and make next week's order once this week's slot has begun:
          seven days ahead, and never two orders ahead of the buyer. A product
          asked for more than seven days ahead (MEH-4012), or a business that
          asks for a week's notice (MEH-4467), cannot repeat weekly: next
          week's order would always be too soon. A pickup point that is
          deleted stops the repeats that go there.
Touches:  DB tables product_order_repeats, product_orders (through
          create_order, which commits), email_outbox (a skipped week, a
          stop). A week's order has a fixed idempotency key, and the repeat row
          is locked before it moves on, so two runs at once make one order and
          count one skip.
Does NOT: price, check or write an order itself — every week goes through
          services/product_order_create.create_order like any order, so a
          week the business cannot take is refused there and skipped here.
          Does NOT schedule itself: product_order_repeat_job.register_order_repeats does.
Related:  app/models/product_order_repeats.py, app/routers/product_order_buyer.py
          (the buyer's stop), app/routers/product_order_business.py (the
          business's stop), app/services/product_order_outbox.py (_day, _hhmm)
History:  MEH-3933 (creation, 27/11/2026); review round 1: a logged-in buyer
          only, no alcohol, a declined or unanswered week counts as skipped,
          weeks missed while the job was off are passed over, not counted;
          MEH-4012 (no repeat for a product asked for over a week ahead);
          Refs MEH-4467 (24/12/2026: price_change, a week at a new price waits
          for the business and both sides' emails say the old and new sum);
          26/12/2026: a deleted pickup point, a week moved onto the next one, a
          business that asks for a week's notice
"""

import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, time, timedelta
from types import ModuleType
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail, detail_code, detail_text
from app.config import settings
from app.data.site_languages import DEFAULT_LANGUAGE
from app.limits import enforce_cap
from app.models.catalog import Product
from app.models.models import Producer, User
from app.models.product_order_repeats import ProductOrderRepeat
from app.models.product_orders import (
    PRODUCT_ORDER_AGREED_STATUSES,
    PRODUCT_ORDER_CALLED_OFF_STATUSES,
    ProducerOrderSettings,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderItem,
    ProductOrderNotification,
)
from app.models.utc_datetime import as_utc
from app.schemas.product_order_buy import OrderCreateIn
from app.sentry import capture_background_exception
from app.services import product_multi_buy  # «3 ב-100»: the one line sum
from app.services import product_order_copy as hebrew  # MEH-4467
from app.services.business_owner import owner_email
from app.services.buyer_language import buyer_words, known_language, words_in
from app.services.email_layout import text_to_html
from app.services.email_outbox import enqueue_email
from app.services.product_order_copy import (
    BUSINESS_SUBJECT,  # MEH-3691
    REPEAT_PRICE_BUSINESS,
    REPEAT_PRICE_WHY_WAITING,
    _no_links,
)
from app.services.product_order_menu import auto_confirms
from app.services.product_order_facts import _local  # one Israel-clock owner
from app.utils.clock import ISRAEL_TZ, utc_now
from app.utils.money import shekels_text

log = logging.getLogger(__name__)


def _customer_line(repeat: ProductOrderRepeat) -> str:
    """The buyer's name for an email's text, on one line and without links
    (MEH-4900; the same rule as every other business text)."""
    return _no_links(str(repeat.customer_name)) or "לקוח"


SKIP_LIMIT = 3
# A week's order is made seven days before its slot (next_slot_start).
REPEAT_LEAD_DAYS_MAX = 7
MAX_REPEATS_PER_PHONE = 3
# A clock week of the 1st of the namespace: the key of one week's order.
_KEY_NS = uuid.UUID("0b2f7a4e-3933-4c1e-9a55-7e2a1c0d3933")

TOO_MANY_FOR_PHONE_DETAIL = api_error_detail(
    "order_repeat_cap",
    "אפשר להחזיק עד {max} הזמנות קבועות אצל אותו בית עסק. אפשר לשלוח את ההזמנה בלי לחזור עליה כל שבוע.",
    max=MAX_REPEATS_PER_PHONE,
)
NOT_REPEATING_DETAIL = api_error_detail(
    "order_not_repeating", "ההזמנה הזאת לא חוזרת כל שבוע"
)
LOGIN_DETAIL = api_error_detail(
    "order_repeat_needs_login",
    "כדי שההזמנה תחזור כל שבוע צריך להיכנס לחשבון. אפשר לשלוח אותה גם בלי לחזור עליה.",
)
LONG_LEAD_DETAIL = api_error_detail(
    "order_repeat_long_lead",
    "על הזמנה עם מוצר שמזמינים יותר משבוע מראש אי אפשר לחזור כל שבוע. אפשר לשלוח אותה בלי לחזור עליה.",
)
SEASON_DETAIL = api_error_detail(
    "order_repeat_season",
    "מוצר שנמכר עד תאריך מסוים לא יכול לחזור כל שבוע. אפשר להזמין פעם אחת.",
)
ALCOHOL_DETAIL = api_error_detail(
    "order_repeat_alcohol",
    "על הזמנה עם אלכוהול אי אפשר לחזור כל שבוע. אפשר לשלוח אותה בלי לחזור עליה.",
)
# A week the business declined or let expire did not work either (review M3).
_FAILED_WEEK_STATUSES = ("declined", "expired")
# An order that is not going to happen, whoever closed it.
_CLOSED_WITHOUT_ORDER = PRODUCT_ORDER_CALLED_OFF_STATUSES
# The weeks the business approved, at the price they had (price_change). A few
# are enough: an older one is read only for a line the newer ones do not hold.
_APPROVED_WEEK_STATUSES = PRODUCT_ORDER_AGREED_STATUSES
_WEEKS_COMPARED = 5
_NOT_TAKING_REASON = "בית העסק לא מקבל כרגע הזמנות באתר"


def next_slot_start(last: datetime) -> datetime:
    """The same Israel weekday and wall-clock time, a week after `last`
    (aware UTC out; naive input is read as UTC). Across a DST change the
    UTC hour moves and the Israel hour does not."""
    local = _local(last)
    week_later = (local.replace(tzinfo=None) + timedelta(days=7)).replace(
        tzinfo=ISRAEL_TZ
    )
    return week_later.astimezone(UTC)


def week_key(repeat_id: Any, start: datetime) -> uuid.UUID:
    """One week's idempotency key: a second run for the same week finds the
    order the first one made."""
    # Preserve the pre-C3 key stored by the worker before it advances the repeat.
    legacy_start = as_utc(start).replace(tzinfo=None)
    return uuid.uuid5(_KEY_NS, f"{repeat_id}:{legacy_start.isoformat()}")


def is_due(last_slot_start: datetime, now: datetime) -> bool:
    """Next week is made once this week's slot has begun (naive UTC)."""
    return last_slot_start <= now


# ---- start / stop -------------------------------------------------------------


def start_repeat(db: Session, order: ProductOrder, body: OrderCreateIn) -> None:
    """Start the weekly repeat of `order`, in its transaction (no commit).

    A logged-in buyer only: the skip and stop notices go to her email, and a
    guest has none. No alcohol: the age declaration is made per order."""
    if order.user_id is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=LOGIN_DETAIL)
    if order.age_declared:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=ALCOHOL_DETAIL)
    _refuse_long_lead(db, order.producer_id, body)
    _refuse_dated(db, body)
    active = db.query(func.count(ProductOrderRepeat.id)).filter(
        ProductOrderRepeat.producer_id == order.producer_id,
        ProductOrderRepeat.state == "active",
    )
    enforce_cap(int(active.scalar() or 0), "order_repeats")
    same_phone = active.filter(
        ProductOrderRepeat.customer_phone == order.customer_phone
    ).scalar()
    if int(same_phone or 0) >= MAX_REPEATS_PER_PHONE:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=TOO_MANY_FOR_PHONE_DETAIL
        )
    repeat = ProductOrderRepeat(
        producer_id=order.producer_id,
        user_id=order.user_id,
        customer_name=order.customer_name,
        customer_phone=order.customer_phone,
        fulfilment=order.fulfilment,
        delivery_city=body.delivery_city,
        delivery_address=body.delivery_address,
        note=order.note,
        runs_out=order.runs_out,  # MEH-4875
        items=[
            {
                "product_id": str(line.product_id),
                "variant_id": str(line.variant_id) if line.variant_id else None,
                "qty": int(line.qty),
                # MEH-4572: the same add-ons every week; absent when none.
                **(
                    {"option_ids": [str(i) for i in line.option_ids]}
                    if line.option_ids
                    else {}
                ),
                # MEH-4073: the dish note rides each week; absent when empty.
                **({"note": line.note} if line.note else {}),
            }
            for line in body.items
        ],
        last_slot_start=order.slot_start,
        # MEH-4180: every week at the same point or zone.
        pickup_location_id=order.pickup_location_id,
        delivery_zone_name=order.delivery_zone_name,
    )
    db.add(repeat)
    db.flush()
    order.repeat_id = repeat.id


def _refuse_long_lead(db: Session, producer_id: Any, body: OrderCreateIn) -> None:
    """MEH-4012: next week's order is made seven days ahead, so a line whose
    product asks for more notice than that would be refused every week. The
    business's own notice is counted in hours from the moment the order is
    made, which is never before this week's slot begins, so a whole week is
    already too much (canRepeatWeekly in frontend/lib/order-repeat.js)."""
    ids = [line.product_id for line in body.items]
    longest = db.query(func.max(Product.lead_days)).filter(Product.id.in_(ids)).scalar()
    row = db.get(ProducerOrderSettings, producer_id)
    notice = int(row.lead_time_hours) if row is not None else 0
    if notice >= REPEAT_LEAD_DAYS_MAX * 24 or (
        longest is not None and int(longest) > REPEAT_LEAD_DAYS_MAX
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=LONG_LEAD_DETAIL
        )


def _refuse_dated(db: Session, body: OrderCreateIn) -> None:
    """A product with a last day would be refused every week after it, and
    three refusals stop the whole repeat: ordered once, not every week."""
    ids = [line.product_id for line in body.items]
    dated = (
        db.query(Product.id)
        .filter(Product.id.in_(ids), Product.available_until.isnot(None))
        .first()
    )
    if dated is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=SEASON_DETAIL)


def stop_repeat(db: Session, order: ProductOrder, by: str) -> ProductOrderRepeat:
    """Stop the repeat `order` belongs to (no commit). Stopping a stopped one
    is a no-op. The order itself is not touched."""
    repeat = order.repeat
    if repeat is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=NOT_REPEATING_DETAIL
        )
    if repeat.state == "active":
        _stop(db, repeat, by, utc_now())
    return repeat  # type: ignore[no-any-return]


# ---- the price since the last approved week -----------------------------------------


@dataclass(frozen=True)
class PriceChange:
    """This week's basket at the last approved prices and at today's, delivery
    included. `before` is None when a line has no earlier price to compare."""

    before: int | None
    after: int


def _line_key(line: ProductOrderItem) -> tuple[Any, ...]:
    """What was ordered, without its price: a dearer option is the same line."""
    options: Any = line.options or []
    picks = sorted(
        (str(o.get("group", "")), str(o.get("name", "")), int(o.get("qty", 1) or 1))
        for o in options
    )
    return (line.product_id, line.variant_id, tuple(picks))


def _agreed_apart(order: ProductOrder) -> bool:
    """The two sides agreed on a sum other than its lines' prices (a proposal
    the buyer accepted), or a weighed total was set: its lines do not say what
    was paid."""
    final: Any = order.final_total_agorot
    return final is not None and int(final) != int(order.estimated_total_agorot)


def _earlier_weeks(db: Session, order: ProductOrder) -> list[ProductOrder]:
    """The weeks to compare with: the approved ones, newest first, then the
    order the buyer sent herself. A week that expired or was declined at a new
    price is left out, so that price does not become the known one."""
    earlier = db.query(ProductOrder).filter(
        ProductOrder.repeat_id == order.repeat_id,
        ProductOrder.id != order.id,
        ProductOrder.slot_start < order.slot_start,
    )
    approved = (
        earlier.filter(ProductOrder.status.in_(_APPROVED_WEEK_STATUSES))
        .order_by(ProductOrder.slot_start.desc())
        .limit(_WEEKS_COMPARED)
        .all()
    )
    first = earlier.order_by(ProductOrder.slot_start).first()
    return approved if first is None else [*approved, first]


def price_change(db: Session, order: ProductOrder) -> PriceChange | None:
    """What changed in the price of a weekly order since the last approved
    week, or None: nothing did, or there is no earlier week. The one rule the
    automatic approval and the emails share.

    This week's basket is priced twice, at the earlier unit prices and fee and
    at today's; the earlier orders' own totals are not read: a product that ran
    out lowers a total, not a price. Changes that cancel out leave the buyer
    paying the same, so they are no change. A week agreed at a sum of its own
    teaches no price (a one-time discount is not the new price), except a
    weighed one, whose unit prices still hold."""
    if order.repeat_id is None:
        return None
    weeks = _earlier_weeks(db, order)
    if not weeks:
        return None
    fee = int(order.delivery_fee_agorot or 0)
    after = fee + product_multi_buy.lines_total_agorot(order.items)
    weeks = [w for w in weeks if not _agreed_apart(w) or _weighed(w)]
    known: dict[tuple[Any, ...], int] = {}
    for week in weeks:
        for line in week.items:
            known.setdefault(_line_key(line), int(line.unit_price_agorot))
    if any(_line_key(line) not in known for line in order.items):
        return PriceChange(before=None, after=after)
    old_fee = int(weeks[0].delivery_fee_agorot or 0)
    before = old_fee + sum(known[_line_key(ln)] * int(ln.qty) for ln in order.items)
    before -= _earlier_saving(weeks[0], order)
    return None if before == after else PriceChange(before=before, after=after)


def _earlier_saving(week: ProductOrder, order: ProductOrder) -> int:
    """«3 ב-100»: what the deal took off this basket last time. A product
    bought in the same quantity saved what it saved then; one bought in
    another quantity is counted at this week's saving (no change)."""

    def by_product(lines: Any) -> dict[Any, tuple[int, int]]:
        out: dict[Any, tuple[int, int]] = {}
        for ln in lines:
            qty, saved = out.get(ln.product_id, (0, 0))
            out[ln.product_id] = (
                qty + int(ln.qty),
                saved + int(ln.discount_agorot or 0),
            )
        return out

    then, now = by_product(week.items), by_product(order.items)
    return sum(
        then[pid][1] if pid in then and then[pid][0] == qty else saved
        for pid, (qty, saved) in now.items()
    )


def _weighed(order: ProductOrder) -> bool:
    return any(line.price_is_estimate for line in order.items)


def _buyer_line(db: Session, order: ProductOrder) -> str:
    """Offers to cancel this week only while the buyer still can."""
    from app.services import product_order_actions as actions  # import cycle

    words = buyer_words(order)
    if actions.buyer_can_cancel(order, actions.cutoff_hours(db, order), utc_now()):
        return str(words.REPEAT_PRICE_BUYER)
    return str(words.REPEAT_PRICE_BUYER_LATE)


def repeats_confirm(row: ProducerOrderSettings) -> bool:
    """The business lets its weekly orders be approved by themselves. Not in
    auto_confirms(): that one also tells every buyer her order is answered at
    once, which is not true of a first order here."""
    return bool(row.auto_confirm_repeats and row.time_mode != "day")


def confirms_repeat(
    db: Session, row: ProducerOrderSettings, order: ProductOrder
) -> bool:
    """The last answer the business itself gave to this weekly order was a yes
    (Refs MEH-4467). An approval by the site, a buyer's yes to a proposal or an
    undone «no show» is not an answer of hers. After a week she declined or
    cancelled, the next one waits until she approves again."""
    if order.repeat_id is None or not repeats_confirm(row):
        return False
    answer = (
        db.query(ProductOrderEvent.to_status)
        .join(ProductOrder, ProductOrder.id == ProductOrderEvent.order_id)
        .filter(
            ProductOrder.repeat_id == order.repeat_id,
            ProductOrder.id != order.id,
            ProductOrderEvent.actor == "business",
            or_(
                ProductOrderEvent.to_status.in_(("declined", "cancelled")),
                and_(
                    ProductOrderEvent.from_status == "pending",
                    ProductOrderEvent.to_status == "confirmed",
                ),
            ),
        )
        # By week first: the newest week she answered decides.
        .order_by(ProductOrder.slot_start.desc(), ProductOrderEvent.created_at.desc())
        .first()
    )
    return answer is not None and answer[0] == "confirmed"


def _told_on_sending(db: Session, order: ProductOrder) -> bool:
    """The buyer's «נשלחה» email went out and said it. It is dropped when the
    order is answered first, and then «אושרה» is the one to say it."""
    sent = db.query(ProductOrderNotification.id).filter_by(
        order_id=order.id, kind="received", channel="email", outcome="sent"
    )
    return sent.first() is not None


def with_price_line(db: Session, order: ProductOrder, body: str, reader: str) -> str:
    """An order email's text with the changed price under its opening line, for
    the "buyer" or the "business"; unchanged when the price is."""
    change = price_change(db, order)
    if change is None or change.before is None or _agreed_apart(order):
        return body
    if reader == "buyer" and _told_on_sending(db, order):
        return body
    line = _buyer_line(db, order) if reader == "buyer" else REPEAT_PRICE_BUSINESS
    line = line.format(
        before=shekels_text(change.before), after=shekels_text(change.after)
    )
    if reader == "business" and str(order.status) == "pending":
        row = db.get(ProducerOrderSettings, order.producer_id)
        if row is not None and (auto_confirms(row) or confirms_repeat(db, row, order)):
            line += REPEAT_PRICE_WHY_WAITING
    opening, rest = body.split("\n", 1)
    return f"{opening}\n{line}\n{rest}"


def active_repeats_query(db: Session, user_id: Any) -> Any:
    """The weekly repeats of one account that still make orders."""
    return db.query(ProductOrderRepeat).filter(
        ProductOrderRepeat.user_id == user_id, ProductOrderRepeat.state == "active"
    )


def stop_blocked_buyer_repeats(db: Session, user_id: Any) -> int:
    """MEH-4467: a blocked account makes no new orders (no commit). Lifting the
    block does not bring them back; the buyer sets a new one. Orders already
    made stay as they are."""
    rows = active_repeats_query(db, user_id).order_by(ProductOrderRepeat.id)
    repeats = rows.with_for_update().all()
    for repeat in repeats:
        _stop(db, repeat, "system", utc_now(), blocked=True)
    return len(repeats)


def stop_repeats_at_point(db: Session, location_id: Any) -> int:
    """MEH-4467: the business is deleting this pickup point (no commit). Its
    repeats stop as if she stopped each one, and the buyers are told. Without
    this the column is emptied by the delete, and the next week's order goes to
    whichever other point is open at that hour. Orders already made keep the
    point's text."""
    rows = (
        db.query(ProductOrderRepeat)
        .filter(
            ProductOrderRepeat.pickup_location_id == location_id,
            ProductOrderRepeat.state == "active",
        )
        .order_by(ProductOrderRepeat.id)
        .with_for_update()
        .all()
    )
    for repeat in rows:
        _stop(db, repeat, "business", utc_now())
    return len(rows)


def _stop(
    db: Session,
    repeat: ProductOrderRepeat,
    by: str,
    now: datetime,
    blocked: bool = False,
) -> None:
    repeat.state = "stopped"  # type: ignore[assignment]
    repeat.stopped_by = by  # type: ignore[assignment]
    repeat.stopped_at = now  # type: ignore[assignment]
    # Nothing reads these once it is stopped (review M4); the name and the
    # phone go two years later (retention_purge) or with the account.
    repeat.delivery_address = None  # type: ignore[assignment]
    repeat.note = None  # type: ignore[assignment]
    # MEH-4073: and the dish notes inside its lines (reassigned: a JSON column
    # does not see an in-place edit).
    lines: list[dict[str, Any]] = list(repeat.items or [])
    repeat.items = [{k: v for k, v in item.items() if k != "note"} for item in lines]  # type: ignore[assignment]
    if blocked:
        _mail_stopped_by_block(db, repeat)
    else:
        _mail_stopped(db, repeat, by)


# ---- emails -----------------------------------------------------------------------


def _buyer_email(db: Session, repeat: ProductOrderRepeat) -> str | None:
    if repeat.user_id is None:
        return None
    buyer = db.get(User, repeat.user_id)
    # MEH-4900: only an address its owner proved, like every other buyer mail.
    if buyer is None or not buyer.email or not buyer.email_verified:
        return None
    return str(buyer.email)


def _locale(db: Session, repeat: ProductOrderRepeat) -> str | None:
    """The language of the site this weekly order was started on. Read from its
    first order, which the buyer sent herself, so it is written in one place."""
    first = (
        db.query(ProductOrder.buyer_locale)
        .filter(ProductOrder.repeat_id == repeat.id)
        .order_by(ProductOrder.created_at)
        .first()
    )
    return first[0] if first is not None else None


def _tell_buyer(
    db: Session,
    repeat: ProductOrderRepeat,
    kind: str,
    write: Callable[[ModuleType, str], tuple[str, str]],
) -> None:
    """One email to the buyer, in the language she started the repeat in.
    `write` gets the texts of it and the business's page on that site, and
    returns the subject and the body."""
    locale = known_language(_locale(db, repeat)) or DEFAULT_LANGUAGE
    producer = db.get(Producer, repeat.producer_id)
    subject, body = write(words_in(locale), _page_link(producer, locale))
    enqueue_email(
        db,
        kind,
        _buyer_email(db, repeat),
        subject,
        body,
        # Without html the sender builds the Hebrew frame itself.
        html=text_to_html(subject, body, lang=locale)
        if locale != DEFAULT_LANGUAGE
        else None,
        test_cause=_is_test(db, producer),
    )


def _is_test(db: Session, producer: Producer | None) -> bool:
    return bool(producer is not None and producer.is_test)


def _day_only(db: Session, producer_id: Any) -> bool:
    """A business whose buyers pick a day: the slot's hour is a placeholder."""
    row = db.get(ProducerOrderSettings, producer_id)
    return bool(row is not None and row.time_mode == "day")


def _when(start: datetime, day_only: bool, words: ModuleType = hebrew) -> str:
    from app.services.product_order_facts import _hhmm

    day = _repeat_day(start, words)
    if day_only:
        return day.rstrip(",")
    return str(words.DEADLINE.format(day=day, time=_hhmm(start)))


def _repeat_day(start: datetime, words: ModuleType = hebrew) -> str:
    """«יום שישי, 01.01.2027,»: the date and not «השבוע», because the email
    can go out in the week before it."""
    day = start.astimezone(ISRAEL_TZ).date()
    return str(
        words.REPEAT_DAY.format(
            name=words.DAYS[day.weekday()], day=day.day, month=day.month, year=day.year
        )
    )


def _page_link(producer: Producer | None, locale: str) -> str:
    if producer is None:
        return f"{settings.frontend_url}/{locale}"
    return f"{settings.frontend_url}/{locale}/{producer.slug or producer.id}"


def _weeks(words: ModuleType, count: int) -> str:
    """«שבועיים», «3 שבועות»."""
    return str(words.WEEKS_TWO if count == 2 else words.WEEKS.format(count=count))


def _warning(words: ModuleType, left: int) -> str:
    if left > 1:
        return str(words.REPEAT_WARNING.format(weeks=_weeks(words, left)))
    return str(words.REPEAT_LAST_WARNING)


def _why_skipped(words: ModuleType, reason: str) -> str:
    """`reason` is a Hebrew sentence of the order form. The one a buyer can act
    on has words in every language; any other is shown in Hebrew only."""
    if reason == _NOT_TAKING_REASON:
        return str(words.REPEAT_NOT_TAKING)
    if words is hebrew:
        return f"הסיבה: {reason}"
    return str(words.REPEAT_OTHER_REASON)


def _mail_skipped(
    db: Session, repeat: ProductOrderRepeat, start: datetime, reason: str
) -> None:
    from app.services.product_order_facts import business_link

    producer = db.get(Producer, repeat.producer_id)
    name = producer.name if producer is not None else ""
    left = SKIP_LIMIT - int(repeat.skipped_in_row)
    day_only = _day_only(db, repeat.producer_id)
    enqueue_email(
        db,
        "order_repeat_skipped_business",
        owner_email(db, repeat.producer_id),
        BUSINESS_SUBJECT.format(
            business_name=name,
            subject=f"ההזמנה הקבועה של {_customer_line(repeat)} "
            f"ל{_repeat_day(start)} לא נוצרה",
        ),
        f"ההזמנה הקבועה של {_customer_line(repeat)} ל{_when(start, day_only)} לא נוצרה.\n"
        f"הסיבה: {reason}\n\n{_warning(hebrew, left)}\n\n"
        f"לכל ההזמנות: {business_link()}",
        test_cause=_is_test(db, producer),
    )
    _tell_buyer(
        db,
        repeat,
        "order_repeat_skipped_buyer",
        lambda words, link: (
            words.REPEAT_SKIPPED_SUBJECT.format(
                business_name=name, day=_repeat_day(start, words)
            ),
            words.REPEAT_SKIPPED_BODY.format(
                when=_when(start, day_only, words),
                reason=_why_skipped(words, reason),
                warning=_warning(words, left),
                link=link,
            ),
        ),
    )


def _mail_stopped(db: Session, repeat: ProductOrderRepeat, by: str) -> None:
    from app.services.product_order_facts import business_link

    producer = db.get(Producer, repeat.producer_id)
    name = producer.name if producer is not None else ""
    test = _is_test(db, producer)
    if by == "system":
        # A week the business declined or let expire counts too, so not «נוצרה».
        why = f"היא לא יצאה לפועל {_weeks(hebrew, SKIP_LIMIT)} ברצף"
        subject = "הזמנה קבועה נעצרה"
        enqueue_email(
            db,
            "order_repeat_stopped_business",
            owner_email(db, repeat.producer_id),
            BUSINESS_SUBJECT.format(
                business_name=name, subject=f"{subject}: {_customer_line(repeat)}"
            ),
            f"ההזמנה הקבועה של {_customer_line(repeat)} נעצרה, כי {why}. "
            "מעכשיו לא תיווצר ממנה הזמנה חדשה כל שבוע.\n"
            f"לכל ההזמנות: {business_link()}",
            test_cause=test,
        )
        _tell_buyer(
            db,
            repeat,
            "order_repeat_stopped_buyer",
            lambda words, link: (
                words.REPEAT_STOPPED_SUBJECT.format(business_name=name),
                words.REPEAT_STOPPED_BY_SITE.format(
                    business_name=name, weeks=_weeks(words, SKIP_LIMIT), link=link
                ),
            ),
        )
    elif by == "customer":
        enqueue_email(
            db,
            "order_repeat_stopped_business",
            owner_email(db, repeat.producer_id),
            BUSINESS_SUBJECT.format(
                business_name=name,
                subject=f"הזמנה קבועה בוטלה: {_customer_line(repeat)}",
            ),
            f"ההזמנה הקבועה של {_customer_line(repeat)} בוטלה לבקשת הלקוח. "
            "מעכשיו לא תיווצר ממנה הזמנה חדשה כל שבוע. "
            "הזמנות שכבר נוצרו ממנה לא השתנו.\n"
            f"לכל ההזמנות: {business_link()}",
            test_cause=test,
        )
    else:
        _tell_buyer(
            db,
            repeat,
            "order_repeat_stopped_buyer",
            lambda words, link: (
                words.REPEAT_STOPPED_SUBJECT.format(business_name=name),
                words.REPEAT_STOPPED_BY_BUSINESS.format(business_name=name, link=link),
            ),
        )


def _mail_stopped_by_block(db: Session, repeat: ProductOrderRepeat) -> None:
    """The business is not told why: a block is between us and the account."""
    from app.services.product_order_facts import business_link

    producer = db.get(Producer, repeat.producer_id)
    name = producer.name if producer is not None else ""
    test = _is_test(db, producer)
    enqueue_email(
        db,
        "order_repeat_stopped_business",
        owner_email(db, repeat.producer_id),
        BUSINESS_SUBJECT.format(
            business_name=name, subject=f"הזמנה קבועה נעצרה: {_customer_line(repeat)}"
        ),
        f"ההזמנה הקבועה של {_customer_line(repeat)} נעצרה על ידי צוות מהמקור. "
        "מעכשיו לא תיווצר ממנה הזמנה חדשה כל שבוע.\n"
        f"לכל ההזמנות: {business_link()}",
        test_cause=test,
    )
    _tell_buyer(
        db,
        repeat,
        "order_repeat_stopped_buyer",
        lambda words, _link: (
            words.REPEAT_BLOCKED_SUBJECT.format(business_name=name),
            words.REPEAT_STOPPED_BY_BLOCK.format(business_name=name),
        ),
    )


# ---- the weekly run -------------------------------------------------------------


@dataclass
class RunCounters:
    made: int = 0
    skipped: int = 0
    stopped: int = 0
    waiting: int = 0
    raced: int = 0
    errors: list[str] = field(default_factory=list)


def _week_body(repeat: ProductOrderRepeat, start: datetime) -> OrderCreateIn:
    return OrderCreateIn(
        producer_id=repeat.producer_id,
        items=repeat.items,
        fulfilment=repeat.fulfilment,
        slot_start=start,
        customer_name=repeat.customer_name,
        phone=repeat.customer_phone,
        delivery_city=repeat.delivery_city,
        delivery_address=repeat.delivery_address,
        note=repeat.note,
        runs_out=repeat.runs_out,  # MEH-4875
        idempotency_key=week_key(repeat.id, start),
        pickup_location_id=repeat.pickup_location_id,
        delivery_zone_name=repeat.delivery_zone_name,
    )


def _reason(exc: HTTPException) -> str:
    if exc.status_code == status.HTTP_404_NOT_FOUND:
        return _NOT_TAKING_REASON
    return detail_text(exc.detail)


def _moved_onto(db: Session, repeat: ProductOrderRepeat, start: datetime) -> str | None:
    """An earlier week's order that the two sides moved onto the day of `start`
    is that week's order (MEH-4467). "made" when there is one; "waiting" while
    a proposal or a request to move one there is open; None when neither."""
    day = start.astimezone(ISRAEL_TZ).date()
    lo = datetime.combine(day, time(0), ISRAEL_TZ).astimezone(UTC)
    hi = datetime.combine(day + timedelta(days=1), time(0), ISRAEL_TZ).astimezone(UTC)
    mine = db.query(ProductOrder.id).filter(ProductOrder.repeat_id == repeat.id)
    on_day = mine.filter(
        ProductOrder.status.notin_(_CLOSED_WITHOUT_ORDER),
        ProductOrder.slot_start >= lo,
        ProductOrder.slot_start < hi,
    )
    if on_day.first() is not None:
        return "made"
    asked, proposed = ProductOrder.asked_slot_start, ProductOrder.proposed_slot_start
    open_move = mine.filter(
        or_(
            and_(
                ProductOrder.status == "change_proposed", proposed >= lo, proposed < hi
            ),
            and_(ProductOrder.status == "confirmed", asked >= lo, asked < hi),
        )
    )
    return "waiting" if open_move.first() is not None else None


def _make_week(db: Session, repeat_id: Any, start: datetime) -> str:
    """Make one week's order. Returns "made", "skipped", "stopped" or
    "waiting" (Shabbat or a festival for an observant business, or a proposal
    to move an earlier week onto this one still open: the next run tries
    again, nothing is counted)."""
    from app.services.product_order_create import RESTING_DETAIL, create_order

    repeat = db.get(ProductOrderRepeat, repeat_id)
    assert repeat is not None
    last_failed = _last_week_failed(db, repeat)
    if last_failed and int(repeat.skipped_in_row) + 1 >= SKIP_LIMIT:
        return _advance(db, repeat_id, start, misses=1, reason=None)
    moved = _moved_onto(db, repeat, start)
    if moved == "waiting":
        return moved
    key = str(week_key(repeat.id, start))
    done = db.query(ProductOrder.id).filter(ProductOrder.idempotency_key == key)
    reason = None
    if moved is None and done.first() is None:
        user = db.get(User, repeat.user_id) if repeat.user_id else None
        body, locale = _week_body(repeat, start), _locale(db, repeat)
        try:
            create_order(db, body, user, repeat_id=repeat.id, buyer_locale=locale)
        except HTTPException as exc:
            db.rollback()
            if detail_code(exc.detail) == RESTING_DETAIL["code"]:
                return "waiting"
            reason = _reason(exc)
    misses = int(last_failed) + int(reason is not None)
    return _advance(db, repeat_id, start, misses, reason)


def _last_week_failed(db: Session, repeat: ProductOrderRepeat) -> bool:
    """The order made for the week that just began was declined or expired."""
    row = (
        db.query(ProductOrder.status)
        .filter(
            ProductOrder.repeat_id == repeat.id,
            ProductOrder.slot_start == repeat.last_slot_start,
        )
        .first()
    )
    return row is not None and row[0] in _FAILED_WEEK_STATUSES


def _advance(
    db: Session, repeat_id: Any, start: datetime, misses: int, reason: str | None
) -> str:
    """Move the repeat on to `start` and count `misses` weeks that did not
    work. Returns "made", "skipped", "stopped" or "raced"."""
    # Locked before it moves on: a second run that got here first already
    # moved it, and this one leaves it as it is.
    repeat = (
        db.query(ProductOrderRepeat)
        .filter(ProductOrderRepeat.id == repeat_id)
        .with_for_update()
        .one()
    )
    if repeat.state != "active" or repeat.last_slot_start >= start:
        db.commit()
        return "raced"
    repeat.last_slot_start = start  # type: ignore[assignment]
    if misses == 0:
        repeat.skipped_in_row = 0  # type: ignore[assignment]
        db.commit()
        return "made"
    repeat.skipped_in_row = int(repeat.skipped_in_row) + misses  # type: ignore[assignment]
    if int(repeat.skipped_in_row) >= SKIP_LIMIT:
        _stop(db, repeat, "system", utc_now())
        db.commit()
        return "stopped"
    if reason is None:
        # This week was made; only last week's decline is counted.
        db.commit()
        return "made"
    _mail_skipped(db, repeat, start, reason)
    db.commit()
    return "skipped"


def _due_ids(db: Session, now: datetime) -> list[Any]:
    rows = (
        db.query(ProductOrderRepeat.id)
        .filter(
            ProductOrderRepeat.state == "active",
            ProductOrderRepeat.last_slot_start <= now,
        )
        .order_by(ProductOrderRepeat.created_at)
        .all()
    )
    return [row[0] for row in rows]


def _pass_over_missed_weeks(db: Session, repeat_id: Any, now: datetime) -> None:
    """Weeks whose slot already began while the job was off (or ordering was
    off) are passed over, not counted and not mailed (review M2): the next
    week made is the first one still ahead."""
    repeat = (
        db.query(ProductOrderRepeat)
        .filter(ProductOrderRepeat.id == repeat_id)
        .with_for_update()
        .one()
    )
    last: datetime = repeat.last_slot_start  # type: ignore[assignment]
    while next_slot_start(last) <= now:
        last = next_slot_start(last)
    if last != repeat.last_slot_start:
        repeat.last_slot_start = last  # type: ignore[assignment]
    db.commit()


def _stopped_for_block(db: Session, repeat_id: Any) -> bool:
    """MEH-4467: an account blocked before a block stopped its repeats."""
    repeat = db.get(ProductOrderRepeat, repeat_id)
    buyer = db.get(User, repeat.user_id) if repeat and repeat.user_id else None
    if buyer is None or not buyer.is_blocked:
        return False
    stop_blocked_buyer_repeats(db, buyer.id)
    db.commit()
    return True


def _run_one(db: Session, repeat_id: Any, now: datetime, counters: RunCounters) -> None:
    if _stopped_for_block(db, repeat_id):
        counters.stopped += 1
        return
    _pass_over_missed_weeks(db, repeat_id, now)
    for _ in range(2):
        repeat = db.get(ProductOrderRepeat, repeat_id)
        if repeat is None or repeat.state != "active":
            return
        if not is_due(repeat.last_slot_start, now):  # type: ignore[arg-type]
            return
        start = next_slot_start(repeat.last_slot_start)  # type: ignore[arg-type]
        outcome = _make_week(db, repeat_id, start)
        setattr(counters, outcome, getattr(counters, outcome) + 1)
        if outcome in ("waiting", "stopped", "raced"):
            return


def run_due(db: Session, now: datetime | None = None) -> RunCounters:
    """Make every week that is due. One repeat failing does not stop the
    others."""
    counters = RunCounters()
    now = now or utc_now()
    for repeat_id in _due_ids(db, now):
        try:
            _run_one(db, repeat_id, now, counters)
        except Exception as exc:  # one bad row must not stop the rest
            db.rollback()
            counters.errors.append(str(repeat_id))
            capture_background_exception(exc, task="order-repeats")
            log.error("[ORDER-REPEAT] %s failed: %s", repeat_id, exc, exc_info=True)
    return counters
