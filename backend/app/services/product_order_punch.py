# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_punch
Purpose:  «כרטיסייה ללקוחות» — after a number of orders a customer gets the
          gift the business promised. Counts the stamps, says when a card is
          full, and records that the gift was handed over.
Touches:  reads product_orders and producer_order_settings; writes the
          punch_card_* columns of the second and `punch_gift_at` of the first.
          No outbound message: a «your card is full» WhatsApp would be an
          advertisement she never agreed to (Communications Law 30A).
Does NOT: store a stamp. They are counted from the orders each time, so an
          order handed late or an account that was erased needs no repair.
Related:  app/routers/product_order_punch.py · app/services/mcp_owner_punch_card.py
          · app/services/product_order_views.py (both views carry the card)
History:  Sapir 26/12/2026 (the Shopify comparison, item 4).

The rules, in one place:
- One order handed over = one stamp, at most one for each day it was ordered FOR,
  so a basket split into three orders is one stamp. Not the day it was marked:
  a business that marks a week of orders in one sitting takes no stamp away.
- Orders handed before the card was switched on do not count.
- The gift is recorded on the order that FILLED the card. The next card starts
  with the stamp after it, so nothing she earned is lost if it is given late.
- A full card keeps the gift that was promised when it filled, also after the
  business changed the gift.
- A full card never expires, also after the business switched the card off.
"""

from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from types import SimpleNamespace
from typing import Any

from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.models import Producer, User
from app.models.product_orders import ProducerOrderSettings, ProductOrder
from app.models.utc_datetime import as_utc
from app.schemas.product_order_punch import PunchCardIn
from app.services import approved_edit_moderation as moderation
from app.services.producer_owner_update import _test_cause  # MEH-2952, one owner
from app.services.product_order_guards import order_settings, order_settings_for_write
from app.utils.clock import ISRAEL_TZ, utc_now

# A customer keeps seeing her card this long after it was switched off. A full
# one stays for good: it is owed.
SHOWN_AFTER_STOP = timedelta(days=30)

RAISE_WHILE_ON_DETAIL = api_error_detail(
    "punch_card_raise_while_on",
    "כשהכרטיסייה פעילה אפשר רק להוריד את מספר ההזמנות. כדי להעלות אותו, כבו אותה קודם.",
)
RAISE_WHILE_OWED_DETAIL = api_error_detail(
    "punch_card_raise_while_owed",
    "יש לקוחות שמחכים להטבה. אפשר להעלות את המספר אחרי שתסמנו שנמסרה.",
)
INCOMPLETE_DETAIL = api_error_detail(
    "punch_card_incomplete",
    "כדי להפעיל את הכרטיסייה, מלאו את מספר ההזמנות ואת ההטבה.",
)
NOT_FILLED_DETAIL = api_error_detail(
    "punch_card_not_filled", "ההזמנה הזאת לא השלימה כרטיסייה."
)
GIFT_LOCKED_DETAIL = api_error_detail(
    "punch_card_gift_locked",
    "כבר נמסרה הטבה על כרטיסייה מאוחרת יותר, אז אי אפשר לבטל את הסימון.",
)


@dataclass(frozen=True)
class PunchRules:
    """One business's card as its customers know it."""

    needed: int
    reward: str
    started_at: datetime
    stopped_at: datetime | None
    # Switched off and on again: what was handed in between does not count.
    off_spans: tuple[tuple[datetime, datetime], ...] = ()
    # (until when, the gift): what was promised before the gift was changed.
    past_rewards: tuple[tuple[datetime, str], ...] = ()

    @property
    def active(self) -> bool:
        return self.stopped_at is None

    def counts(self, handed_at: datetime) -> bool:
        handed = as_utc(handed_at)
        if handed < self.started_at:
            return False
        if any(off < handed < on for off, on in self.off_spans):
            return False
        return self.stopped_at is None or handed <= self.stopped_at

    def reward_at(self, handed_at: datetime) -> str:
        """The gift that was promised on that day, oldest change first."""
        handed = as_utc(handed_at)
        return next(
            (r for until, r in self.past_rewards if handed < until), self.reward
        )

    def still_shown(self, now: datetime) -> bool:
        return self.stopped_at is None or now < self.stopped_at + SHOWN_AFTER_STOP


@dataclass(frozen=True)
class Card:
    """One customer's card now. `filled_by` is the order whose stamp filled
    it and has no gift yet; `last_gift` the newest order a gift was given on."""

    stamps: int
    filled_by: Any = None
    last_gift: Any = None
    # A full card's gift, as it was promised.
    reward: str | None = None


def punch_rules_of(row: ProducerOrderSettings | None) -> PunchRules | None:
    """The business's card, on or switched off; None if it never had one."""
    if row is None or row.punch_card_started_at is None:
        return None
    stopped = row.punch_card_stopped_at
    return PunchRules(
        needed=int(row.punch_card_needed or 0),
        reward=str(row.punch_card_reward or ""),
        started_at=as_utc(row.punch_card_started_at),  # type: ignore[arg-type]
        stopped_at=as_utc(stopped) if stopped is not None else None,  # type: ignore[arg-type]
        off_spans=tuple(
            (datetime.fromisoformat(off), datetime.fromisoformat(on))
            for off, on in row.punch_card_off_spans or []  # type: ignore[union-attr]
        ),
        past_rewards=tuple(
            (datetime.fromisoformat(until), str(reward))
            for until, reward in row.punch_card_past_rewards or []  # type: ignore[union-attr]
        ),
    )


def rules_by_business(
    db: Session, producer_ids: Iterable[Any]
) -> dict[Any, PunchRules]:
    ids = set(producer_ids)
    if not ids:
        return {}
    rows = db.query(ProducerOrderSettings).filter(
        ProducerOrderSettings.producer_id.in_(ids),
        ProducerOrderSettings.punch_card_started_at.isnot(None),
    )
    found = {row.producer_id: punch_rules_of(row) for row in rows}
    return {pid: rules for pid, rules in found.items() if rules is not None}


def _card(rules: PunchRules, handed: Sequence[Any]) -> Card:
    """The card of one customer from her handed orders, oldest first."""
    open_stamps: list[Any] = []
    days: set[date] = set()
    last_gift = None
    for order_id, slot_start, handed_at, gift_at in handed:
        day = as_utc(slot_start).astimezone(ISRAEL_TZ).date()
        # A gift was given on it, so it was a stamp whatever the rules say now.
        if gift_at is not None:
            days.add(day)
            open_stamps = []
            last_gift = order_id
        elif rules.counts(handed_at) and day not in days:
            days.add(day)
            open_stamps.append((order_id, handed_at))
    full = len(open_stamps) >= rules.needed
    filled_by, filled_at = open_stamps[rules.needed - 1] if full else (None, None)
    return Card(
        stamps=min(len(open_stamps), rules.needed),
        filled_by=filled_by,
        last_gift=last_gift,
        reward=rules.reward_at(filled_at) if filled_at is not None else None,
    )


def cards(
    db: Session,
    rules: dict[Any, PunchRules],
    phones: Iterable[str] | None = None,
) -> dict[tuple[Any, str], Card]:
    """(business, phone) → her card, in one query. No `phones` = every customer
    of those businesses. A customer with no handed order is absent."""
    if not rules:
        return {}
    query = db.query(
        ProductOrder.producer_id,
        ProductOrder.customer_phone,
        ProductOrder.id,
        ProductOrder.slot_start,
        ProductOrder.handed_at,
        ProductOrder.punch_gift_at,
    ).filter(
        ProductOrder.producer_id.in_(rules),
        ProductOrder.status == "handed",
        # The rule the owner and her customers read: orders from the site. An
        # order the business typed in carries a phone nobody proved.
        ProductOrder.source == "site",
        ProductOrder.handed_at.isnot(None),
        # The orders of an erased account keep no phone: they are no one's.
        ProductOrder.customer_phone != "",
        ProductOrder.handed_at >= min(r.started_at for r in rules.values()),
    )
    if phones is not None:
        wanted = {p for p in phones if p}
        if not wanted:
            return {}
        query = query.filter(ProductOrder.customer_phone.in_(wanted))
    handed: dict[tuple[Any, str], list[Any]] = {}
    for pid, phone, *order in query.order_by(ProductOrder.handed_at, ProductOrder.id):
        handed.setdefault((pid, str(phone)), []).append(order)
    return {key: _card(rules[key[0]], rows) for key, rows in handed.items()}


def buyer_card(
    rules: PunchRules | None, card: Card | None, now: datetime
) -> dict[str, Any] | None:
    """What the customer sees. None: no card here, or it was switched off a
    while ago and she has nothing left to collect."""
    if rules is None:
        return None
    card = card or Card(stamps=0)
    full = card.filled_by is not None
    if not full and not rules.still_shown(now):
        return None
    if not full and not rules.active and card.stamps == 0:
        return None
    return {
        "stamps": card.stamps,
        "needed": rules.needed,
        "reward": card.reward or rules.reward,
        "full": full,
        "active": rules.active,
    }


def owner_card(rules: PunchRules | None, card: Card | None) -> dict[str, Any] | None:
    """What the business sees on a customer's order. `gift_order_id` is the
    order to mark when it hands the gift over."""
    if rules is None or card is None:
        return None
    if card.filled_by is None and card.last_gift is None and not rules.active:
        return None
    return {
        "stamps": card.stamps,
        "needed": rules.needed,
        "reward": card.reward or rules.reward,
        "gift_order_id": card.filled_by,
        "last_gift_order_id": card.last_gift,
    }


def owner_cards(
    db: Session, producer_id: Any, phones: Iterable[str]
) -> dict[str, dict[str, Any] | None]:
    """phone → owner_card, for one page of the business's orders."""
    rules = rules_by_business(db, [producer_id])
    found = cards(db, rules, phones)
    return {
        phone: owner_card(rules.get(pid), card) for (pid, phone), card in found.items()
    }


def owed_count(db: Session, producer_id: Any, rules: PunchRules | None) -> int:
    """How many customers have a full card and no gift yet."""
    if rules is None:
        return 0
    found = cards(db, {producer_id: rules}).values()
    return sum(1 for card in found if card.filled_by is not None)


def settings_view(
    db: Session, producer_id: Any, row: ProducerOrderSettings | None
) -> dict[str, Any]:
    rules = punch_rules_of(row)
    return {
        "active": rules is not None and rules.active,
        "needed": row.punch_card_needed if row is not None else None,
        "reward": row.punch_card_reward if row is not None else None,
        "started_at": rules.started_at if rules else None,
        "stopped_at": rules.stopped_at if rules else None,
        "gifts_owed": owed_count(db, producer_id, rules),
    }


def _punch_conflict(detail: Any) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


def _start_dearer_card(
    db: Session, row: ProducerOrderSettings, before: PunchRules, *, stays_on: bool
) -> None:
    """A dearer card is a new card: it starts when it is switched on. Off and
    dearer in one save is the same as one after the other."""
    if stays_on:
        raise _punch_conflict(RAISE_WHILE_ON_DETAIL)
    if owed_count(db, row.producer_id, before):
        raise _punch_conflict(RAISE_WHILE_OWED_DETAIL)
    row.punch_card_started_at = None  # type: ignore[assignment]
    row.punch_card_stopped_at = None  # type: ignore[assignment]
    row.punch_card_off_spans = None  # type: ignore[assignment]
    row.punch_card_past_rewards = None  # type: ignore[assignment]


def _remember_reward(
    row: ProducerOrderSettings,
    before: PunchRules | None,
    reward: str | None,
    now: datetime,
) -> None:
    """The gift is about to change: a card already full keeps the old one."""
    if before is None or reward == before.reward:
        return
    row.punch_card_past_rewards = [  # type: ignore[assignment]
        *(row.punch_card_past_rewards or []),
        [as_utc(now).isoformat(), before.reward],
    ]


def save_settings(
    db: Session,
    row: ProducerOrderSettings,
    *,
    active: bool,
    needed: int | None,
    reward: str | None,
) -> None:
    """Write the card's settings on a row the caller holds locked, so nobody's
    card moves away from her: more orders than promised only once the card is
    off and every full one was given. The caller commits."""
    if active and (needed is None or not reward):
        raise _punch_conflict(INCOMPLETE_DETAIL)
    before = punch_rules_of(row)
    if before is not None and (needed is None or not reward):
        # Switched off, and the form came back emptied: the promise stays.
        needed, reward = needed or before.needed, reward or before.reward
    now = utc_now()
    if before is not None and needed is not None and needed > before.needed:
        _start_dearer_card(db, row, before, stays_on=before.active and active)
        before = None
    _remember_reward(row, before, reward, now)
    row.punch_card_needed = needed  # type: ignore[assignment]
    row.punch_card_reward = reward  # type: ignore[assignment]
    if active:
        if before is None:
            row.punch_card_started_at = now  # type: ignore[assignment]
        elif before.stopped_at is not None:
            row.punch_card_off_spans = [  # type: ignore[assignment]
                *(row.punch_card_off_spans or []),
                [before.stopped_at.isoformat(), as_utc(now).isoformat()],
            ]
        row.punch_card_stopped_at = None  # type: ignore[assignment]
    elif before is not None and before.active:
        row.punch_card_stopped_at = now  # type: ignore[assignment]


def save_card(  # noqa: PLR0913 — the save, its actor and one check
    db: Session,
    background_tasks: BackgroundTasks,
    producer: Producer,
    user: User,
    body: PunchCardIn,
    still: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """The one save, for the dashboard and the owner's AI app. The gift's text
    goes through the same check as other text customers read, before any lock
    is held; a business that waits for approval is checked too, since nothing
    checks the text on the day it is approved. `still` looks at the saved card
    once the row is locked, and raises when it is no longer what was shown."""
    saved = order_settings(db, producer.id)
    stored = SimpleNamespace(reward=saved.punch_card_reward if saved else None)
    fields, surface, label = moderation.ITEM_CHECKS["punch_card"]
    texts = moderation.changed_texts(stored, {"reward": body.reward}, fields)
    verdict = moderation.check_or_reject(texts, surface)
    row = order_settings_for_write(db, producer.id)
    db.refresh(row, with_for_update=True)
    if still is not None:
        still(settings_view(db, producer.id, row))
    save_settings(db, row, active=body.active, needed=body.needed, reward=body.reward)
    db.commit()
    if verdict == "FLAGGED":
        moderation.fire_content_edit(
            background_tasks, producer, [label], True, _test_cause(producer, user)
        )
    return settings_view(db, producer.id, row)


def set_gift_given(db: Session, order: ProductOrder, given: bool) -> bool:
    """Record that the gift for the card this order filled was handed over, or
    take the mark back (a mis-tap). False when it already was that way: the
    gift was marked from another device or card, and must not be handed over
    again. The caller commits."""
    # One lock for each business: two taps on two cards of one customer would
    # otherwise both read the card before either wrote.
    row = (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id == order.producer_id)
        .populate_existing()
        .with_for_update()
        .first()
    )
    db.refresh(order, ["punch_gift_at"])
    if given == (order.punch_gift_at is not None):
        return False
    rules = punch_rules_of(row)
    phone = str(order.customer_phone or "")
    card = (
        cards(db, {order.producer_id: rules}, [phone]).get((order.producer_id, phone))
        if rules is not None
        else None
    )
    if given:
        if card is None or card.filled_by != order.id:
            raise _punch_conflict(NOT_FILLED_DETAIL)
        order.punch_gift_at = utc_now()  # type: ignore[assignment]
    else:
        # An older mark taken back would refill a card that a later gift closed.
        if card is None or card.last_gift != order.id:
            raise _punch_conflict(GIFT_LOCKED_DETAIL)
        order.punch_gift_at = None  # type: ignore[assignment]
    return True
