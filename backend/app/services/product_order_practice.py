"""
Module:   product_order_practice
Purpose:  «הזמנת ניסיון»: the owner sends an order to her own business, walks it
          to the end and sees both sides, before a customer does.
Touches:  DB through the REAL paths (create_order, the business moves, the two
          views) inside a transaction that is ALWAYS rolled back. Nothing is
          kept: no order, event, outbox row or billing row, so nothing is sent.
          Once an hour, on the live site, the same walk on the hidden test
          business; a failure goes to Sentry (MEH-4467).
Does NOT: hold state between taps: the caller sends every step again.
          Does NOT copy an order rule. A practice that drifted from the real
          flow would teach the owner something false.
Related:  app/routers/product_order_practice.py, product_order_create.py
          (`practice`), product_order_actions.py, app/startup.py (the job)
History:  MEH-4882 (creation). MEH-4467 (30/12/2026: the hourly check)
"""

import hashlib
import logging
import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.constants import PICKUP_CODE_DIGITS
from app.market import MARKET
from app.models.models import Producer
from app.models.product_orders import ProducerOrderSettings, ProductOrder
from app.schemas.product_order_buy import OrderCreateIn
from app.schemas.product_order_practice import (
    PracticeOrderIn,
    PracticeOrderOut,
    PracticeStepIn,
)
from app.sentry import capture_background_exception
from app.services.job_heartbeat import cron_monitor_config, heartbeat
from app.services.ops_alert import report_ops_alert
from app.services.product_order_actions import (
    business_confirm,
    business_hand_over,
    business_simple_move,
)
from app.services.product_order_create import create_order
from app.services.product_order_menu_view import menu_body
from app.services.product_order_state import Actor
from app.services.product_order_views import business_view, buyer_view
from app.utils.clock import utc_now

log = logging.getLogger(__name__)

ORDER_CHECK_JOB_ID = "meh_4467_order_check"
# The hour's 40th minute, away from the jobs that start on the hour.
ORDER_CHECK_CRON = "40 * * * *"
ORDER_CHECK_TZ = MARKET.time_zone
# Next to the browser tests' numbers; nothing is ever sent to it.
ORDER_CHECK_PHONE = "0500000097"


def _practice_code(key: uuid.UUID) -> str:
    """The real code is drawn at random on every run, so it would change with
    each tap; this one belongs to the practice order."""
    number = int(hashlib.sha256(key.bytes).hexdigest(), 16) % 10**PICKUP_CODE_DIGITS
    return f"{number:0{PICKUP_CODE_DIGITS}d}"


def _take_step(
    db: Session, order: ProductOrder, step: PracticeStepIn, actor: Actor, code: str
) -> None:
    if step.action == "confirm":
        hours = (step.handover_from, step.handover_to)
        business_confirm(db, order.id, actor, step.final_total_agorot, hours)
    elif step.action == "handed":
        # What she typed is compared with the code the practice screen showed.
        typed = str(order.pickup_code) if step.pickup_code == code else step.pickup_code
        business_hand_over(db, order.id, actor, typed)
    else:
        to_status = "declined" if step.action == "decline" else step.action
        business_simple_move(db, order.id, actor, to_status, step.note)


def _both_sides(db: Session, order: ProductOrder, key: uuid.UUID) -> PracticeOrderOut:
    same = {"id": uuid.uuid5(key, "practice")}
    business: dict[str, Any] = {
        **business_view(db, order, owner=True),
        **same,
        "can_mark_sold_out": False,
    }
    buyer: dict[str, Any] = {
        **buyer_view(db, order),
        **same,
        # Links that lead out of the practice: a review of her own business,
        # and a payment page.
        "review_url": None,
        "prepay_link": None,
    }
    if buyer.get("pickup_code") is not None:
        buyer["pickup_code"] = _practice_code(key)
    return PracticeOrderOut.model_validate({"business": business, "buyer": buyer})


def run_practice(db: Session, body: PracticeOrderIn, user_id: Any) -> PracticeOrderOut:
    """Create the order, take the steps, read both sides, undo everything.

    create_order commits. In a session joined to `db`'s own connection with
    `create_savepoint`, that commit only releases a savepoint, and the
    rollback below undoes it with the rest."""
    key = body.order.idempotency_key
    order_in: OrderCreateIn = body.order.model_copy(
        # A key of its own: the caller's key must never replay a stored order.
        update={"idempotency_key": uuid.uuid4(), "code": None, "repeat_weekly": False}
    )
    actor = Actor("business", user_id)
    sandbox = Session(
        bind=db.connection(), join_transaction_mode="create_savepoint", autoflush=False
    )
    try:
        order = create_order(sandbox, order_in, None, practice=True).order
        for step in body.steps:
            _take_step(sandbox, order, step, actor, _practice_code(key))
            sandbox.flush()
        return _both_sides(sandbox, order, key)
    finally:
        sandbox.close()
        db.rollback()


# A product with any of these is orderable only on some days, hours, amounts or
# at another total. The check picks none of them, so a refusal is a real fault.
_CONDITIONS = (
    "price_is_estimate",
    "variants",
    "option_groups",
    "contains_alcohol",
    "available_weekdays",
    "available_from",
    "available_until",
    "lead_days",
    "serve_hours",
    "min_order_qty",
    "order_qty_step",
    "multi_buy",
    "qty_discounts",
)


def _test_order(menu: dict[str, Any], producer_id: Any) -> OrderCreateIn | None:
    """The first product with no condition, enough of it for the business's own
    minimum, at the first pickup time; None when the menu has no such order."""
    if menu["time_mode"] == "day":
        return None  # each order needs an hour agreed by hand
    limited = {row["product_id"] for row in menu["stock"]}
    product = next(
        (
            p
            for p in menu["products"]
            if p["in_stock"]
            and p["price_min_agorot"]
            and p["id"] not in limited
            and not any(p[name] for name in _CONDITIONS)
        ),
        None,
    )
    slot = next((s for s in menu["slots"] if s["fulfilment"] == "pickup"), None)
    if product is None or slot is None:
        return None
    price = product["price_min_agorot"]
    qty = max(1, -(-(menu["min_order_agorot"] or 0) // price))
    return OrderCreateIn(
        producer_id=producer_id,
        items=[{"product_id": product["id"], "qty": qty}],
        fulfilment="pickup",
        slot_start=slot["start"],
        pickup_location_id=slot["location_id"],
        customer_name="בדיקה שעתית",
        phone=ORDER_CHECK_PHONE,
        expected_total_agorot=price * qty,
        idempotency_key=uuid.uuid4(),
    )


def _walk(db: Session, order: OrderCreateIn, actions: list[str], wanted: str) -> str:
    """Empty when both sides show `wanted`, else what each side shows."""
    steps = [PracticeStepIn(action=action) for action in actions]
    seen = run_practice(db, PracticeOrderIn(order=order, steps=steps), None)
    if seen.business.status == seen.buyer.status == wanted:
        return ""
    return (
        f"after {actions[-1]}: business {seen.business.status}, "
        f"buyer {seen.buyer.status}"
    )


def check_test_business(db: Session) -> str:
    """Order from the hidden test business, confirm, hand over; then order and
    decline. Nothing is kept, and nothing is sent.

    Returns one of three, so a quiet hour never reads as a tried order:
    «ok, …» names what was walked; «skipped, …» means the business is resting
    and no order was tried; anything else is what stopped it. Only a business
    with `is_test` is ever picked: that flag hides it from the whole site.

    Raises what the order path raises: a refusal is a fault here, because the
    order is built from the menu the business offers right now, with a product
    that has no condition of its own.

    Not covered, so «ok» does not speak for them: the pages and the HTTP routes,
    the phone code, a business that billing stopped, and the billing row of a
    real hand-over (a test business is never billed). A browser covers the first
    two on staging."""
    found = (
        db.query(Producer, ProducerOrderSettings)
        .join(ProducerOrderSettings, ProducerOrderSettings.producer_id == Producer.id)
        .filter(Producer.is_test.is_(True), ProducerOrderSettings.enabled.is_(True))
        .order_by(Producer.created_at)
        .all()
    )
    resting = None
    for producer, row in found:
        menu = menu_body(db, producer, row, utc_now())
        if menu["resting_until"] is not None:
            # Shabbat or a festival, as it should be. Another may be open.
            resting = resting or producer.id
            continue
        order = _test_order(menu, producer.id)
        if order is None:
            continue  # a test business that is not set up; another may be
        # Read from a sent order, not from the setting: past its number of
        # orders for one pickup time, such a business is asked by hand again.
        born = run_practice(db, PracticeOrderIn(order=order, steps=[]), None)
        if born.business.status == "confirmed":
            # It confirmed by itself, so there is no moment to decline.
            stopped = _walk(db, order, ["ready", "handed"], "handed")
            return stopped or f"ok, business {producer.id}: handed over only"
        stopped = _walk(db, order, ["confirm", "ready", "handed"], "handed") or _walk(
            db, order, ["decline"], "declined"
        )
        return stopped or f"ok, business {producer.id}: handed over, and declined"
    if resting is not None:
        return f"skipped, business {resting} is resting"
    return "no test business has a plain product and a pickup time to order"


# REUSES: app/services/cart_reminder_job.py — heartbeat + fresh session, never
# raises into the scheduler thread.
@heartbeat(
    "order-check-hourly", cron_monitor_config(ORDER_CHECK_CRON, timezone=ORDER_CHECK_TZ)
)
def run_order_check() -> None:
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        result = check_test_business(db)
        log.info("[ORDER-CHECK] %s", result)
        if not result.startswith(("ok, ", "skipped, ")):
            reported = report_ops_alert(
                "order_check",
                "hourly",
                "The hourly test order did not go through",
                {"result": result},
            )
            if not reported:
                log.error("[ORDER-CHECK] the alert was not sent: %s", result)
    except Exception as exc:
        capture_background_exception(exc, task="order_check")
        log.error("[ORDER-CHECK] run crashed", exc_info=True)
    finally:
        db.close()


def register_order_check(scheduler: Any) -> bool:
    """Add the job on the live site while on-site ordering is on. On staging a
    browser test sends the order (e2e/flows/103-hidden-business-order)."""
    from apscheduler.triggers.cron import CronTrigger

    from app.services.outbound_guard import is_production
    from app.services.product_order_guards import product_orders_enabled

    if not (is_production() and product_orders_enabled()):
        return False
    scheduler.add_job(
        run_order_check,
        CronTrigger.from_crontab(ORDER_CHECK_CRON, timezone=ORDER_CHECK_TZ),
        id=ORDER_CHECK_JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=1800,
    )
    log.info("[ORDER-CHECK] job registered (%s %s)", ORDER_CHECK_CRON, ORDER_CHECK_TZ)
    return True
