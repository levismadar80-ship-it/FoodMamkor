"""
Module:   rescue_no_show
Purpose:  MEH-3226 (D4 of the 14/11 grill retro) — the buyer hears about
          every no-show the business marks, so a block never arrives as a
          surprise: the first mail says what two no-shows do, the second
          says the block is on now. Both carry «כתבו לנו» to /contact.
          Copy approved word for word by Sapir 14/11.
Touches:  rescue_orders + rescue_offers + users (read, while the request's
          Session is open); Resend via send_email (background task).
          MEH-3225: the count also reads the hashed no-shows a deleted
          account left behind (rescue_no_show_tombstones), so deleting the
          account and signing up again with the same email does not lift the
          block; ``record_tombstones`` writes them at deletion.
Does NOT: mark the no-show — routers/rescue.py (mark_no_show) does. Does not
          release a block; the admin route clear_no_show_block does. Does not
          purge old tombstones; services/retention_purge.py does.
Related:  routers/rescue.py::mark_no_show · services/rescue_emails.py (the
          other buyer emails)
History:  MEH-3226 (creation) · MEH-3225 (tombstones survive deletion)
"""

from __future__ import annotations

import hashlib
import hmac
from datetime import date, datetime, timedelta
from html import escape as html_escape
from typing import Any
from uuid import UUID

from fastapi import BackgroundTasks
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.config import settings
from app.models import RescueNoShowTombstone, RescueOffer, RescueOrder, User
from app.services.booking_still_true import cause_ref
from app.services.buyer_language import (
    CustomerEmail,
    booking_words,
    email_language,
    language_site_url,
    notice_day,
)
from app.services.email_branding import BRAND
from app.services.email import send_email
from app.services.registration_emails import customer_shell
from app.models.utc_datetime import as_utc
from app.utils.clock import ISRAEL_TZ, utc_now

# The pilot's no-show rule: the SECOND no-show inside this window blocks new
# reservations. Moved here from routers/rescue.py (which re-exports both) so
# the buyer gate and /admin/users count the same thing (MEH-3226).
NO_SHOW_BLOCK_AT = 2
NO_SHOW_WINDOW_DAYS = 30


def email_hash(email: str) -> str:
    """Keyed hash of a normalised email (MEH-3225). Keyed with the app secret,
    so the table cannot be reversed by hashing a list of known addresses."""
    normal = (email or "").strip().lower()
    return hmac.new(
        settings.secret_key.encode(),
        b"rescue-no-show:" + normal.encode(),
        hashlib.sha256,
    ).hexdigest()


def _counting_filter(cutoff: datetime) -> Any:
    """A no-show counts while its pickup ended inside the window and after the
    buyer's last admin release."""
    return (
        RescueOffer.pickup_end >= cutoff,
        or_(
            User.rescue_block_cleared_at.is_(None),
            RescueOffer.pickup_end > User.rescue_block_cleared_at,
        ),
    )


def active_no_show_counts(db: Session, user_ids: list[UUID]) -> dict[Any, int]:
    """No-shows still counting against each buyer — the one authority the
    reserve gate (routers/rescue.py::_active_no_shows) and the admin list
    share. Windowed on the orders, not ``users.rescue_no_show_count`` (no
    window); a no-show whose pickup ended before ``rescue_block_cleared_at``
    no longer counts, which is how an admin releases a buyer. MEH-3225: plus
    the tombstones a deleted account with the same email left, under the same
    window and release. Users with none are absent from the result."""
    if not user_ids:
        return {}
    cutoff = utc_now() - timedelta(days=NO_SHOW_WINDOW_DAYS)
    rows = (
        db.query(RescueOrder.user_id, func.count(RescueOrder.id))
        .join(RescueOffer, RescueOrder.offer_id == RescueOffer.id)
        .join(User, RescueOrder.user_id == User.id)
        .filter(
            RescueOrder.user_id.in_(user_ids),
            RescueOrder.status == "no_show",
            *_counting_filter(cutoff),
        )
        .group_by(RescueOrder.user_id)
        .all()
    )
    counts: dict[Any, int] = {uid: int(n) for uid, n in rows}
    for uid, n in _tombstone_counts(db, user_ids, cutoff).items():
        counts[uid] = counts.get(uid, 0) + n
    return counts


def _tombstone_counts(
    db: Session, user_ids: list[UUID], cutoff: datetime
) -> dict[Any, int]:
    users = (
        db.query(User.id, User.email, User.rescue_block_cleared_at)
        .filter(User.id.in_(user_ids), User.email.isnot(None))
        .all()
    )
    by_hash: dict[str, list[tuple[Any, Any]]] = {}
    for uid, email, cleared in users:
        by_hash.setdefault(email_hash(str(email)), []).append((uid, cleared))
    if not by_hash:
        return {}
    stones = (
        db.query(RescueNoShowTombstone.email_hash, RescueNoShowTombstone.pickup_end)
        .filter(
            RescueNoShowTombstone.email_hash.in_(list(by_hash)),
            RescueNoShowTombstone.pickup_end >= cutoff,
        )
        .all()
    )
    out: dict[Any, int] = {}
    for h, pickup_end in stones:
        for uid, cleared in by_hash[h]:
            if cleared is None or pickup_end > cleared:
                out[uid] = out.get(uid, 0) + 1
    return out


def _order_ends(db: Session, user: User, cutoff: datetime) -> list[datetime]:
    """The pickup end of each no-show order still counting against ``user``."""
    rows = (
        db.query(RescueOffer.pickup_end)
        .join(RescueOrder, RescueOrder.offer_id == RescueOffer.id)
        .join(User, RescueOrder.user_id == User.id)
        .filter(
            RescueOrder.user_id == user.id,
            RescueOrder.status == "no_show",
            *_counting_filter(cutoff),
        )
    )
    return [end for (end,) in rows]


def record_tombstones(db: Session, user: User) -> int:
    """MEH-3225: before ``user`` is deleted, keep each no-show still counting
    against her as (email hash, pickup_end). Nothing else is kept. The caller
    commits (with the deletion). Returns how many rows were added.

    MEH-4467: only on a verified address. Reserving needs one, so an account
    with no-shows and an unverified address moved to it later, and it may be
    another person's: she is not blocked for them."""
    if not user.email or not user.email_verified:
        return 0
    cutoff = utc_now() - timedelta(days=NO_SHOW_WINDOW_DAYS)
    ends = _order_ends(db, user, cutoff)
    # Tombstones she inherited from an earlier deleted account stay as they
    # are: same hash, so they still count for the next account.
    digest = email_hash(str(user.email))
    for pickup_end in ends:
        db.add(RescueNoShowTombstone(email_hash=digest, pickup_end=pickup_end))
    return len(ends)


def block_ends_on(db: Session, user: User) -> date | None:
    """MEH-4467: the first whole Israel day on which ``user`` may reserve
    again, or None when nothing blocks her. The block holds while
    NO_SHOW_BLOCK_AT no-shows are inside the window, so it ends when the
    NO_SHOW_BLOCK_AT-th newest leaves it."""
    cutoff = utc_now() - timedelta(days=NO_SHOW_WINDOW_DAYS)
    ends = _order_ends(db, user, cutoff) + _tombstone_ends(db, user, cutoff)
    if len(ends) < NO_SHOW_BLOCK_AT:
        return None
    leaves = sorted(ends, reverse=True)[NO_SHOW_BLOCK_AT - 1] + timedelta(
        days=NO_SHOW_WINDOW_DAYS
    )
    # The hour is mid-day, so the first whole free day is the next one.
    day: date = as_utc(leaves).astimezone(ISRAEL_TZ).date()
    return day + timedelta(days=1)


def _tombstone_ends(db: Session, user: User, cutoff: datetime) -> list[datetime]:
    if not user.email:
        return []
    cleared = user.rescue_block_cleared_at
    rows = db.query(RescueNoShowTombstone.pickup_end).filter(
        RescueNoShowTombstone.email_hash == email_hash(str(user.email)),
        RescueNoShowTombstone.pickup_end >= cutoff,
    )
    return [end for (end,) in rows if cleared is None or end > cleared]


def send_no_show_email(  # noqa: PLR0913 — plain data for a BackgroundTasks mail
    to: str,
    producer_name: str,
    day: date,
    *,
    active: int,
    open_again: date | None = None,
    test_cause: bool = False,
    about: str | None = None,
) -> None:
    """One mail per no-show; ``active`` = no-shows counting after this one.
    Below the block: the warning. Exactly at it: the block is on. Past it (a
    buyer who held several bags before the block): the rule sentence only —
    «השנייה» would be wrong (stronger-model ruling 14/11). ``open_again`` = the
    day the block ends (MEH-4467)."""
    name = " ".join((producer_name or "").split())
    locale = email_language(to)
    words = booking_words(locale)
    contact = f"{language_site_url(locale)}/contact"
    reserved_for = notice_day(words, day)
    lines = [words.BAG_NO_SHOW_MARKED.format(business=name, day=reserved_for)]
    if active == NO_SHOW_BLOCK_AT:
        lines.append(words.BAG_NO_SHOW_BLOCKED)
    elif active > NO_SHOW_BLOCK_AT:
        lines.append(words.BAG_NO_SHOW_PAST)
    else:
        lines.append(words.BAG_NO_SHOW_RULE)
    if active >= NO_SHOW_BLOCK_AT and open_again:
        lines.append(words.BAG_NO_SHOW_AGAIN.format(day=notice_day(words, open_again)))
    before, link, after = words.MISTAKE
    lines.append(f"{before}{link}{after}: {contact}")
    # MEH-0000: the shared card, like every other HTML mail. This was the one
    # that emitted a bare `div dir="rtl"`: no document element, no viewport
    # meta, no width cap, default 16px body text — so on a phone it rendered
    # as unstyled full-bleed text while its siblings rendered as a card. The
    # strings are unchanged; only the frame is.
    #
    # The tags above are named WITHOUT their angle brackets on purpose.
    # test_email_logo.py scans backend/app for an HTML document and requires a
    # logo call in the same file; this file calls customer_shell, which makes that call
    # in registration_emails.py. Writing the opening tag in prose here made the
    # scan count a document with no logo — the exact blind spot
    # tests/test_meh0000_email_frame.py documents and blanks comments to avoid.
    body_html = "".join(
        f'<p style="margin:0 0 12px;">{html_escape(line)}</p>' for line in lines[:-1]
    ) + (
        f'<p style="margin:0 0 12px;">{html_escape(before)}'
        f'<a href="{html_escape(contact)}" style="color:{BRAND};">{html_escape(link)}'
        f"</a>{html_escape(after)}.</p>"
    )
    subject = words.BAG_NO_SHOW_SUBJECT.format(business=name)
    html = customer_shell(html_escape(subject), body_html, lang=locale)
    send_email(
        to,
        subject,
        "\n\n".join([words.GREETING, *lines]),
        html=html,
        test_cause=test_cause,
        kind="rescue_no_show",
        about=about,
    )


def queue_no_show_email(
    background_tasks: BackgroundTasks,
    order: RescueOrder,
    *,
    active: int,
    open_again: date | None = None,
) -> None:
    """Read the plain values now, send after the response. Fail-open."""
    buyer = order.user
    offer = order.offer
    business = offer.location.producer if offer and offer.location else None
    if not (buyer and buyer.email and offer):
        return
    background_tasks.add_task(
        send_no_show_email,
        CustomerEmail(buyer.email, buyer.locale),
        str(business.name or "") if business else "",
        offer.date,
        active=active,
        open_again=open_again,
        test_cause=bool((business and business.is_test) or buyer.is_test),
        about=cause_ref("rescue_order", order.id),
    )
