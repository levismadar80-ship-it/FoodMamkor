"""
Module:   cart_reminder
Purpose:  The server copy of a signed-in buyer's cart, her consent to a
          reminder, and the one email about a cart she left at a business
          (Sapir 14/12/2026: email only, like Wolt and Etsy; WhatsApp costs).
Touches:  DB tables saved_carts, cart_reminder_consents,
          cart_reminder_past_consents; Resend through
          services/email.send_email_result (List-Unsubscribe headers).
Does NOT: run on a clock (services/cart_reminder_job.py), or read the
          browser's copy (frontend/lib/order-cart-saved.js). Never sends
          without a consent row in the current wording, or in one of
          CART_REMINDER_STILL_HOLD (saved_carts.py): a reminder to buy is
          advertising under s. 30A of the Communications Law, so it needs
          prior consent to advertising, the sender's name and contact,
          «פרסומת» at the start of the subject and a way out in every email.
Related:  app/models/saved_carts.py, app/routers/saved_carts.py,
          app/services/holiday_campaigns.py (the same s. 30A shape),
          app/services/mcp_orders.cart_link (the `?cart=` link the email uses)
History:  Refs MEH-4069 (creation, 14/12/2026; 27/12: an order she sent
          signed out, to her verified phone, also holds the reminder back)
"""

import logging
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from html import escape as html_escape
from typing import Any
from uuid import UUID

from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.data.site_languages import DEFAULT_LANGUAGE
from app.models.catalog import Product
from app.models.models import Producer, User
from app.models.product_orders import (
    ProductOrder,
    ProductOrderItem,
    ProductOrderNotification,
)
from app.models.saved_carts import (
    CART_REMINDER_CONSENT_VERSIONS,
    CART_REMINDER_STILL_HOLD,
    CartReminderConsent,
    CartReminderPastConsent,
    SavedCart,
)
from app.services.email_branding import MUTED, TEXT
from app.services.product_order_guards import order_settings
from app.services import email_link_token
from app.services.advertising_mail import ADVERTISING_REPLY_TO
from app.services.buyer_language import (
    notice_words,
    language_prefix,
    language_site_url,
    user_language,
    words_in,
)
from app.services.cart_order_by import cart_order_by
from app.services.email import idempotent_send, send_email_result
from app.services.email_layout import button, frame, keep_quantities, note_row
from app.services.mcp_orders import cart_link
from app.services.product_order_buyer_scope import verified_order_phone
from app.services.product_order_clock import rest_end_if_inside
from app.services.product_order_copy import order_item_text
from app.services.product_order_menu import (
    menu_product_clause,
    on_break_with_no_dates,
    takes_site_orders,
)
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
# «איך היה?» about an order (product_order_outbox) this close, before or after,
# holds the reminder back: one email a day, not two. Under TOO_OLD - QUIET_FOR,
# so a held cart still gets its reminder on a later run.
REVIEW_MAIL_APART = timedelta(hours=12)
EMAIL_KIND = "cart_reminder"
SHOWN_ITEMS = 3

UNSUBSCRIBE_SCOPE = "cart_reminder_unsubscribe"
UNSUBSCRIBE_PATH = "/unsubscribe/cart-reminders"
# `?from=` of the email's link (analytics.py `_ALLOWED_REFERRERS`).
LINK_TAG = "cart-reminder"
ONE_CLICK_PATH = "/cart-reminders/unsubscribe/one-click"

_UUID = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
# A line key the `?cart=` link can carry (frontend/lib/order-link.js LINE_RE):
# product, product~variant, or product~[variant]~<option ids joined by «.»>
# for a dish with add-ons (MEH-4467). Anything else stays out of the link.
_LINK_KEY = re.compile(
    rf"^({_UUID})(?:~({_UUID})?~({_UUID}(?:\.{_UUID})*)|~({_UUID}))?$"
)


# --- the server copy -----------------------------------------------------------


def save(db: Session, user_id: Any, producer_id: UUID, picks: dict[str, int]) -> bool:
    """Write her picks at this business; an empty cart deletes the row.
    False = she is at the cap and this would be a new cart (nothing written).
    Without her consent nothing is kept: only the reminder reads this table.
    A change keeps `reminded_at`: one reminder per cart, not per edit."""
    if not picks:
        forget(db, user_id, producer_id)
        return True
    if not has_consent(db, user_id):
        return True
    try:
        return _write_cart(db, user_id, producer_id, picks)
    except IntegrityError:
        # Two tabs wrote the first copy at once: the other insert won, so
        # this one is an edit of it.
        db.rollback()
        return _write_cart(db, user_id, producer_id, picks)


def _write_cart(
    db: Session, user_id: Any, producer_id: UUID, picks: dict[str, int]
) -> bool:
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


def _consent_holds() -> Any:
    """On, and given to a wording that says «פרסומת» (MEH-4467). DO NOT check
    `withdrawn_at` alone in a new query: a consent to an old wording is not one."""
    return and_(
        CartReminderConsent.withdrawn_at.is_(None),
        CartReminderConsent.consent_version.in_(
            (*CART_REMINDER_CONSENT_VERSIONS.values(), *CART_REMINDER_STILL_HOLD)
        ),
    )


def has_consent(db: Session, user_id: Any) -> bool:
    return (
        db.query(CartReminderConsent.user_id)
        .filter(CartReminderConsent.user_id == user_id, _consent_holds())
        .first()
        is not None
    )


def consent_source(wording: str) -> str | None:
    """The place whose current wording has this key; None = an old or unknown one."""
    for source, version in CART_REMINDER_CONSENT_VERSIONS.items():
        if version == wording:
            return source
    return None


def _keep_as_proof(db: Session, row: CartReminderConsent, now: datetime) -> None:
    """Copies the consent about to be written over, if a reminder went out
    under it. Without one there is nothing it would have to prove."""
    if row.last_reminded_at is None or row.last_reminded_at < row.created_at:
        return
    db.add(
        CartReminderPastConsent(
            user_id=row.user_id,
            consent_version=row.consent_version,
            given_at=row.created_at,
            ended_at=row.withdrawn_at or now,
        )
    )


def give_consent(db: Session, user_id: Any, source: str = "settings") -> None:
    """Idempotent while on: the time and wording of this consent are kept.
    After a withdrawal, or on a row that holds an old wording, it is a new
    consent, with its own time and wording."""
    version = CART_REMINDER_CONSENT_VERSIONS[source]
    row = db.get(CartReminderConsent, user_id)
    if row is None:
        db.add(CartReminderConsent(user_id=user_id, consent_version=version))
    elif not has_consent(db, user_id):
        now = utc_now()
        _keep_as_proof(db, row, now)
        row.withdrawn_at = None  # type: ignore[assignment]
        row.consent_version = version  # type: ignore[assignment]
        row.created_at = now  # type: ignore[assignment]
        # Carts kept under the old wording stopped following her page when it
        # changed (`save` writes nothing without consent), so they may be old.
        db.query(SavedCart).filter(SavedCart.user_id == user_id).delete(
            synchronize_session=False
        )
    else:
        return
    try:
        db.commit()
    except IntegrityError:
        db.rollback()  # a second tap at the same moment wrote it


def withdraw_consent(db: Session, user_id: Any) -> None:
    """Off, and her server carts go: nothing reads them any more. The row
    stays, marked, as the record of what she had agreed to."""
    db.query(CartReminderConsent).filter(
        CartReminderConsent.user_id == user_id,
        CartReminderConsent.withdrawn_at.is_(None),
    ).update({"withdrawn_at": utc_now()}, synchronize_session=False)
    db.query(SavedCart).filter(SavedCart.user_id == user_id).delete(
        synchronize_session=False
    )
    db.commit()


def reminder_unsubscribe_token(user_id: Any) -> str:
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
    account whose consent is on and not used in the last ONE_PER, whose
    address is verified and not blocked."""
    return (
        db.query(SavedCart)
        .join(CartReminderConsent, CartReminderConsent.user_id == SavedCart.user_id)
        .join(User, User.id == SavedCart.user_id)
        .filter(
            SavedCart.reminded_at.is_(None),
            _consent_holds(),
            _not_reminded_lately(now),
            SavedCart.updated_at <= now - QUIET_FOR,
            SavedCart.updated_at > now - TOO_OLD,
            User.email_verified.is_(True),
            User.is_blocked.isnot(True),
        )
        .order_by(SavedCart.updated_at)
        .all()
    )


def _not_reminded_lately(now: datetime) -> Any:
    return or_(
        CartReminderConsent.last_reminded_at.is_(None),
        CartReminderConsent.last_reminded_at <= now - ONE_PER,
    )


def _order_since(db: Session, cart: SavedCart, hers: Any) -> bool:
    return (
        db.query(ProductOrder.id)
        .filter(
            hers,
            ProductOrder.producer_id == cart.producer_id,
            ProductOrder.created_at >= cart.created_at,
        )
        .first()
        is not None
    )


def _ordered_since(db: Session, cart: SavedCart) -> bool:
    """She sent an order to this business from the account after starting the
    cart: the page clears the cart then, so a row left over is a missed clear."""
    return _order_since(db, cart, ProductOrder.user_id == cart.user_id)


def _maybe_ordered_since(db: Session, cart: SavedCart, user: User) -> bool:
    """An order sent signed out on the site, to her verified phone. A number
    can change hands, so this only holds the reminder back and the cart stays;
    that is why, unlike own_orders_clause, it takes orders made after she
    verified. One a business wrote down (source='owner') proved no phone."""
    phone = verified_order_phone(user)
    return phone is not None and _order_since(
        db,
        cart,
        and_(
            ProductOrder.user_id.is_(None),
            ProductOrder.source == "site",
            ProductOrder.customer_phone == phone,
        ),
    )


def _review_mail_near(db: Session, user_id: Any, now: datetime) -> bool:
    """A review request went to her, or is about to, whatever the business."""
    return (
        db.query(ProductOrderNotification.id)
        .join(ProductOrder, ProductOrder.id == ProductOrderNotification.order_id)
        .filter(
            ProductOrder.user_id == user_id,
            ProductOrderNotification.kind == "review_request",
            ProductOrderNotification.outcome.in_(("pending", "sent")),
            ProductOrderNotification.send_after > now - REVIEW_MAIL_APART,
            ProductOrderNotification.send_after < now + REVIEW_MAIL_APART,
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
    db: Session,
    producer: Producer,
    picks: dict[str, int],
    locale: str = DEFAULT_LANGUAGE,
) -> list[tuple[str, str, int]]:
    """(key, the line as an order writes it, qty) for every line still on the
    menu and in stock now, in the cart's order. Empty = nothing to remind her
    of."""
    ids = {pid for key in picks if (pid := _line_product_id(key)) is not None}
    if not ids:
        return []
    row = order_settings(db, producer.id)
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
            lines.append((key, _line_text(key, product, int(qty), locale), int(qty)))
    return lines


def _cart_products(
    lines: list[tuple[str, str, int]],
) -> list[tuple[UUID | None, UUID | None, int]]:
    """(product id, variant id, quantity) of each line key."""
    found = []
    for key, _, qty in lines:
        m = _LINK_KEY.match(key)
        size = (m[2] or m[4]) if m is not None else None
        found.append((_line_product_id(key), UUID(size) if size else None, qty))
    return found


def _line_text(
    key: str, product: Product, qty: int, locale: str = DEFAULT_LANGUAGE
) -> str:
    """The cart line in the order's own words: its weight for a weighed
    product, and the size she picked. The key is `product~size~add-ons`
    (frontend/lib/product-variants.js); the add-ons are not named here, the
    button opens the cart that shows them."""
    size = (key.split("~") + [""])[1].lower()
    names = {str(v.id): v.name for v in product.variants}
    return order_item_text(
        ProductOrderItem(
            name=product.name,
            qty=qty,
            price_unit=product.price_unit,
            variant_name=names.get(size),
        ),
        words_in(locale),
    )


# --- the email (texts: services/notice_copy*.py) -------------------------------


def _items_text(
    lines: list[tuple[str, str, int]], locale: str = DEFAULT_LANGUAGE
) -> str:
    shown = [line for _, line, _ in lines[:SHOWN_ITEMS]]
    more = len(lines) - SHOWN_ITEMS
    text = ", ".join(shown)
    return (
        str(notice_words(locale).CART_MORE.format(items=text, count=more))
        if more > 0
        else text
    )


def page_link(
    producer: Producer,
    lines: list[tuple[str, str, int]],
    locale: str = DEFAULT_LANGUAGE,
) -> str:
    """The business page with the cart in its `?cart=` query, so it fills on
    any device, not only the browser that kept it (lib/order-link.js)."""
    page = f"{language_site_url(locale)}/producer/{producer.id}"
    linked = []
    for key, _, qty in lines:
        if (m := _LINK_KEY.match(key)) is not None:
            variant = m[2] or m[4]
            linked.append(
                {
                    "product_id": m[1].lower(),
                    "variant_id": variant and variant.lower(),
                    "option_ids": m[3].lower().split(".") if m[3] else [],
                    "qty": qty,
                }
            )
    # `from`: the visit and the order it brings are counted as the email's.
    if not linked:
        return f"{page}?from={LINK_TAG}"
    return f"{cart_link(page, linked)}&from={LINK_TAG}"


def reminder_subject(business: str, locale: str = DEFAULT_LANGUAGE) -> str:
    return str(notice_words(locale).CART_SUBJECT.format(business=business))


@dataclass(frozen=True)
class Reminder:
    """What one email says."""

    business: str
    lines: list[tuple[str, str, int]]
    link: str
    stop_url: str
    # On the Israel clock; None = no closing time to state (cart_order_by).
    order_by: datetime | None = None


def _order_by_text(order_by: datetime | None, locale: str) -> str:
    """No year: the day is weeks away at most."""
    if order_by is None:
        return ""
    words = notice_words(locale)
    day = f"{words.DATED_DAYS[order_by.weekday()]}, {order_by:%d.%m}"
    return str(words.CART_ORDER_BY.format(day=day, time=f"{order_by:%H:%M}"))


def render_reminder(mail: Reminder, locale: str = DEFAULT_LANGUAGE) -> tuple[str, str]:
    """(plain, html). Plural address, as the site writes to buyers."""
    words = notice_words(locale)
    intro = words.CART_LEAD.format(
        business=mail.business, items=_items_text(mail.lines, locale)
    )
    paragraphs = [p for p in (intro, _order_by_text(mail.order_by, locale)) if p]
    plain = (
        "\n\n".join(paragraphs)
        + f"\n\n[{words.CART_BUTTON}]\n{mail.link}\n\n{words.CART_WHY}\n"
        f"{words.CART_STOP}: {mail.stop_url}\n\n{words.SENDER_LINE}"
        f"\n\n{words.SIGN_OFF}"
    )
    para = f'style="color:{TEXT};font-size:15px;line-height:1.7;margin:0 0 12px;"'
    small = f'style="color:{MUTED};font-size:13px;line-height:1.6;margin:0 0 12px;"'
    stop = (
        f'<a href="{html_escape(mail.stop_url)}" style="color:{MUTED};'
        f'text-decoration:underline;">{words.CART_STOP}</a>'
    )
    html = frame(
        words.CART_TITLE.format(business=html_escape(mail.business)),
        "".join(
            f"<p {para}>{html_escape(keep_quantities(text))}</p>" for text in paragraphs
        ),
        button(mail.link, words.CART_BUTTON)
        + note_row(
            f"<p {small}>{html_escape(words.CART_WHY)}</p><p {small}>{stop}</p>"
        ),
        footer_html=html_escape(words.SENDER_LINE),
        lang=locale,
    )
    return plain, html


def _claim_cart(db: Session, cart: SavedCart, now: datetime) -> datetime | None | bool:
    """Takes the account's week and the cart, each atomically, so two runs
    never send twice. False = someone else has them; otherwise the account's
    previous `last_reminded_at`, which `_release` puts back."""
    consent = db.get(CartReminderConsent, cart.user_id)
    before: datetime | None = (
        consent.last_reminded_at if consent is not None else None  # type: ignore[assignment]
    )
    week = (
        db.query(CartReminderConsent)
        .filter(
            CartReminderConsent.user_id == cart.user_id,
            _consent_holds(),
            _not_reminded_lately(now),
        )
        .update({"last_reminded_at": now}, synchronize_session=False)
    )
    taken = week and (
        db.query(SavedCart)
        .filter(SavedCart.id == cart.id, SavedCart.reminded_at.is_(None))
        .update(
            # updated_at is the buyer's last change (quiet hours, 14-day
            # purge); the column's onupdate would move it to the wall clock.
            {"reminded_at": now, "updated_at": SavedCart.updated_at},
            synchronize_session=False,
        )
    )
    if not taken:
        db.rollback()
        return False
    db.commit()
    return before


def _release(db: Session, cart: SavedCart, before: datetime | None) -> None:
    """Resend did not take it: the cart and the week are not spent, and the
    next hourly run tries again while the cart is under TOO_OLD."""
    db.query(SavedCart).filter(SavedCart.id == cart.id).update(
        {"reminded_at": None, "updated_at": SavedCart.updated_at},
        synchronize_session=False,
    )
    db.query(CartReminderConsent).filter(
        CartReminderConsent.user_id == cart.user_id
    ).update({"last_reminded_at": before}, synchronize_session=False)
    db.commit()


# Resend's answers that leave nothing sent and are worth another hour.
_RETRY = frozenset({"failed", "unconfigured"})


def _send(db: Session, cart: SavedCart, now: datetime) -> str:
    """What happened to one cart: sent / ordered / closed / empty /
    taken (this run's week or cart was claimed) or Resend's own outcome."""
    user = db.get(User, cart.user_id)
    if user is None or not user.email:
        return "taken"
    ordered = _ordered_since(db, cart)
    if ordered:
        forget(db, cart.user_id, cart.producer_id)  # type: ignore[arg-type]
    if ordered or _maybe_ordered_since(db, cart, user):
        return "ordered"
    producer = db.get(Producer, cart.producer_id)
    if (
        producer is None
        or not takes_site_orders(db, producer)
        or on_break_with_no_dates(db, producer, now)
    ):
        return "closed"
    locale = user_language(user)
    lines = orderable_lines(db, producer, dict(cart.picks or {}), locale)
    if not lines:
        return "empty"
    order_by = cart_order_by(db, producer, _cart_products(lines), now)
    before = _claim_cart(db, cart, now)
    if before is False:
        return "taken"
    token = reminder_unsubscribe_token(user.id)
    business = str(producer.name)
    plain, html = render_reminder(
        Reminder(
            business,
            lines,
            page_link(producer, lines, locale),
            email_link_token.token_page(
                language_prefix(locale) + UNSUBSCRIBE_PATH, token
            ),
            order_by,
        ),
        locale,
    )
    # A failed send is released and tried again; one that timed out may have left.
    with idempotent_send(f"cart-reminder/{cart.id}"):
        outcome = send_email_result(
            str(user.email),
            reminder_subject(business, locale),
            plain,
            html=html,
            test_cause=bool(user.is_test) or bool(getattr(producer, "is_test", False)),
            kind=EMAIL_KIND,
            headers=email_link_token.one_click_headers(ONE_CLICK_PATH, token),
            reply_to=ADVERTISING_REPLY_TO,
        )
    if outcome in _RETRY:
        _release(db, cart, before)  # type: ignore[arg-type]
    return outcome


def send_due_reminders(db: Session, now: datetime | None = None) -> dict[str, int]:
    """One pass. Nothing on Shabbat or a festival: the cart keeps, and the
    next run after it ends picks it up while it is under TOO_OLD."""
    now = now or utc_now()
    counters: dict[str, int] = {}
    if rest_end_if_inside(now) is not None:
        return {"rest": 1}
    for cart in _due_carts(db, now):
        try:
            near = _review_mail_near(db, cart.user_id, now)
            outcome = "later" if near else _send(db, cart, now)
        except Exception:  # noqa: BLE001 — one cart never stops the rest
            db.rollback()
            log.exception("[CART-REMINDER] one cart raised")
            outcome = "error"
        counters[outcome] = counters.get(outcome, 0) + 1
    return counters
