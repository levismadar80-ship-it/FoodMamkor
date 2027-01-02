"""
Module:   product_restock
Purpose:  «לעדכן אותי» (MEH-4000 follow-up, Sapir 29/11): who may ask to hear
          when a product is back, how many wait for each product, and the one
          email each of them gets when the owner puts it back in stock.
Touches:  DB table product_restock_requests (insert, delete) and email_outbox
          (services/email_outbox.enqueue_email, sent by its drain).
Does NOT: decide what "in stock" means (services/product_options.is_in_stock)
          or what is on the order menu (services/product_order_menu). Does
          NOT react to daily stock: a product sold out only for today has
          in_stock true and gets no button and no email.
Related:  app/models/product_restock.py, app/routers/product_restock.py,
          app/routers/product_order_offer.put_product_ordering and
          app/routers/product_variants.put_product_variants and
          app/routers/product_orders.put_my_order_settings and
          app/services/catalog_ingest.ingest_snapshot (the writes that can
          bring a product back), app/startup.py (the order tick runs
          take_due_all)
History:  MEH-4000 follow-up (creation, 29/11/2026; copy under Sapir's
          «מאשרת כל מה שתחליט», 29/11 19:10); rule-5a review 30/11 (decide
          by state, outbox, verified recipients only, neutral subject);
          MEH-4467 (the email in the language of the site she uses)
"""

import logging
from html import escape as html_escape
from types import ModuleType
from typing import Any

from sqlalchemy import delete, func
from sqlalchemy.orm import Session

from app.models.catalog import Product
from app.models.models import Producer, User
from app.models.product_restock import ProductRestockRequest
from app.services.email_branding import MUTED, TEXT
from app.services.buyer_language import notice_words, language_site_url, user_language
from app.services.email_outbox import enqueue_email
from app.services.email_layout import button, frame, note_row
from app.services.hebrew_calendar import is_rest_day
from app.services.product_order_guards import (
    order_settings,
    product_orders_enabled,
)
from app.services.product_order_menu import (
    menu_product_clause,
    on_break_with_no_dates,
    takes_orders,
)
from app.services.kashrut_claim_words import public_product_name  # MEH-2572
from app.services.outbound_guard import scheduled_send_blocked
from app.services.product_options import is_in_stock
from app.utils.clock import ISRAEL_TZ, utc_now

log = logging.getLogger(__name__)

# Open requests one account may hold (MEH-3022: nothing grows without bound).
MAX_OPEN_RESTOCK_REQUESTS = 50


def on_open_menu(db: Session, product: Product) -> bool:
    """The product is on the order menu of a business that takes orders now:
    the only place «לעדכן אותי» is shown, and the only case an email goes."""
    if not product_orders_enabled():
        return False
    producer = db.get(Producer, product.producer_id)
    row = order_settings(db, product.producer_id)
    if row is None or not takes_orders(producer, row):
        return False
    clause = menu_product_clause(bool(row.alcohol_licensed))
    return (
        db.query(Product.id).filter(Product.id == product.id, clause).first()
        is not None
    )


def can_request(db: Session, product: Product) -> bool:
    """Sold out by the owner (or every variant out), on an open menu."""
    return not is_in_stock(product) and on_open_menu(db, product)


def open_count(db: Session, user_id: Any) -> int:
    return int(
        db.query(func.count(ProductRestockRequest.id))
        .filter(ProductRestockRequest.user_id == user_id)
        .scalar()
        or 0
    )


def waiting_counts(db: Session, product_ids: list[Any]) -> dict[Any, int]:
    """Product id → buyers waiting for it. One query for the owner's list."""
    if not product_ids:
        return {}
    rows = (
        db.query(ProductRestockRequest.product_id, func.count(ProductRestockRequest.id))
        .filter(ProductRestockRequest.product_id.in_(product_ids))
        .group_by(ProductRestockRequest.product_id)
        .all()
    )
    return {pid: int(n) for pid, n in rows}


def mine_for_producer(db: Session, user_id: Any, producer_id: Any) -> list[Any]:
    """The products of one business this account waits for."""
    rows = (
        db.query(ProductRestockRequest.product_id)
        .join(Product, Product.id == ProductRestockRequest.product_id)
        .filter(
            ProductRestockRequest.user_id == user_id,
            Product.producer_id == producer_id,
        )
        .all()
    )
    return [pid for (pid,) in rows]


def take_due(db: Session, product: Product) -> int:
    """Called after any owner save that can bring a product back (its ordering
    fields, its variants, the business's order settings). When the product is
    in stock and on an open menu, delete its requests and owe one email per
    waiting buyer, in one transaction (services/email_outbox: a lost send is
    retried, never dropped). Decided by state, not by «was it out a moment
    ago», so a request kept while ordering was off goes out when ordering
    reopens (rule-5a review, 30/11). DELETE … RETURNING takes each row once,
    so two racing saves cannot both send it. Returns how many were owed."""
    if not is_in_stock(product) or not on_open_menu(db, product):
        return 0
    producer = db.get(Producer, product.producer_id)
    # A vacation with nothing to order: the requests wait for take_due_all.
    if producer is not None and on_break_with_no_dates(db, producer, utc_now()):
        return 0
    taken = db.execute(
        delete(ProductRestockRequest)
        .where(ProductRestockRequest.product_id == product.id)
        .returning(ProductRestockRequest.user_id)
    ).all()
    if not taken:
        db.rollback()
        return 0
    business = str(producer.name) if producer is not None else ""
    test_cause = bool(getattr(producer, "is_test", False))
    users = db.query(User).filter(User.id.in_([uid for (uid,) in taken])).all()
    name = public_product_name(product)  # MEH-2572
    owed = 0
    for buyer in users:
        if not buyer.email or not buyer.email_verified:
            continue
        locale = user_language(buyer)
        words = notice_words(locale)
        link = _page_url(str(product.producer_id), locale)
        enqueue_email(
            db,
            "back_in_stock",
            str(buyer.email),
            _restock_subject(name, business, words),
            _restock_body(name, business, link, words),
            html=_restock_html(name, business, link, locale),
            test_cause=test_cause or bool(getattr(buyer, "is_test", False)),
        )
        owed += 1
    db.commit()
    return owed


def take_due_for_producer(db: Session, producer_id: Any) -> int:
    """The order settings were saved: ordering may have just reopened, so every
    product of this business that buyers wait for gets take_due. One that
    fails is logged and keeps its requests for the next save or sync; the
    others still go out."""
    waited = (
        db.query(Product)
        .join(ProductRestockRequest, ProductRestockRequest.product_id == Product.id)
        .filter(Product.producer_id == producer_id)
        .distinct()
        .all()
    )
    return _take_each(db, waited)


def _take_each(db: Session, waited: list[Product]) -> int:
    owed = 0
    for product in waited:
        try:
            owed += take_due(db, product)
        except Exception:  # noqa: BLE001 — one product never stops the rest
            db.rollback()
            log.exception("[RESTOCK] one product raised")
    return owed


# The tick's own emails go out from this hour, Israel time.
TICK_SEND_FROM_HOUR = 9


def _quiet_now() -> bool:
    """A rest day, or before the morning. Only the tick asks: an owner's own
    save tells the buyers at once (take_due)."""
    local = utc_now().astimezone(ISRAEL_TZ)
    return local.hour < TICK_SEND_FROM_HOUR or is_rest_day(local.date())


def take_due_all(db: Session) -> int:
    """The order tick: take_due for every product somebody waits for. A
    vacation can end with no owner save (its date passes), or by a save that
    touches no product."""
    if scheduled_send_blocked():  # nothing would be queued: keep the requests
        return 0
    if _quiet_now():  # nobody saved anything: the email waits for the morning
        return 0
    waited = db.query(Product).filter(
        Product.id.in_(db.query(ProductRestockRequest.product_id))
    )
    return _take_each(db, waited.all())


# --- The email (texts: services/notice_copy*.py) -----------------------------


def _page_url(producer_id: str, locale: str) -> str:
    # The UUID route, not the slug: it always resolves (REUSES:
    # app/services/delivery_waitlist.py:185).
    return f"{language_site_url(locale)}/producer/{producer_id}"


def _restock_subject(product: str, business: str, words: ModuleType) -> str:
    return str(words.RESTOCK_TITLE.format(product=product, business=business))


def _restock_body(product: str, business: str, link: str, words: ModuleType) -> str:
    return (
        f"{words.RESTOCK_LEAD.format(product=product, business=business)}\n\n"
        f"[{words.RESTOCK_BUTTON.format(business=business)}]\n{link}\n\n"
        f"{words.RESTOCK_ONCE}\n\n{words.SIGN_OFF}"
    )


def _restock_html(product: str, business: str, link: str, locale: str) -> str:
    words = notice_words(locale)
    p, b = html_escape(product), html_escape(business)
    para = f'style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 12px;"'
    small = f'style="color:{MUTED};font-size:13px;line-height:1.6;margin:0 0 12px;"'
    return frame(
        words.RESTOCK_TITLE.format(product=p, business=b),
        f"<p {para}>{words.RESTOCK_LEAD.format(product=p, business=b)}</p>",
        button(link, words.RESTOCK_BUTTON.format(business=business))
        + note_row(f"<p {small}>{words.RESTOCK_ONCE}</p>"),
        lang=locale,
    )
