"""Email notifications for the group-buy open->funded transition.

Module:   group_buy_notifications
Purpose:  Tell both sides that a group buy reached its goal — the business that
          it is funded and by how many participants, each participant that they
          should reach out to arrange the order.
Touches:  Resend (via app.services.email.send_email). No DB access: every
          recipient address and count is resolved by the router while the
          request-scoped Session is still open, then passed in as plain data.
Does NOT: resolve recipients, own idempotency, or expose a participant roster.
          The `funded_notified_at` latch lives in the router
          (routers/group_buys.py); the deliberate absence of a participant-list
          endpoint is the MEH-1651 ruling, not an oversight.
Related:  backend/app/services/experience_notifications.py (same best-effort
          shape); backend/app/routers/group_buys.py:_maybe_notify_funded
History:  MEH-1651 (creation)

All sends are best-effort via the shared send_email() helper (Resend HTTP API).
The group_buys router must never fail because an email didn't go out — a
participant's join is confirmed by the 201, not by the notification.

PRIVACY CONTRACT (MEH-1651, Amendment 13 to the Privacy Protection Law):
no message body composed here may carry a phone number or an email address of
any party. The business learns a participant COUNT, never a roster; each
participant learns the business NAME, never its contact record. Both messages
point at the public group page; the participant message also links the public
business page (MEH-2453), which shows what that page already shows anyone. No
contact detail is ever written INTO a body. MEH-4467: a participant's message
also names the seller's dealer (or ID) number and town, as the law asks after
a sale at a distance; that is not a way to reach anyone. The
guard for this is an absence assertion over the rendered bodies in
tests/test_group_buys_api.py — extend it alongside any new template here.

# DO NOT interpolate a participant list, phone, or email into any body below.
#        That is the Eventbrite model the MEH-1651 ruling explicitly rejected.
"""

from __future__ import annotations
from typing import Any

import logging
from collections.abc import Collection
from datetime import datetime
from functools import partial

from app.config import settings
from app.services.email import send_email
from app.services.email_dates import day_he
from app.services.prepay_copy import buyer_refund_line
from app.utils.clock import ISRAEL_TZ
from app.models.utc_datetime import as_utc

logger = logging.getLogger(__name__)


def _send_email(
    to_email: str, subject: str, body: str, test_cause: bool = False, **opts: Any
) -> None:
    # MEH-3839: `kind=` passes through in opts.
    send_email(to_email, subject, body, test_cause=test_cause, **opts)


def _group_buy_url(group_buy_id: str) -> str:
    return f"{settings.frontend_url}/group-buys/{group_buy_id}"


def _owner_group_buy_url(group_buy_id: str) -> str:
    # MEH-4466: the business's own card on the dashboard (pickup codes, how
    # much to prepare). The public page is a buyer's and shows neither.
    return f"{settings.frontend_url}/producer/dashboard/group-buys?gb={group_buy_id}"


def _business_line(name: str, producer_id: str) -> str:
    """«לדף של {name}: …» under a line that sends her to the business: the
    page has its phone and WhatsApp, the body never does (PRIVACY CONTRACT)."""
    return f"לדף של {name}: {_producer_url(producer_id)}\n" if producer_id else ""


def _other_groups() -> str:
    return f"לקבוצות רכישה פתוחות: {settings.frontend_url}/group-buys\n\n"


def _producer_url(producer_id: str) -> str:
    # The UUID route, not the slug: it always resolves, and the email has no
    # DB access to read a slug (see the module header).
    return f"{settings.frontend_url}/producer/{producer_id}"


# --- Templates ---


def notify_producer_funded(
    producer_email: str,
    title: str,
    participant_count: int,
    group_buy_id: str,
    test_cause: bool = False,
) -> None:
    """Fired on the open->funded transition, to the business account email.

    Carries a COUNT, never a roster — see the module PRIVACY CONTRACT.
    """
    subject = f'מהמקור: קבוצת הרכישה "{title}" הגיעה ליעד'
    body = (
        f"שלום,\n\n"
        f'קבוצת הרכישה "{title}" הגיעה ליעד.\n'
        f"מספר הצטרפויות: {participant_count}\n\n"
        f"נשלחה הודעה לכל מי שהצטרף, ופניות לתיאום ההזמנה יגיעו ישירות אליכם.\n\n"
        f"כמה להכין וקודי האיסוף, בלוח הבקרה: {_owner_group_buy_url(group_buy_id)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    _send_email(
        producer_email, subject, body, test_cause=test_cause, kind="group_buy_funded"
    )


def notify_participant_funded(  # noqa: PLR0913 — +test_cause, the MEH-2952 send-layer switch
    participant_email: str,
    title: str,
    producer_name: str,
    group_buy_id: str,
    producer_id: str,
    test_cause: bool = False,
    pickup: str = "",
    seller: str = "",
) -> None:
    """Fired on the open->funded transition, once per participant.

    MEH-4467: `seller` = the seller's name, dealer number and town
    (seller_details.seller_line), which the law asks for in writing.

    MEH-3597: `pickup` = the group's pickup time and pickup / delivery notes
    (group_buy_pickup_text.pickup_lines), so she knows when and where.

    Direction of contact is participant -> business, matching MEH-1650's
    wording and every other contact surface on the site. The business name is
    not a contact detail; no number or address is carried. The pickup and
    delivery notes are the business's own public text from the group page
    (MEH-3597), not its contact record.
    """
    subject = f"מהמקור: הקבוצה «{title}» הגיעה ליעד"
    body = (
        f"שלום,\n\n"
        f"הקבוצה שהצטרפתם אליה, «{title}», הגיעה ליעד.\n"
        f"לתיאום ההזמנה צרו קשר עם {producer_name}.\n\n"
        + (f"{pickup}\n" if pickup else "")
        # MEH-2453: the business page shows its delivery areas and pickup
        # points. A link to the page, never its contact record.
        + f"\nלפרטי ההזמנה בקבוצה: {_group_buy_url(group_buy_id)}\n"
        f"{_business_line(producer_name, producer_id)}\n"
        + (f"{seller}\n\n" if seller else "")
        + "בברכה,\nצוות מהמקור"
    )
    _send_email(
        participant_email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_goal_reached",
    )


# noqa below: a BackgroundTasks entry point takes plain data only (no DB access,
# see the module header), so every value the two templates need is an argument.
def send_funded_notifications(  # noqa: PLR0913
    producer_email: str | None,
    participant_emails: list[str],
    title: str,
    producer_name: str,
    group_buy_id: str,
    producer_id: str,
    test_cause: bool = False,
    late_joiner: bool = False,
    pickup: str = "",
    joined: int | None = None,
    seller: str = "",
) -> None:
    """BackgroundTasks entry point — dispatches both sides, never raises.

    MEH-4802: ``joined`` = everyone in the group, off the site too, for the
    business's email; left out, it is the number of participants mailed.

    MEH-3289: ``late_joiner`` = one participant joined a group that was
    already funded; only she is mailed, the business was told at funding.

    MEH-2952: `test_cause` — the business is a seeded test row; every mail
    this group buy causes (business and participants) is dropped and logged.

    MEH-1533: Sentry has no capture_exception wired into background tasks, so an
    exception escaping here would vanish with no trace anywhere. send_email() is
    already fail-open per-call (MEH-1613), but template interpolation and the
    loop itself are not — hence the explicit try/except + logger.exception at
    every level. One participant's failure must not cost the rest their email.
    """
    if producer_email and not late_joiner:
        try:
            notify_producer_funded(
                producer_email,
                title,
                len(participant_emails) if joined is None else joined,
                group_buy_id,
                test_cause=test_cause,
            )
        except Exception:  # noqa: BLE001 — best-effort; router already returned
            logger.exception(
                "[group-buy] funded notification to business failed (group_buy=%s)",
                group_buy_id,
            )
    else:
        logger.warning(
            "[group-buy] no account email for the business — funded notification "
            "skipped (group_buy=%s)",
            group_buy_id,
        )

    for participant_email in participant_emails:
        if not participant_email:
            continue
        try:
            notify_participant_funded(
                participant_email,
                title,
                producer_name,
                group_buy_id,
                producer_id,
                test_cause=test_cause,
                pickup=pickup,
                seller=seller,
            )
        except Exception:  # noqa: BLE001 — one failure must not stop the rest
            logger.exception(
                "[group-buy] funded notification to a participant failed "
                "(group_buy=%s)",
                group_buy_id,
            )


# --- Cancel (MEH-2435 chunk 4) ---


def notify_participant_joined(  # noqa: PLR0913 — +test_cause, the MEH-2952 send-layer switch
    participant_email: str,
    title: str,
    quantity: int,
    joined: int,
    goal: int,
    deadline: datetime,
    group_buy_id: str,
    test_cause: bool = False,
    seller: str = "",
) -> None:
    """MEH-3591: the joiner's confirmation, for a join that did not fund the group.

    A join that funds it (or joins an already-funded group) gets the funded
    email instead, so she never gets two. Counts only, no roster and no
    contact details — see the module PRIVACY CONTRACT. `deadline` is naive
    UTC, as stored; it is shown as the Israel date.
    """
    # MEH-1533: an exception escaping a background task leaves no trace, so
    # the formatting is inside the guard too, as in send_funded_notifications.
    try:
        day = as_utc(deadline).astimezone(ISRAEL_TZ)
        subject = f"מהמקור: ההצטרפות לקבוצה «{title}» נקלטה"
        body = (
            f"שלום,\n\n"
            f"ההצטרפות לקבוצה «{title}» נקלטה. הכמות שנבחרה: {quantity}.\n"
            f"עד עכשיו הצטרפו {joined} מתוך {goal} שצריך כדי שהקבוצה תצא לדרך.\n\n"
            f"נעדכן במייל כשהקבוצה תגיע ליעד, או אם עד {day_he(day)}, היא לא תגיע אליו.\n\n"
            f"לצפייה בקבוצה: {_group_buy_url(group_buy_id)}\n\n"
            + (f"{seller}\n\n" if seller else "")
            + "בברכה,\nצוות מהמקור"
        )
        _send_email(
            participant_email,
            subject,
            body,
            test_cause=test_cause,
            kind="group_buy_join_confirmed",
        )
    except Exception:
        logger.exception(
            "[GROUP_BUY] join confirmation failed group_buy_id=%s", group_buy_id
        )


def notify_participant_cancelled(  # noqa: PLR0913 — plain data for a BackgroundTasks mail
    participant_email: str,
    title: str,
    producer_name: str,
    test_cause: bool = False,
    may_have_paid: bool = False,
    producer_id: str = "",
) -> None:
    """Fired when the business cancels or closes its group buy, once per participant.

    Wording approved by Sapir 27/10/2026. No link to the group: it is off the
    site; the links go to the business and to the open groups. Same direction
    of contact as the funded email (participant -> business), by NAME only — see the module PRIVACY CONTRACT.
    """
    subject = f"מהמקור: הקבוצה «{title}» בוטלה"
    body = (
        f"שלום,\n\n"
        f"הקבוצה שהצטרפתם אליה, «{title}», בוטלה על ידי {producer_name}.\n"
        f"{buyer_refund_line(producer_name) if may_have_paid else f'לשאלות צרו קשר עם {producer_name}.'}\n\n"
        f"{_business_line(producer_name, producer_id)}"
        f"{_other_groups()}"
        f"בברכה,\nצוות מהמקור"
    )
    _send_email(
        participant_email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_cancelled",
    )


def notify_participant_cancelled_delisted(
    participant_email: str,
    title: str,
    producer_name: str,
    test_cause: bool = False,
    may_have_paid: bool = False,
) -> None:
    """MEH-2498: the group was cancelled because the SITE took the business off.

    Not the business's own cancel, so the wording of notify_participant_cancelled
    («בוטלה על ידי {name}. לשאלות צרו קשר עם {name}») would be false here. Same
    subject and shape; no link (the group is off the site) and none of the
    business's contact details (PRIVACY CONTRACT); a member who may have paid
    gets our own address, as she has no page left to reach the business by; the reason for the delisting is not given.
    Decided under Sapir's delegation 28/10/2026.
    """
    subject = f"מהמקור: הקבוצה «{title}» בוטלה"
    body = (
        f"שלום,\n\n"
        f"הקבוצה שהצטרפתם אליה, «{title}», בוטלה כי בית העסק {producer_name} "
        f"כבר לא מופיע במהמקור.\n"
        f"{buyer_refund_line(producer_name, off_site=True) if may_have_paid else 'אם סיכמתם משהו ישירות מול בית העסק, אפשר להמשיך מולו כרגיל.'}\n\n"
        f"{_other_groups()}"
        f"בברכה,\nצוות מהמקור"
    )
    _send_email(
        participant_email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_cancelled",
    )


def send_cancelled_notifications(  # noqa: PLR0913 — +test_cause, the MEH-2952 send-layer switch
    participant_emails: list[str],
    title: str,
    producer_name: str,
    group_buy_id: str,
    *,
    delisted: bool = False,
    test_cause: bool = False,
    payers: Collection[str] = (),
    producer_id: str = "",
) -> None:
    """BackgroundTasks entry point for the cancel email — never raises.

    Same reasoning as send_funded_notifications: nothing captures an exception
    that escapes a background task, and one participant's failure must not cost
    the rest their email. group_buy_id is for the log line only. ``delisted``
    picks the MEH-2498 wording (the site took the business off) over the
    business-cancelled one.
    """
    notify = (
        notify_participant_cancelled_delisted
        if delisted
        else partial(notify_participant_cancelled, producer_id=producer_id)
    )
    for participant_email in participant_emails:
        if not participant_email:
            continue
        try:
            notify(
                participant_email,
                title,
                producer_name,
                test_cause=test_cause,
                may_have_paid=participant_email in payers,
            )
        except Exception:  # noqa: BLE001 — one failure must not stop the rest
            logger.exception(
                "[group-buy] cancel notification to a participant failed "
                "(group_buy=%s)",
                group_buy_id,
            )


# --- Deadline passed below the minimum (MEH-3287) ---


def notify_participant_expired(  # noqa: PLR0913 — plain data for a BackgroundTasks mail
    participant_email: str,
    title: str,
    producer_name: str,
    test_cause: bool = False,
    may_have_paid: bool = False,
    producer_id: str = "",
) -> None:
    """MEH-3287: the deadline passed before the group reached its minimum.

    Nobody cancelled it, so neither cancel wording above is true here. No link to it
    (the group is off the site) and no contact details (PRIVACY CONTRACT).
    Wording approved 14/11/2026 by the stronger-model review standing in for
    Sapir; «לא נגבה ממך כלום» was cut — the site takes no payment, and a buyer
    may have paid the business directly.
    """
    subject = f"מהמקור: הקבוצה «{title}» לא הגיעה ליעד"
    body = (
        f"שלום,\n\n"
        f"הקבוצה שהצטרפתם אליה, «{title}» של {producer_name}, לא הגיעה "
        f"למספר המשתתפים הנדרש עד המועד האחרון, ולכן היא לא יוצאת לפועל.\n"
        + (
            f"{buyer_refund_line(producer_name)}\n\n"
            f"{_business_line(producer_name, producer_id)}"
            if may_have_paid
            else "\n"
        )
        + _other_groups()
        + "בברכה,\nצוות מהמקור"
    )
    _send_email(
        participant_email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_expired",
    )


def notify_participant_final_price(  # noqa: PLR0913 — plain data from the daily job
    participant_email: str,
    title: str,
    producer_name: str,
    group_buy_id: str,
    final_price: str,
    group_price: str,
    test_cause: bool = False,
) -> None:
    """slk item 2 (MEH-4416): joining closed and a tiered group's price is now
    final. MEH-4439: also a group with a big-buyer price; `final_price` is
    then her own price, so a big buyer reads the bulk price. Payment opens only after this (group_buy_pricing.payment_open), so
    this mail is what tells her she can pay. Prices come formatted («80₪»).
    No contact details (PRIVACY CONTRACT); the group page has the rest.
    Wording decided 8/12/2026 under Sapir's night rule (hebrew-content-writer
    + clarify), PR body «Copy».
    """
    lower = f" (במקום {group_price})" if final_price != group_price else ""
    subject = f"מהמקור: המחיר הסופי בקבוצה «{title}»"
    body = (
        f"שלום,\n\n"
        f"ההצטרפות לקבוצה «{title}» של {producer_name} נסגרה.\n"
        f"המחיר הסופי ליחידה: {final_price}{lower}.\n\n"
        f"לפרטי התשלום וההזמנה: {_group_buy_url(group_buy_id)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    _send_email(
        participant_email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_final_price",
    )


# --- MEH-3592: a late joiner (to the business) and a freed place (waitlist) ---


def notify_producer_late_joiner(  # noqa: PLR0913 — plain data for a BackgroundTasks entry
    producer_email: str,
    title: str,
    participant_count: int,
    units_total: int,
    group_buy_id: str,
    test_cause: bool = False,
) -> None:
    """A join after the goal: the business plans stock, so it hears of each
    one (Etsy / Shopify notify the seller per order). A COUNT and a unit
    total, never a name — see the module PRIVACY CONTRACT."""
    subject = f'מהמקור: הצטרפות חדשה לקבוצת הרכישה "{title}"'
    body = (
        f"שלום,\n\n"
        f'יש הצטרפות נוספת לקבוצת הרכישה "{title}", שכבר הגיעה ליעד.\n'
        f"מספר הצטרפויות עכשיו: {participant_count}\n"
        f"סך הכמות שהוזמנה: {units_total}\n\n"
        f"כמה להכין וקודי האיסוף, בלוח הבקרה: {_owner_group_buy_url(group_buy_id)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    _send_email(
        producer_email, subject, body, test_cause=test_cause, kind="group_buy_joined"
    )


# --- What became of its group, to the business (MEH-4467) ---
# Fable's wording, approved by Sapir 24/12. A COUNT, never a name or a contact
# detail (PRIVACY CONTRACT above).

BusinessNews = tuple[str, str, str]  # email-log kind, subject, body


def _joins_phrase(count: int) -> str:
    if count == 1:
        return "הצטרפות אחת"
    return "שתי הצטרפויות" if count == 2 else f"{count} הצטרפויות"


def business_below_goal(title: str, joins: int, goal: int) -> BusinessNews:
    """Every drop, not the first one only: «אם היא תחזור ליעד, נודיע לכם»."""
    now = f"יש בה {_joins_phrase(joins)}" if joins else "אין בה הצטרפויות"
    return (
        "group_buy_below_goal_business",
        f'מהמקור: קבוצת הרכישה "{title}" ירדה מתחת ליעד',
        (
            "שלום,\n\n"
            f'קבוצת הרכישה "{title}" הגיעה ליעד, ואחר כך בוטלה בה הצטרפות. '
            f"עכשיו {now}, והיעד הוא {goal}. כדאי לחכות עם ההכנות. "
            "אם היא תחזור ליעד, נודיע לכם.\n\n"
            "בברכה,\nצוות מהמקור"
        ),
    )


def business_back_at_goal(title: str, joins: int, group_buy_id: str) -> BusinessNews:
    return (
        "group_buy_back_at_goal_business",
        f'מהמקור: קבוצת הרכישה "{title}" חזרה ליעד',
        (
            "שלום,\n\n"
            f'קבוצת הרכישה "{title}" חזרה ליעד: יש בה עכשיו {_joins_phrase(joins)}. '
            "אפשר להמשיך בהכנות.\n\n"
            f"כמה להכין וקודי האיסוף, בלוח הבקרה: {_owner_group_buy_url(group_buy_id)}\n\n"
            "בברכה,\nצוות מהמקור"
        ),
    )


def business_closed_below_goal(
    title: str, joins: int, goal: int, outside: int = 0
) -> BusinessNews:
    """``joins`` is everyone; ``outside`` of them joined off the site
    (MEH-4802), so no email of ours reached them."""
    if joins:
        were = "הייתה" if joins == 1 else "היו"
        text = (
            f"המועד האחרון להצטרפות עבר, ו{were} בקבוצה {_joins_phrase(joins)} "
            f"מתוך {goal} הנדרשות. היא לא יוצאת לפועל, ואין מה להכין. "
        )
        if not outside:
            text += "שלחנו על זה מייל למי שהצטרפו."
        elif joins > outside:
            text += "שלחנו על זה מייל רק למי שהצטרפו באתר."
        else:
            text += "מי שהצטרפו מחוץ לאתר לא קיבלו מאיתנו מייל."
    else:
        text = (
            "המועד האחרון להצטרפות עבר, ולא היו הצטרפויות לקבוצה. היא לא יוצאת לפועל."
        )
    return (
        "group_buy_closed_business",
        f'מהמקור: קבוצת הרכישה "{title}" נסגרה בלי להגיע ליעד',
        f"שלום,\n\n{text}\n\nבברכה,\nצוות מהמקור",
    )


def send_business_news(
    emails: list[str], news: BusinessNews, test_cause: bool = False
) -> None:
    """Background task / after-commit sender. One failure never stops the rest."""
    kind, subject, body = news
    for to in emails:
        try:
            _send_email(to, subject, body, test_cause=test_cause, kind=kind)
        except Exception:  # noqa: BLE001 — best-effort, like every send here
            logger.exception("[group-buy] %s email failed", kind)


def notify_waitlist_place(
    email: str, title: str, group_buy_id: str, test_cause: bool = False
) -> None:
    """A place freed in a full group buy: the first on its waitlist is told.
    The place is not held (the events waitlist, MEH-3314, works the same)."""
    subject = f"מהמקור: התפנה מקום בקבוצת הרכישה «{title}»"
    body = (
        f"שלום,\n\n"
        f"התפנה מקום בקבוצת הרכישה «{title}», שנרשמתם לרשימת ההמתנה שלה.\n"
        f"המקום לא שמור לכם: מי שמצטרפים קודם מקבלים אותו.\n\n"
        f"להצטרפות: {_group_buy_url(group_buy_id)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    _send_email(
        email, subject, body, test_cause=test_cause, kind="group_buy_waitlist_place"
    )


def send_late_joiner_to_producer(  # noqa: PLR0913 — BackgroundTasks entry, plain data
    producer_email: str | None,
    title: str,
    participant_count: int,
    units_total: int,
    group_buy_id: str,
    test_cause: bool = False,
) -> None:
    if not producer_email:
        return
    try:
        notify_producer_late_joiner(
            producer_email,
            title,
            participant_count,
            units_total,
            group_buy_id,
            test_cause=test_cause,
        )
    except Exception:  # best-effort, like every send in this module
        logger.exception("late-joiner email to the business failed (%s)", group_buy_id)


def send_waitlist_place(
    email: str, title: str, group_buy_id: str, test_cause: bool = False
) -> None:
    try:
        notify_waitlist_place(email, title, group_buy_id, test_cause=test_cause)
    except Exception:  # best-effort
        logger.exception("waitlist place email failed (%s)", group_buy_id)


def notify_pickup_changed(  # noqa: PLR0913 — plain data for a BackgroundTasks entry
    email: str,
    title: str,
    group_buy_id: str,
    window: str,
    notes: str,
    first: bool = False,
    test_cause: bool = False,
    place: str = "",
) -> None:
    """MEH-3597: the business set, changed or removed the pickup time of a
    group she joined. `window` = pickup_window_he(); "" = removed.
    `place` = place_line(): she has to come, so the mail says where (MEH-4467)."""
    if not window:
        news = f"בית העסק הסיר את מועד האיסוף בקבוצת הרכישה «{title}». את מועד האיסוף מתאמים ישירות מול בית העסק.\n"
    elif first:
        news = f"בית העסק קבע מועד איסוף לקבוצת הרכישה «{title}».\n"
    else:
        news = f"בית העסק שינה את מועד האיסוף בקבוצת הרכישה «{title}».\n"
    # The same card as the reminder: where, when, how (pickup_text's order).
    facts = place + (f"מועד איסוף: {window}\n" if window else "") + notes
    subject = f"מהמקור: מועד האיסוף בקבוצה «{title}» עודכן"
    body = (
        f"שלום,\n\n{news}"
        + (f"\n{facts}" if facts else "")
        + f"\nלדף הקבוצה: {_group_buy_url(group_buy_id)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    _send_email(
        email, subject, body, test_cause=test_cause, kind="group_buy_pickup_changed"
    )


def send_pickup_changed(  # noqa: PLR0913 — BackgroundTasks entry, plain data
    emails: list[str],
    title: str,
    group_buy_id: str,
    window: str,
    notes: str,
    first: bool = False,
    test_cause: bool = False,
    place: str = "",
) -> None:
    for email in emails:
        try:
            notify_pickup_changed(
                email,
                title,
                group_buy_id,
                window,
                notes,
                first=first,
                test_cause=test_cause,
                place=place,
            )
        except Exception:  # best-effort, one failure must not stop the rest
            logger.exception("pickup-changed email failed (%s)", group_buy_id)


def notify_allergens_changed(
    email: str, title: str, group_buy_id: str, test_cause: bool = False
) -> None:
    """MEH-3610: the business changed the allergens of a group she joined.
    No list in the mail (the codes' Hebrew names live in the frontend); the
    page shows the current one."""
    subject = f"מהמקור: האלרגנים של «{title}» עודכנו"
    body = (
        f"שלום,\n\n"
        f"בית העסק עדכן את רשימת האלרגנים בקבוצת הרכישה «{title}» שהצטרפתם אליה.\n"
        f"כדאי לבדוק אותה בדף הקבוצה לפני האיסוף.\n\n"
        f"לדף הקבוצה: {_group_buy_url(group_buy_id)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    _send_email(
        email, subject, body, test_cause=test_cause, kind="group_buy_allergens_changed"
    )


def send_allergens_changed(
    emails: list[str], title: str, group_buy_id: str, test_cause: bool = False
) -> None:
    for email in emails:
        try:
            notify_allergens_changed(email, title, group_buy_id, test_cause=test_cause)
        except Exception:  # best-effort, one failure must not stop the rest
            logger.exception("allergens-changed email failed (%s)", group_buy_id)


def notify_pickup_reminder(  # noqa: PLR0913 — plain data from the daily job
    email: str,
    title: str,
    producer_name: str,
    group_buy_id: str,
    pickup: str,
    test_cause: bool = False,
) -> None:
    """MEH-3610: the reminder before pickup, once per group (the daily job,
    group_buy_pickup_reminder). «תזכורת», not «מחר»: a group whose pickup is
    later today gets the same mail, and «מחר» would be wrong there. `pickup` =
    the time, the place and the notes (pickup_lines + place_line)."""
    subject = f"מהמקור: תזכורת לאיסוף: «{title}»"
    body = (
        f"שלום,\n\n"
        f"תזכורת: מתקרב האיסוף של קבוצת הרכישה «{title}» של {producer_name}.\n\n"
        + (f"{pickup}\n" if pickup else "")
        + f"לדף הקבוצה: {_group_buy_url(group_buy_id)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    _send_email(
        email, subject, body, test_cause=test_cause, kind="group_buy_pickup_reminder"
    )
