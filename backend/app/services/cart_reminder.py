"""
Module:   cart_reminder
Purpose:  The server copy of a signed-in buyer's cart, her consent to a
          reminder, and the one email about a cart she left at a business
          (Sapir 14/12/2026: email only, like Wolt and Etsy; WhatsApp costs).
Touches:  DB tables saved_carts, cart_reminder_consents; Resend through
          services/email.send_email_result (List-Unsubscribe headers).
Does NOT: run on a clock (services/cart_reminder_job.py), or read the
          browser's copy (frontend/lib/order-cart-saved.js). Never sends
          without a consent row: a reminder to buy is a commercial message
          under s. 30A of the Communications Law, so it needs prior consent,
          «פרסומת» at the start of the subject and a way out in every email.
Related:  app/models/saved_carts.py, app/routers/saved_carts.py,
          app/services/holiday_campaigns.py (the same s. 30A shape),
          app/services/mcp_orders.cart_link (the `?cart=` link the email uses)
History:  Refs MEH-4069 (creation, 14/12/2026)
"""

import logging
import re
from datetime import datetime, timedelta
from html import escape as html_escape
from typing import Any
from urllib.parse import urlencode
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models.catalog import Product
from app.models.models import Producer, User
from app.models.product_orders import ProducerOrderSettings, ProductOrder
from app.models.saved_carts import (
    CART_REMINDER_CONSENT_VERSION,
    CartReminderConsent,
    SavedCart,
)
from app.services import email_link_token
from app.services.email import send_email_result
from app.services.email_layout import button, frame, note_row
from app.services.product_order_clock import rest_end_if_inside
from app.services.product_order_menu import menu_product_clause, takes_site_orders
from app.services.product_variants import has_stock
from app.utils.clock import utc_now

log = logging.getLogger(__name__)

# Carts one account may keep on the server (MEH-3022: nothing grows without
# bound). A buyer with more open carts than this is not a buyer.
MAX_SAVED_CARTS_PER_USER = 30
# How long a cart sits untouched before the reminder. Vendors suggest one
# hour; an order here is for a day ahead, so three hours is not late and
# reads less like being watched.
QUIET_FOR = timedelta(hours=3)
# The browser forgets a cart after 7 days; past two days the reminder is
# about a week that has moved on, so it is not sent.
TOO_OLD = timedelta(hours=48)
# At most one reminder per account in this span, whatever the number of carts.
ONE_PER = timedelta(days=7)
EMAIL_KIND = "cart_reminder"
SHOWN_ITEMS = 3

# s. 30A(e): a commercial message says «פרסומת» at the start of its subject.
# DO NOT drop it: the reminder asks her to buy (holiday_campaigns.py does the same).
ADVERTISING_PREFIX = "פרסומת: "
UNSUBSCRIBE_SCOPE = "cart_reminder_unsubscribe"
UNSUBSCRIBE_PATH = "/unsubscribe/cart-reminders"
ONE_CLICK_PATH = "/cart-reminders/unsubscribe/one-click"

_UUID = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
# A line key the `?cart=` link can carry: product, or product~variant
# (frontend/lib/order-link.js LINE_RE). A line with dish options has a third
# part and stays out of the link (it is still in the browser's copy).
_LINK_KEY = re.compile(rf"^({_UUID})(?:~({_UUID}))?$")


# --- the server copy -----------------------------------------------------------


def save(db: Session, user_id: Any, producer_id: UUID, picks: dict[str, int]) -> bool:
    """Write her picks at this business; an empty cart deletes the row.
    False = she is at the cap and this would be a new cart (nothing written).
    A change keeps `reminded_at`: one reminder per cart, not per edit."""
    if not picks:
        forget(db, user_id, producer_id)
        return True
    row = (
        db.query(SavedCart)
        .filter(SavedCart.user_id == user_id, SavedCart.producer_id == producer_id)
        .first()
    )
    if row is None:
        count = db.query(func.count(SavedCart.id)).filter(SavedCart.user_id == user_id)
        if int(count.scalar() or 0) >= MAX_SAVED_CARTS_PER_USER:
            return False
        db.add(SavedCart(user_id=user_id, producer_id=producer_id, picks=picks))
    else:
        row.picks = picks  # type: ignore[assignment]
        row.updated_at = utc_now()  # type: ignore[assignment]
    db.commit()
    return True


def forget(db: Session, user_id: Any, producer_id: UUID) -> None:
    db.query(SavedCart).filter(
        SavedCart.user_id == user_id, SavedCart.producer_id == producer_id
    ).delete(synchronize_session=False)
    db.commit()


# --- consent -------------------------------------------------------------------


def has_consent(db: Session, user_id: Any) -> bool:
    return db.get(CartReminderConsent, user_id) is not None


def give_consent(db: Session, user_id: Any) -> None:
    """Idempotent. Keeps the first row: the proof is when she first agreed."""
    if not has_consent(db, user_id):
        db.add(
            CartReminderConsent(
                user_id=user_id, consent_version=CART_REMINDER_CONSENT_VERSION
            )
        )
        db.commit()


def withdraw_consent(db: Session, user_id: Any) -> None:
    db.query(CartReminderConsent).filter(CartReminderConsent.user_id == user_id).delete(
        synchronize_session=False
    )
    db.commit()


def reminder_stop_token(user_id: Any) -> str:
    return email_link_token.sign_link(UNSUBSCRIBE_SCOPE, str(user_id))


def withdraw_by_token(db: Session, token: str) -> bool:
    """The email's way out. False = a bad token. Idempotent, and silent about
    an account that is gone."""
    sub = email_link_token.read_link(UNSUBSCRIBE_SCOPE, token)
    if sub is None:
        return False
    try:
        user_id = UUID(sub)
    except ValueError:
        return False
    withdraw_consent(db, user_id)
    return True


# --- who is due ----------------------------------------------------------------


def _due_carts(db: Session, now: datetime) -> list[SavedCart]:
    """Carts untouched for QUIET_FOR but not TOO_OLD, never reminded, of an
    account that consented, whose address is verified and not blocked."""
    return (
        db.query(SavedCart)
        .join(CartReminderConsent, CartReminderConsent.user_id == SavedCart.user_id)
        .join(User, User.id == SavedCart.user_id)
        .filter(
            SavedCart.reminded_at.is_(None),
            SavedCart.updated_at <= now - QUIET_FOR,
            SavedCart.updated_at > now - TOO_OLD,
            User.email_verified.is_(True),
            User.is_blocked.isnot(True),
        )
        .order_by(SavedCart.updated_at)
        .all()
    )


def _reminded_lately(db: Session, user_id: Any, now: datetime) -> bool:
    return (
        db.query(SavedCart.id)
        .filter(SavedCart.user_id == user_id, SavedCart.reminded_at > now - ONE_PER)
        .first()
        is not None
    )


def _ordered_since(db: Session, cart: SavedCart) -> bool:
    """She sent an order to this business after starting the cart: the page
    clears the cart then, so a row left over means a missed clear."""
    return (
        db.query(ProductOrder.id)
        .filter(
            ProductOrder.user_id == cart.user_id,
            ProductOrder.producer_id == cart.producer_id,
            ProductOrder.created_at >= cart.created_at,
        )
        .first()
        is not None
    )


def _line_product_id(key: str) -> UUID | None:
    try:
        return UUID(key.split("~", 1)[0])
    except ValueError:
        return None


def orderable_lines(
    db: Session, producer: Producer, picks: dict[str, int]
) -> list[tuple[str, str, int]]:
    """(key, product name, qty) for every line still on the menu and in stock
    now, in the cart's order. Empty = nothing to remind her of."""
    ids = {pid for key in picks if (pid := _line_product_id(key)) is not None}
    if not ids:
        return []
    row = (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id == producer.id)
        .first()
    )
    alcohol = bool(row is not None and row.alcohol_licensed)
    products: dict[Any, Product] = {
        p.id: p
        for p in db.query(Product)
        .filter(
            Product.id.in_(ids),
            Product.producer_id == producer.id,
            menu_product_clause(alcohol),
        )
        .all()
        if has_stock(p)
    }
    lines = []
    for key, qty in picks.items():
        product = products.get(_line_product_id(key))
        if product is not None:
            lines.append((key, str(product.name), int(qty)))
    return lines


# --- the email (copy under Sapir's «מאשרת לעשות הכל בנוסף», 14/12) -------------


def _items_text(lines: list[tuple[str, str, int]]) -> str:
    shown = [
        f"{name} ×{qty}" if qty > 1 else name for _, name, qty in lines[:SHOWN_ITEMS]
    ]
    more = len(lines) - SHOWN_ITEMS
    text = ", ".join(shown)
    return f"{text} ועוד {more}" if more > 0 else text


def page_link(producer: Producer, lines: list[tuple[str, str, int]]) -> str:
    """The business page with the cart in its `?cart=` query, so it fills on
    any device, not only the browser that kept it (lib/order-link.js)."""
    base = settings.frontend_url.rstrip("/")
    page = f"{base}/producer/{producer.id}"
    parts = [f"{key.lower()}:{qty}" for key, _, qty in lines if _LINK_KEY.match(key)]
    return f"{page}?cart={','.join(parts)}" if parts else page


def reminder_subject(business: str) -> str:
    return f"{ADVERTISING_PREFIX}ההזמנה שהתחלתם אצל {business} עוד מחכה"


def render_reminder(
    business: str, lines: list[tuple[str, str, int]], link: str, stop_url: str
) -> tuple[str, str]:
    """(plain, html). Plural address, as the site writes to buyers."""
    items = _items_text(lines)
    intro = (
        f"בחרתם אצל {business}: {items}. ההזמנה עוד לא נשלחה, והבחירה שלכם שמורה בסל."
    )
    why = "קיבלתם את המייל הזה כי ביקשתם תזכורת על הזמנה שלא נשלחה. זו התזכורת היחידה על הסל הזה."
    # s. 30A: an advertisement names its sender and how to reach it, and the
    # refusal can go by email too, not only through the link.
    sender = _sender_line()
    plain = (
        f"{intro}\n\n[להמשיך להזמנה]\n{link}\n\n{why}\n"
        f"להפסקת התזכורות: {stop_url}\n{sender}\n\nצוות מהמקור"
    )
    para = 'style="color:#1C1A17;font-size:15px;line-height:1.7;margin:0 0 12px;"'
    small = 'style="color:#5C584F;font-size:13px;line-height:1.6;margin:0 0 12px;"'
    stop = (
        f'<a href="{html_escape(stop_url)}" style="color:#5C584F;'
        f'text-decoration:underline;">להפסקת התזכורות</a>'
    )
    html = frame(
        f"ההזמנה שהתחלתם אצל {html_escape(business)} עוד מחכה",
        f"<p {para}>{html_escape(intro)}</p>",
        button(link, "להמשיך להזמנה")
        + note_row(
            f"<p {small}>{html_escape(why)}</p><p {small}>{stop}</p>"
            f"<p {small}>{html_escape(sender)}</p>"
        ),
    )
    return plain, html


def _sender_line() -> str:
    """The advertiser and a way to reach it (s. 30A): the site's public inbox."""
    inbox = settings.contact_email or settings.admin_email
    if not inbox:
        return "נשלח מאת מהמקור."
    return f"נשלח מאת מהמקור. אפשר גם לבקש להפסיק בכתיבה אל {inbox}."


def _stop_url(token: str) -> str:
    base = settings.frontend_url.rstrip("/")
    return f"{base}{UNSUBSCRIBE_PATH}?{urlencode({'token': token})}"


def reminder_stop_headers(token: str) -> dict[str, str]:
    """RFC 8058 one-click, so the mail client offers its own button."""
    # REUSES: services/order_destination_outbox.py _unsubscribe_headers.
    base = settings.frontend_url.rstrip("/")
    return {
        "List-Unsubscribe": f"<{base}/api{ONE_CLICK_PATH}?{urlencode({'token': token})}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }


def _claim_cart(db: Session, cart: SavedCart, now: datetime) -> bool:
    """reminded_at NULL → now, atomically, so two runs never send one cart."""
    n = (
        db.query(SavedCart)
        .filter(SavedCart.id == cart.id, SavedCart.reminded_at.is_(None))
        .update({"reminded_at": now}, synchronize_session=False)
    )
    db.commit()
    return bool(n)


def _send(db: Session, cart: SavedCart, now: datetime) -> str:
    """What happened to one cart: sent / ordered / closed / empty / lately /
    taken (another run claimed it) or Resend's own outcome."""
    if _reminded_lately(db, cart.user_id, now):
        return "lately"
    if _ordered_since(db, cart):
        forget(db, cart.user_id, cart.producer_id)  # type: ignore[arg-type]
        return "ordered"
    producer = db.get(Producer, cart.producer_id)
    if producer is None or not takes_site_orders(db, producer):
        return "closed"
    lines = orderable_lines(db, producer, dict(cart.picks or {}))
    if not lines:
        return "empty"
    user = db.get(User, cart.user_id)
    if user is None or not user.email or not _claim_cart(db, cart, now):
        return "taken"
    token = reminder_stop_token(user.id)
    business = str(producer.name)
    plain, html = render_reminder(
        business, lines, page_link(producer, lines), _stop_url(token)
    )
    return send_email_result(
        str(user.email),
        reminder_subject(business),
        plain,
        html=html,
        test_cause=bool(user.is_test) or bool(getattr(producer, "is_test", False)),
        kind=EMAIL_KIND,
        headers=reminder_stop_headers(token),
    )


def send_due_reminders(db: Session, now: datetime | None = None) -> dict[str, int]:
    """One pass. Nothing on Shabbat or a festival: the cart keeps, and the
    next run after it ends picks it up while it is under TOO_OLD."""
    now = now or utc_now()
    counters: dict[str, int] = {}
    if rest_end_if_inside(now) is not None:
        return {"rest": 1}
    for cart in _due_carts(db, now):
        try:
            outcome = _send(db, cart, now)
        except Exception:  # noqa: BLE001 — one cart never stops the rest
            db.rollback()
            log.exception("[CART-REMINDER] one cart raised")
            outcome = "error"
        counters[outcome] = counters.get(outcome, 0) + 1
    return counters
