# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_slot_alerts
Purpose:  «לעדכן אותי אם יתפנה» (MEH-3216 follow-up, Sapir 15/12): who may ask
          to hear when a full order time frees up, and the one email each of
          them gets when it has room again (OpenTable / Resy «Notify»).
Touches:  DB table product_order_slot_alerts (insert, delete) and email_outbox
          (services/email_outbox.enqueue_email, sent by its drain).
Does NOT: decide which slots are offered or full
          (services/product_order_menu.open_and_full_slots). Does NOT hold a
          slot for anyone: the email says it is free; the first order takes it.
Related:  app/models/product_order_slot_alerts.py,
          app/routers/product_order_slot_alerts.py, app/startup.py
          _run_product_order_jobs (the 2-minute order tick runs notify_freed)
History:  MEH-3216 follow-up (creation, 15/12/2026). REUSES:
          app/services/product_restock.py (decide by state, DELETE … RETURNING,
          outbox, verified recipients only). MEH-4467 (the language of the site
          she uses).
"""

from __future__ import annotations

from datetime import datetime, timezone
from html import escape as html_escape
from types import ModuleType
from typing import Any

from sqlalchemy import delete, func
from sqlalchemy.orm import Session

from app.models.models import Producer, User
from app.models.product_order_slot_alerts import ProductOrderSlotAlert
from app.models.utc_datetime import as_utc
from app.sentry import capture_background_exception
from app.data.site_languages import DEFAULT_LANGUAGE
from app.services.buyer_language import notice_words, language_site_url, user_language
from app.services.email_branding import MUTED, TEXT
from app.services.email_layout import button, frame, note_row
from app.services.email_outbox import enqueue_email
from app.services.product_order_guards import (
    order_settings,
    product_orders_enabled,
)
from app.services.product_order_menu import open_and_full_slots, takes_orders
from app.services.product_order_slots import Slot
from app.utils.clock import ISRAEL_TZ

# Open requests one account may hold (MEH-3022: nothing grows without bound).
MAX_OPEN_SLOT_ALERTS = 10

SlotKey = tuple[datetime, str, str, str]


def slot_key(slot: Slot) -> SlotKey:
    location_key, zone_name = slot.place()
    return (slot.start, slot.fulfilment, location_key, zone_name)


def row_key(row: ProductOrderSlotAlert) -> SlotKey:
    start: datetime = row.slot_start  # type: ignore[assignment]
    return (
        start,
        str(row.fulfilment),
        str(row.location_key or ""),
        str(row.zone_name or ""),
    )


def _alert_now() -> datetime:
    # MEH-4443 C3: aware UTC, like Slot.start and the UtcDateTime columns.
    return datetime.now(timezone.utc)


def menu_state(
    db: Session, producer: Producer | None, now_utc: datetime
) -> tuple[list[Slot], list[Slot]] | None:
    """The open and the full slots of a business that takes orders now, or
    None when it does not (no request is taken and no email goes)."""
    if producer is None or not product_orders_enabled():
        return None
    row = order_settings(db, producer.id)
    if row is None or not takes_orders(producer, row):
        return None
    return open_and_full_slots(db, producer, row, now_utc)


def open_alert_count(db: Session, user_id: Any) -> int:
    return int(
        db.query(func.count(ProductOrderSlotAlert.id))
        .filter(ProductOrderSlotAlert.user_id == user_id)
        .scalar()
        or 0
    )


def my_alerts_for_producer(
    db: Session, user_id: Any, producer_id: Any
) -> list[ProductOrderSlotAlert]:
    return (
        db.query(ProductOrderSlotAlert)
        .filter(
            ProductOrderSlotAlert.user_id == user_id,
            ProductOrderSlotAlert.producer_id == producer_id,
        )
        .order_by(ProductOrderSlotAlert.slot_start)
        .all()
    )


def waiting_count(db: Session, producer_id: Any) -> int:
    """Buyers waiting for a full time of this business (the owner's sign
    that more hours would sell)."""
    return int(
        db.query(func.count(func.distinct(ProductOrderSlotAlert.user_id)))
        .filter(
            ProductOrderSlotAlert.producer_id == producer_id,
            ProductOrderSlotAlert.slot_start > _alert_now(),
        )
        .scalar()
        or 0
    )


def _drop_begun(db: Session, now_utc: datetime) -> int:
    """A slot that has begun can no longer be ordered: its requests go,
    with no email."""
    done = db.execute(
        delete(ProductOrderSlotAlert).where(ProductOrderSlotAlert.slot_start <= now_utc)
    )
    db.commit()
    return int(getattr(done, "rowcount", 0) or 0)


def _take(db: Session, ids: list[Any]) -> list[tuple[Any, datetime, datetime, str]]:
    """Delete these rows and return what was deleted. DELETE … RETURNING takes
    each row once, so two ticks at once cannot both email it."""
    taken = db.execute(
        delete(ProductOrderSlotAlert)
        .where(ProductOrderSlotAlert.id.in_(ids))
        .returning(
            ProductOrderSlotAlert.user_id,
            ProductOrderSlotAlert.slot_start,
            ProductOrderSlotAlert.slot_end,
            ProductOrderSlotAlert.fulfilment,
        )
    ).all()
    return [(row[0], row[1], row[2], str(row[3])) for row in taken]


def notify_for_producer(db: Session, producer: Producer, now_utc: datetime) -> int:
    """Owe one email per waiting buyer whose slot has room again. Decided by
    state, whatever freed it: an order cancelled, declined or expired, the
    owner raising the cap. Returns how many emails were owed."""
    state = menu_state(db, producer, now_utc)
    if state is None:
        return 0
    open_keys = {slot_key(slot) for slot in state[0]}
    waiting = (
        db.query(ProductOrderSlotAlert)
        .filter(ProductOrderSlotAlert.producer_id == producer.id)
        .all()
    )
    due = [row.id for row in waiting if row_key(row) in open_keys]
    if not due:
        db.rollback()
        return 0
    taken = _take(db, due)
    users = {
        u.id: u for u in db.query(User).filter(User.id.in_({t[0] for t in taken})).all()
    }
    business = str(producer.name)
    owed = 0
    for user_id, start, end, fulfilment in taken:
        buyer = users.get(user_id)
        if buyer is None or not buyer.email or not buyer.email_verified:
            continue
        locale = user_language(buyer)
        words = notice_words(locale)
        when = slot_text(start, end, str(fulfilment), words)
        link = _alert_page_url(str(producer.id), locale)
        enqueue_email(
            db,
            "slot_freed",
            str(buyer.email),
            _alert_subject(business, words),
            _alert_body(when, business, link, words),
            html=_alert_html(when, business, link, locale),
            test_cause=bool(getattr(producer, "is_test", False))
            or bool(getattr(buyer, "is_test", False)),
        )
        owed += 1
    db.commit()
    return owed


def notify_freed(db: Session, now_utc: datetime | None = None) -> int:
    """The order tick: drop requests whose slot has begun, then email the
    ones whose slot has room again, business by business."""
    now = now_utc or _alert_now()
    _drop_begun(db, now)
    producer_ids = [
        pid for (pid,) in db.query(ProductOrderSlotAlert.producer_id).distinct().all()
    ]
    owed = 0
    for producer_id in producer_ids:
        producer = db.get(Producer, producer_id)
        if producer is None:
            continue
        # One business that fails must not stop the others on every tick.
        try:
            owed += notify_for_producer(db, producer, now)
        except Exception as exc:  # noqa: BLE001 — logged, the next one runs
            db.rollback()
            capture_background_exception(exc, task="slot_alerts")
    return owed


# --- The email (texts: services/notice_copy*.py) -----------------------------


def _slot_local(value: datetime) -> datetime:
    return as_utc(value).astimezone(ISRAEL_TZ)


def slot_text(
    start: datetime, end: datetime, fulfilment: str, words: ModuleType
) -> str:
    """«יום חמישי 17.12, 11:00–12:00, איסוף» in Israel time."""
    s, e = _slot_local(start), _slot_local(end)
    kind = words.SLOT_KIND.get(fulfilment, "")
    text = f"{words.DAYS[s.weekday()]} {s.day}.{s.month}, {s:%H:%M}–{e:%H:%M}"
    return f"{text}, {kind}" if kind else text


def _alert_page_url(producer_id: str, locale: str) -> str:
    # The UUID route, not the slug: it always resolves (REUSES:
    # app/services/product_restock.py _page_url).
    return f"{language_site_url(locale)}/producer/{producer_id}"


def _alert_subject(business: str, words: ModuleType) -> str:
    return str(words.SLOT_SUBJECT.format(business=business))


def _alert_body(when: str, business: str, link: str, words: ModuleType) -> str:
    return (
        f"{words.SLOT_LEAD.format(business=business, when=when)}\n{words.SLOT_HOLD}\n\n"
        f"[{words.SLOT_BUTTON}]\n{link}\n\n{words.SLOT_ONCE}\n\n{words.SIGN_OFF}"
    )


def _alert_html(
    when: str, business: str, link: str, locale: str = DEFAULT_LANGUAGE
) -> str:
    words = notice_words(locale)
    b, w = html_escape(business), html_escape(when)
    para = f'style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 12px;"'
    small = f'style="color:{MUTED};font-size:13px;line-height:1.6;margin:0 0 12px;"'
    lead = words.SLOT_LEAD.format(business=b, when=w)
    return frame(
        words.SLOT_TITLE.format(business=b),
        f"<p {para}>{lead}</p><p {para}>{words.SLOT_HOLD}</p>",
        button(link, words.SLOT_BUTTON) + note_row(f"<p {small}>{words.SLOT_ONCE}</p>"),
        lang=locale,
    )
