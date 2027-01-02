"""
Module:   group_buy_no_show
Purpose:  MEH-3735 — «לא הגיע» for group buys, the rescue mechanism's sibling.
          Each participant has a pickup code; after pickup the business marks
          a code handed or not collected; a no-show mails her, and two inside
          30 days block joining new group buys until an admin releases her.
Touches:  group_buy_commits (pickup_code, handed_at, no_show_at) + users
          (group_buy_block_cleared_at); Resend via send_email (background task).
Does NOT: count rescue no-shows. The two counts are separate on purpose: the
          rescue mails' approved copy says «סלים», and the rescue pilot sits
          behind its own flag. Rescue lives in services/rescue_no_show.py.
          Does not keep tombstones on account deletion (rescue does, MEH-3225);
          a deleted account's commits go with it.
Related:  routers/group_buy_pickup.py (the routes) · routers/group_buys.py
          (commit_to_group_buy calls refuse_if_blocked and new_code)
History:  MEH-3735 (creation)
"""

from __future__ import annotations

import secrets
from datetime import date, datetime, timedelta
from html import escape as html_escape
from typing import Any
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.constants import (
    GROUP_BUY_REACHED_STATUSES,
    PICKUP_CODE_DIGITS,
)
from app.models.models import GroupBuy, GroupBuyCommit, User
from app.services import billing_ledger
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
from app.services.group_buy_pickup_text import is_delivery_only
from app.services.registration_emails import customer_shell
from app.services.rescue_no_show import NO_SHOW_BLOCK_AT, NO_SHOW_WINDOW_DAYS
from app.models.utc_datetime import as_utc
from app.utils.clock import ISRAEL_TZ, utc_now
from app.api_errors import api_error_detail

# REUSES: backend/app/services/rescue_writes.py:72 — secrets, 4 digits.
CODE_ATTEMPTS = 8
# A group that reached its goal is the only one with anything to pick up.
MARKABLE_STATUSES = GROUP_BUY_REACHED_STATUSES
# MEH-3735 review: a mark is a fresh memory of the counter, not an audit of
# last spring. Past this many days after the pickup ends, nothing is marked.
MARK_WINDOW_DAYS = 14

NOT_FUNDED_DETAIL = "הקבוצה לא הגיעה ליעד"
DELIVERY_ONLY_DETAIL = "בקבוצה עם משלוח בלבד אין איסוף לסמן."
NO_WINDOW_DETAIL = 'כדי לסמן "לא הגיע", קבעו זמן איסוף לקבוצה.'
WAIT_DETAIL = 'אפשר לסמן "לא הגיע" רק אחרי שזמן האיסוף נגמר'
CLOSED_DETAIL = "עברו 14 יום מסוף האיסוף, ולכן אי אפשר לסמן יותר."
# One 409 per state that refuses a mark; "open" is the only one that allows.
_STATE_DETAIL = {
    "not_funded": NOT_FUNDED_DETAIL,
    "delivery": DELIVERY_ONLY_DETAIL,
    "no_window": NO_WINDOW_DETAIL,
    "wait": WAIT_DETAIL,
    "closed": CLOSED_DETAIL,
}

REFUSED_DETAIL = (
    "כרגע אי אפשר להצטרף: היו שתי אי-הגעות ב-30 הימים האחרונים. אם זו טעות, כתבו לנו."
)


def new_code(taken: set[str]) -> str:
    """A 4-digit code not yet used in this group. `secrets`: the code is what
    stands between a stranger and someone else's order at the counter."""
    for _ in range(CODE_ATTEMPTS):
        code = f"{secrets.randbelow(10**PICKUP_CODE_DIGITS):0{PICKUP_CODE_DIGITS}d}"
        if code not in taken:
            return code
    raise HTTPException(
        status_code=409,
        detail=api_error_detail("group_buy_no_show_code_busy", "נסו שוב בעוד רגע"),
    )


def codes_in_use(db: Session, group_buy_id: UUID) -> set[str]:
    rows = (
        db.query(GroupBuyCommit.pickup_code)
        .filter(GroupBuyCommit.group_buy_id == group_buy_id)
        .all()
    )
    return {str(c) for (c,) in rows if c}


def mark_state(gb: GroupBuy) -> str:
    """Whether the business may mark this group now, and if not, why.
    # DO NOT fall back to the deadline when there is no window — the deadline
    # is when joining closes, not when anyone was due at the counter (review).
    """
    if gb.status not in MARKABLE_STATUSES:
        return "not_funded"
    if is_delivery_only(gb.pickup_note, gb.delivery_note, gb.fulfillment_note):  # type: ignore[arg-type]
        return "delivery"
    ends: datetime | None = gb.pickup_ends_at  # type: ignore[assignment]
    if ends is None:
        return "no_window"
    now = utc_now()
    if ends > now:
        return "wait"
    if now - ends > timedelta(days=MARK_WINDOW_DAYS):
        return "closed"
    return "open"


def can_mark(gb: GroupBuy) -> bool:
    return mark_state(gb) == "open"


def _counting_marks(db: Session, user_ids: list[Any], *columns: Any) -> Any:
    """`columns` of every no-show still counting: marked inside the window and
    after her last admin release."""
    cutoff = utc_now() - timedelta(days=NO_SHOW_WINDOW_DAYS)
    return (
        db.query(*columns)
        .join(User, GroupBuyCommit.user_id == User.id)
        .join(GroupBuy, GroupBuyCommit.group_buy_id == GroupBuy.id)
        .filter(
            # A group the business later cancelled leaves nothing owed.
            GroupBuy.status != "cancelled",
            GroupBuyCommit.user_id.in_(user_ids),
            GroupBuyCommit.no_show_at.isnot(None),
            GroupBuyCommit.no_show_at >= cutoff,
            or_(
                User.group_buy_block_cleared_at.is_(None),
                GroupBuyCommit.no_show_at > User.group_buy_block_cleared_at,
            ),
        )
    )


def group_buy_active_no_show_counts(db: Session, user_ids: list[Any]) -> dict[Any, int]:
    """No-shows still counting against each user. Users with none are absent."""
    if not user_ids:
        return {}
    rows = (
        _counting_marks(
            db, user_ids, GroupBuyCommit.user_id, func.count(GroupBuyCommit.id)
        )
        .group_by(GroupBuyCommit.user_id)
        .all()
    )
    return {uid: int(n) for uid, n in rows}


def group_buy_active_no_shows_of(db: Session, user_id: Any) -> int:
    return group_buy_active_no_show_counts(db, [user_id]).get(user_id, 0)


def refuse_if_blocked(db: Session, user: User) -> None:
    if group_buy_active_no_shows_of(db, user.id) >= NO_SHOW_BLOCK_AT:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=api_error_detail("group_buy_join_blocked_no_shows", REFUSED_DETAIL),
        )


def require_owner(user: User, gb: GroupBuy) -> None:
    """The group's business, or an admin (house IDOR rule)."""
    if user.role == "admin":
        return
    if user.producer_id is None or gb.producer_id != user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=api_error_detail("forbidden", "אין הרשאה"),
        )


def require_group_hand_over(db: Session, user: User, gb: GroupBuy) -> None:
    """The owner, an admin, or the business's active order staff (MEH-4461).
    Only «נמסר» and the pickup list read this; «לא הגיע» stays `require_owner`,
    which also gives the refusal here its 403."""
    from app.services.order_access import may_hand_over  # noqa: PLC0415 — router-level import cycle

    if not may_hand_over(db, user, gb.producer_id, gb.pickup_location_id):
        require_owner(user, gb)


def group_or_404(db: Session, group_buy_id: UUID, *, lock: bool = False) -> GroupBuy:
    q = db.query(GroupBuy).filter(GroupBuy.id == group_buy_id)
    gb = (q.with_for_update() if lock else q).first()
    if not gb:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_not_found", "קבוצת הרכישה לא נמצאה"),
        )
    return gb


def mark(
    db: Session, *, user: User, group_buy_id: UUID, commit_id: UUID, outcome: str
) -> GroupBuyCommit:
    """Write handed_at or no_show_at once, under the group's row lock (a
    participant cancelling in the same instant serialises behind it).
    Commits. `outcome` is "handed" or "no_show"."""
    gb = group_or_404(db, group_buy_id, lock=True)
    if outcome == "handed":  # MEH-4461: order staff may hand over, never mark a no-show
        require_group_hand_over(db, user, gb)
    else:
        require_owner(user, gb)
    commit = (
        db.query(GroupBuyCommit)
        .filter(GroupBuyCommit.id == commit_id, GroupBuyCommit.group_buy_id == gb.id)
        .with_for_update()
        .first()
    )
    if not commit:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_join_not_found", "לא נמצאה הצטרפות"),
        )
    state = mark_state(gb)
    if state != "open":
        raise HTTPException(status_code=409, detail=_STATE_DETAIL[state])
    if commit.handed_at is not None or commit.no_show_at is not None:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "group_buy_no_show_already_marked", "ההזמנה הזאת כבר סומנה"
            ),
        )
    now = utc_now()
    if outcome == "no_show":
        commit.no_show_at = now
        # MEH-3180: the group was counted, and this customer did not come.
        billing_ledger.take_back(db, "group_buy_order", commit.id)
    else:
        commit.handed_at = now
    db.commit()
    db.refresh(commit)
    return commit


def release_group_buy_block(db: Session, user_id: UUID) -> dict[str, Any]:
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("user_not_found", "המשתמשת לא נמצאה"),
        )
    target.group_buy_block_cleared_at = utc_now()  # type: ignore[assignment]
    db.commit()
    return {
        "user_id": target.id,
        "active_no_shows": group_buy_active_no_shows_of(db, target.id),
    }


def join_block_ends_on(db: Session, user_id: Any) -> date | None:
    """MEH-4467: the first whole Israel day on which she may join again, or
    None when nothing blocks her: the day after the NO_SHOW_BLOCK_AT-th newest
    counting mark leaves the window."""
    marks = [at for (at,) in _counting_marks(db, [user_id], GroupBuyCommit.no_show_at)]
    if len(marks) < NO_SHOW_BLOCK_AT:
        return None
    leaves = sorted(marks, reverse=True)[NO_SHOW_BLOCK_AT - 1] + timedelta(
        days=NO_SHOW_WINDOW_DAYS
    )
    day: date = as_utc(leaves).astimezone(ISRAEL_TZ).date()
    return day + timedelta(days=1)


def send_group_buy_no_show_email(  # noqa: PLR0913 — plain data for a BackgroundTasks mail
    to: str,
    business: str,
    title: str,
    *,
    active: int,
    open_again: date | None = None,
    test_cause: bool = False,
    about: str | None = None,
) -> None:
    """One mail per no-show; `active` = no-shows counting after this one.
    Copy: MEH-3735 table, rows 7-11."""
    locale = email_language(to)
    words = booking_words(locale)
    name = " ".join((business or "").split())
    contact = f"{language_site_url(locale)}/contact"
    lines = [words.GROUP_NO_SHOW_MARKED.format(business=name, title=title)]
    if active >= NO_SHOW_BLOCK_AT:
        lines.append(words.GROUP_NO_SHOW_BLOCKED)
        if open_again:
            day = notice_day(words, open_again)
            lines.append(words.GROUP_NO_SHOW_AGAIN.format(day=day))
    else:
        lines.append(words.GROUP_NO_SHOW_RULE)
    before, link, after = words.MISTAKE
    body_html = "".join(
        f'<p style="margin:0 0 12px;">{html_escape(line)}</p>' for line in lines
    ) + (
        f'<p style="margin:0 0 12px;">{html_escape(before)}'
        f'<a href="{html_escape(contact)}" style="color:{BRAND};">{html_escape(link)}'
        f"</a>{html_escape(after)}.</p>"
    )
    lines.append(f"{before}{link}{after}: {contact}")
    subject = words.GROUP_NO_SHOW_SUBJECT.format(business=name)
    send_email(
        to,
        subject,
        "\n\n".join([words.GREETING, *lines]),
        html=customer_shell(html_escape(subject), body_html, lang=locale),
        test_cause=test_cause,
        kind="group_buy_no_show",
        about=about,
    )


def queue_group_buy_no_show_email(
    db: Session, background_tasks: BackgroundTasks, commit: GroupBuyCommit
) -> None:
    """Read plain values now, send after the response. Fail-open is the
    caller's (the mark is already committed)."""
    buyer = commit.user
    gb = commit.group_buy
    if not (buyer and buyer.email and gb):
        return
    business = gb.producer
    background_tasks.add_task(
        send_group_buy_no_show_email,
        CustomerEmail(buyer.email, buyer.locale),
        str(business.name or "") if business else "",
        str(gb.title or ""),
        active=group_buy_active_no_shows_of(db, buyer.id),
        open_again=join_block_ends_on(db, buyer.id),
        test_cause=bool((business and business.is_test) or buyer.is_test),
        about=cause_ref("group_buy_commit", commit.id),
    )
