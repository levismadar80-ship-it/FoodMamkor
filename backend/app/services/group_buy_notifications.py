"""Email notifications for the group-buy open->funded transition.

Module:   group_buy_notifications
Purpose:  Tell both sides that a group buy reached its goal — the business that
          it is funded and by how many participants, each participant that they
          should reach out to arrange the order.
Touches:  Resend (via app.services.email.send_email). No DB access: every
          recipient address and count is resolved by the router while the
          request-scoped Session is still open, then passed in as plain data.
          A participant's email is in the language of the site she last used:
          her address carries it (buyer_language.CustomerEmail) and the texts
          are in booking_copy*.py. The business's texts are here, in Hebrew.
Does NOT: resolve recipients, own idempotency, or expose a participant roster.
          The `funded_notified_at` latch lives in the router
          (routers/group_buys.py); the deliberate absence of a participant-list
          endpoint is the MEH-1651 ruling, not an oversight.
Related:  backend/app/services/experience_notifications.py (same best-effort
          shape); backend/app/routers/group_buys.py:_maybe_notify_funded
History:  MEH-1651 (creation) · MEH-4467 (a participant's language)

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
from collections.abc import Collection, Mapping
from datetime import datetime
from functools import partial

from app.config import settings
from app.services.booking_still_true import cause_ref
from app.services.buyer_language import (
    Worded,
    booking_words,
    email_language,
    language_frame,
    language_site_url,
    notice_day,
    worded,
    words_in,
)
from app.services.email import send_email
from app.utils.clock import ISRAEL_TZ
from app.models.utc_datetime import as_utc

logger = logging.getLogger(__name__)


def _send_email(
    to_email: str, subject: str, body: str, test_cause: bool = False, **opts: Any
) -> None:
    # MEH-3839: `kind=` passes through in opts.
    send_email(to_email, subject, body, test_cause=test_cause, **opts)


def _tell_participant(
    to: str, subject: str, body: str, *, test_cause: bool, **opts: Any
) -> None:
    """A letter to one participant, framed in her language (booking_copy*.py)."""
    frame = language_frame(to, subject, body)
    _send_email(to, subject, body, test_cause=test_cause, **frame, **opts)


def _group_buy_url(group_buy_id: str, locale: str) -> str:
    return f"{language_site_url(locale)}/group-buys/{group_buy_id}"


def _owner_group_buy_url(group_buy_id: str) -> str:
    # MEH-4466: the business's own card on the dashboard (pickup codes, how
    # much to prepare). The public page is a buyer's and shows neither.
    return f"{settings.frontend_url}/producer/dashboard/group-buys?gb={group_buy_id}"


def _business_line(name: str, producer_id: str, locale: str) -> str:
    """«לדף של {name}: …» under a line that sends her to the business: the
    page has its phone and WhatsApp, the body never does (PRIVACY CONTRACT)."""
    if not producer_id:
        return ""
    # The UUID route, not the slug: it always resolves, and the email has no
    # DB access to read a slug (see the module header).
    url = f"{language_site_url(locale)}/producer/{producer_id}"
    return str(booking_words(locale).BUSINESS_PAGE.format(name=name, url=url))


def _other_groups(locale: str) -> str:
    url = f"{language_site_url(locale)}/group-buys"
    return str(booking_words(locale).OTHER_GROUPS.format(url=url))


def _refund_line(name: str, locale: str) -> str:
    return str(words_in(locale).paid_refund_line(name))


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
        producer_email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_funded",
        about=cause_ref("group_buy", group_buy_id),
    )


def notify_participant_funded(  # noqa: PLR0913 — +test_cause, the MEH-2952 send-layer switch
    participant_email: str,
    title: str,
    producer_name: str,
    group_buy_id: str,
    producer_id: str,
    test_cause: bool = False,
    pickup: Worded = "",
    seller: Worded = "",
    price: Worded = "",
) -> None:
    """Fired on the open->funded transition, once per participant.

    MEH-4467: `seller` = the seller's name, dealer number and town
    (seller_details.seller_line), which the law asks for in writing.

    `price` = what a unit costs her (group_buy_price_text.unit_price_lines).

    MEH-3597: `pickup` = the group's pickup time and pickup / delivery notes
    (group_buy_pickup_text.pickup_lines), so she knows when and where.

    Direction of contact is participant -> business, matching MEH-1650's
    wording and every other contact surface on the site. The business name is
    not a contact detail; no number or address is carried. The pickup and
    delivery notes are the business's own public text from the group page
    (MEH-3597), not its contact record.
    """
    locale = email_language(participant_email)
    words = booking_words(locale)
    lines, sold_by = worded(pickup, locale), worded(seller, locale)
    subject = words.GROUP_GOAL_SUBJECT.format(title=title)
    body = words.GROUP_GOAL_BODY.format(
        title=title,
        business=producer_name,
        price=worded(price, locale),
        pickup=f"{lines}\n" if lines else "",
        group_url=_group_buy_url(group_buy_id, locale),
        # MEH-2453: the business page shows its delivery areas and pickup
        # points. A link to the page, never its contact record.
        business_page=_business_line(producer_name, producer_id, locale),
        seller=f"{sold_by}\n\n" if sold_by else "",
    )
    _tell_participant(
        participant_email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_goal_reached",
        about=cause_ref("group_buy", group_buy_id),
    )


# noqa below: a BackgroundTasks entry point takes plain data only (no DB access,
# see the module header), so every value the two templates need is an argument.
def send_funded_notifications(  # noqa: PLR0913 — a background task takes plain values, see above
    producer_email: str | None,
    participant_emails: list[str],
    title: str,
    producer_name: str,
    group_buy_id: str,
    producer_id: str,
    test_cause: bool = False,
    late_joiner: bool = False,
    pickup: Worded = "",
    joined: int | None = None,
    seller: Worded = "",
    prices: Mapping[str, Worded] | None = None,
) -> None:
    """BackgroundTasks entry point — dispatches both sides, never raises.

    ``prices`` = each participant's price line, by her address.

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
                price=(prices or {}).get(participant_email, ""),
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
    seller: Worded = "",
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
        locale = email_language(participant_email)
        words = booking_words(locale)
        day = as_utc(deadline).astimezone(ISRAEL_TZ)
        sold_by = worded(seller, locale)
        subject = words.GROUP_JOINED_SUBJECT.format(title=title)
        body = words.GROUP_JOINED_BODY.format(
            title=title,
            quantity=quantity,
            joined=joined,
            goal=goal,
            day=notice_day(words, day),
            group_url=_group_buy_url(group_buy_id, locale),
            seller=f"{sold_by}\n\n" if sold_by else "",
        )
        _tell_participant(
            participant_email,
            subject,
            body,
            test_cause=test_cause,
            kind="group_buy_join_confirmed",
            about=cause_ref("group_buy", group_buy_id),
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
    locale = email_language(participant_email)
    words = booking_words(locale)
    subject = words.GROUP_CANCELLED_SUBJECT.format(title=title)
    body = words.GROUP_CANCELLED_BODY.format(
        title=title,
        business=producer_name,
        next_step=_refund_line(producer_name, locale)
        if may_have_paid
        else words.ASK_BUSINESS.format(business=producer_name),
        business_page=_business_line(producer_name, producer_id, locale),
        other_groups=_other_groups(locale),
    )
    _tell_participant(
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
    locale = email_language(participant_email)
    words = booking_words(locale)
    subject = words.GROUP_CANCELLED_SUBJECT.format(title=title)
    body = words.GROUP_DELISTED_BODY.format(
        title=title,
        business=producer_name,
        next_step=f"{_refund_line(producer_name, locale)} {words.OFF_SITE_CONTACT}"
        if may_have_paid
        else words.DELISTED_GO_ON,
        other_groups=_other_groups(locale),
    )
    _tell_participant(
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
    locale = email_language(participant_email)
    words = booking_words(locale)
    subject = words.GROUP_EXPIRED_SUBJECT.format(title=title)
    refund = "\n"
    if may_have_paid:
        page = _business_line(producer_name, producer_id, locale)
        refund = f"{_refund_line(producer_name, locale)}\n\n{page}"
    body = words.GROUP_EXPIRED_BODY.format(
        title=title,
        business=producer_name,
        refund=refund,
        other_groups=_other_groups(locale),
    )
    _tell_participant(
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
    locale = email_language(participant_email)
    words = booking_words(locale)
    lower = final_price != group_price
    subject = words.GROUP_PRICE_SUBJECT.format(title=title)
    body = words.GROUP_PRICE_BODY.format(
        title=title,
        business=producer_name,
        price=final_price,
        instead=words.GROUP_PRICE_INSTEAD.format(price=group_price) if lower else "",
        group_url=_group_buy_url(group_buy_id, locale),
    )
    _tell_participant(
        participant_email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_final_price",
        about=cause_ref("group_buy", group_buy_id),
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
        producer_email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_joined",
        about=cause_ref("group_buy", group_buy_id),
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


def _units_phrase(units: int) -> str:
    if units == 1:
        return "יחידה אחת"
    return "שתי יחידות" if units == 2 else f"{units} יחידות"


def business_units_changed(
    title: str, joins: int, units: int, group_buy_id: str
) -> BusinessNews:
    """MEH-4467: after the goal it is mailed each new join with the new total,
    so a leave or another quantity has to correct the number it read last."""
    return (
        "group_buy_units_changed",
        f"הכמות בקבוצת הרכישה «{title}» השתנתה",
        (
            "שלום,\n\n"
            f"עכשיו יש בקבוצה {_joins_phrase(joins)}, "
            f"{_units_phrase(units)} בסך הכול.\n\n"
            f"כמה להכין וקודי האיסוף, בלוח הבקרה: {_owner_group_buy_url(group_buy_id)}\n\n"
            "בברכה,\nצוות מהמקור"
        ),
    )


def business_final_price(
    title: str, units: int, price: str, bulk: tuple[int, str] | None, group_buy_id: str
) -> BusinessNews:
    """MEH-4467: the members are mailed the final price; so is the business."""
    ordered = {1: "הוזמנה יחידה אחת", 2: "הוזמנו שתי יחידות"}
    also = f", ולמי שהזמינו {bulk[0]} יחידות ומעלה {bulk[1]}" if bulk else ""
    return (
        "group_buy_final_price_business",
        f"המחיר הסופי בקבוצה «{title}»",
        (
            "שלום,\n\n"
            f"ההצטרפות לקבוצה «{title}» נסגרה. "
            f"{ordered.get(units, f'הוזמנו {units} יחידות')}, "
            f"והמחיר הסופי ליחידה הוא {price}{also}.\n\n"
            f"כמה להכין וקודי האיסוף, בלוח הבקרה: {_owner_group_buy_url(group_buy_id)}\n\n"
            "בברכה,\nצוות מהמקור"
        ),
    )


def send_group_list_closed(  # noqa: PLR0913 — plain data for a BackgroundTasks mail
    emails: list[str], title: str, producer_name: str, *, off: bool, test_cause: bool
) -> None:
    """MEH-4467: the group she waits for a place in is over. `off`: it was
    cancelled; else joining closed and no place freed."""
    for to in emails:
        locale = email_language(to)
        words = booking_words(locale)
        why = words.GROUP_LIST_CLOSED_OFF if off else words.GROUP_LIST_CLOSED_FULL
        try:
            _tell_participant(
                to,
                words.GROUP_LIST_CLOSED_SUBJECT.format(title=title),
                words.GROUP_LIST_CLOSED_BODY.format(
                    why=why.format(title=title, business=producer_name),
                    other_groups=_other_groups(locale),
                ),
                test_cause=test_cause,
                kind="group_buy_waitlist_closed",
            )
        except Exception:  # noqa: BLE001 — one failure must not stop the rest
            logger.exception("[group-buy] waiting list email failed")


def send_group_left(  # noqa: PLR0913 — plain data for a BackgroundTasks mail
    to: str,
    title: str,
    producer_name: str,
    producer_id: str,
    *,
    may_have_paid: bool,
    test_cause: bool,
) -> None:
    """MEH-4467: she left; the written record of it."""
    locale = email_language(to)
    words = booking_words(locale)
    refund = "\n"
    if may_have_paid:
        page = _business_line(producer_name, producer_id, locale)
        refund = f"{_refund_line(producer_name, locale)}\n\n{page}"
    _tell_participant(
        to,
        words.GROUP_LEFT_SUBJECT.format(title=title),
        words.GROUP_LEFT_BODY.format(
            title=title, business=producer_name, refund=refund
        ),
        test_cause=test_cause,
        kind="group_buy_left",
    )


def send_business_news(
    emails: list[str],
    news: BusinessNews,
    test_cause: bool = False,
    group_buy_id: str = "",
) -> None:
    """Background task / after-commit sender. One failure never stops the rest."""
    kind, subject, body = news
    for to in emails:
        try:
            _send_email(
                to,
                subject,
                body,
                test_cause=test_cause,
                kind=kind,
                about=cause_ref("group_buy", group_buy_id) if group_buy_id else None,
            )
        except Exception:  # noqa: BLE001 — best-effort, like every send here
            logger.exception("[group-buy] %s email failed", kind)


def notify_waitlist_place(
    email: str, title: str, group_buy_id: str, test_cause: bool = False
) -> None:
    """A place freed in a full group buy: the first on its waitlist is told.
    The place is not held (the events waitlist, MEH-3314, works the same)."""
    locale = email_language(email)
    words = booking_words(locale)
    subject = words.GROUP_PLACE_SUBJECT.format(title=title)
    body = words.GROUP_PLACE_BODY.format(
        title=title, group_url=_group_buy_url(group_buy_id, locale)
    )
    _tell_participant(
        email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_waitlist_place",
        about=cause_ref("group_buy", group_buy_id),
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
    window: Worded,
    notes: Worded,
    first: bool = False,
    test_cause: bool = False,
    place: Worded = "",
) -> None:
    """MEH-3597: the business set, changed or removed the pickup time of a
    group she joined. `window` = pickup_window(); "" = removed.
    `place` = place_line(): she has to come, so the mail says where (MEH-4467)."""
    locale = email_language(email)
    words = booking_words(locale)
    when = worded(window, locale)
    if not when:
        news = words.GROUP_PICKUP_REMOVED
    else:
        news = words.GROUP_PICKUP_SET if first else words.GROUP_PICKUP_MOVED
    # The same card as the reminder: where, when, how (pickup_text's order).
    facts = (
        worded(place, locale)
        + (words.PICKUP_TIME.format(window=when) if when else "")
        + worded(notes, locale)
    )
    subject = words.GROUP_PICKUP_SUBJECT.format(title=title)
    body = words.GROUP_PICKUP_BODY.format(
        news=news.format(title=title),
        facts=f"\n{facts}" if facts else "",
        if_not=words.GROUP_PICKUP_IF_NOT if when and not first else "",
        group_url=_group_buy_url(group_buy_id, locale),
    )
    _tell_participant(
        email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_pickup_changed",
        about=cause_ref("group_buy", group_buy_id),
    )


def send_pickup_changed(  # noqa: PLR0913 — BackgroundTasks entry, plain data
    emails: list[str],
    title: str,
    group_buy_id: str,
    window: Worded,
    notes: Worded,
    first: bool = False,
    test_cause: bool = False,
    place: Worded = "",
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
    locale = email_language(email)
    words = booking_words(locale)
    subject = words.GROUP_ALLERGENS_SUBJECT.format(title=title)
    body = words.GROUP_ALLERGENS_BODY.format(
        title=title, group_url=_group_buy_url(group_buy_id, locale)
    )
    _tell_participant(
        email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_allergens_changed",
        about=cause_ref("group_buy", group_buy_id),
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
    pickup: Worded,
    test_cause: bool = False,
    order: Worded = "",
) -> None:
    """MEH-3610: the reminder before pickup, once per group (the daily job,
    group_buy_pickup_reminder). «תזכורת», not «מחר»: a group whose pickup is
    later today gets the same mail, and «מחר» would be wrong there. `pickup` =
    the time, the place and the notes (pickup_lines + place_line). `order` =
    what she ordered (group_buy_price_text.own_order_lines)."""
    locale = email_language(email)
    words = booking_words(locale)
    lines = worded(pickup, locale)
    subject = words.GROUP_REMINDER_SUBJECT.format(title=title)
    body = words.GROUP_REMINDER_BODY.format(
        title=title,
        business=producer_name,
        order=worded(order, locale),
        pickup=f"{lines}\n" if lines else "",
        group_url=_group_buy_url(group_buy_id, locale),
    )
    _tell_participant(
        email,
        subject,
        body,
        test_cause=test_cause,
        kind="group_buy_pickup_reminder",
        about=cause_ref("group_buy", group_buy_id),
    )
