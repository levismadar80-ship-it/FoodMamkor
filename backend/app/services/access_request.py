"""
Module:   access_request
Purpose:  «בקשת גישה» on the sign-up warning: email the owner of the page the
          warning named, with the requester's name and address and where to
          add her to the team (MEH-4096, step 4 of the duplicate-business
          order Sapir approved on 26/11). A page we prepared that has no
          account yet: the same press tells the admin, who hands it over
          (MEH-4590).
Touches:  reads users (the owner's test flag); reads and writes one
          admin_settings row per business (KEY_PREFIX + id: the day's count
          and who asked this week); sends one email via
          app.services.email.send_email_result (Resend, fail-open).
          On a test shop (start_handover): a WhatsApp code or an email to the
          saved contact, and the producers `owner_invite_*` columns.
Does NOT: grant anything by itself. For a real shop it makes no claim link or
          owner invite: the admin makes one and sends it to the saved contact.
          The owner adds her through the staff invite
          (routers/producer_staff.py, MEH-3526), and she accepts from an
          account with that address. Does not choose the business either:
          routers/producer_access_request.py passes the match that
          business_identity.signup_match found from the typed phone, or the
          ownerless business whose page the request came from.
Related:  services/business_identity.py:signup_match ·
          services/identity_nightly_scan.py (the same admin_settings-row shape) ·
          frontend/components/RegisterIdentityCheck.jsx (the button).
History:  MEH-4096 (creation, 01/12/2026; copy approved by Sapir 01/12:
          «מאשרת את הניסוח שתבחר»); MEH-4590 (a page with no account asks
          the admin, 31/12/2026; also from the live page itself, and the
          email names the saved contact to write to).
"""

from __future__ import annotations

import json
import logging
from datetime import date, timedelta
from typing import Any, Literal, cast

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import AdminSetting, Producer, User
from app.services.auth_notifications import _sanitize_wa_param
from app.services.auth_emails import send_ownership_link_email
from app.services.business_identity import IdentityMatch, email_key, real_phone
from app.services.claim_phone_code import (
    codes_sent_today,
    issue_claim_code,
    spend_claim_code,
)
from app.services.email import send_email_result
from app.services.invite_gate import assert_invitable_content
from app.services.order_access import business_has_owner
from app.services.producer_listing import is_business_row
from app.services.product_order_menu import is_test_run
from app.services.signup_race import canonical_email
from app.utils.clock import israel_today, utc_now
from app.utils.phone import canonical_il_msisdn

logger = logging.getLogger(__name__)

# One row per business: {"day": "YYYY-MM-DD", "count": n, "asked": {email: day}}.
# A key-value row and not a table: no schema change (db.md).
KEY_PREFIX = "access_request:"
# An owner (or the admin, for a page with no account) hears from at most this
# many people a day …
PER_BUSINESS_PER_DAY = 3
# … and from the same person once in this many days.
SAME_REQUESTER_DAYS = 7
# The statuses in which the admin's edit page can hand a page over
# (frontend/components/admin/AccountLinkPanel.jsx, MEH-4273).
_HANDOVER_STATUSES = frozenset({"draft", "approved", "inactive"})
# The match reason of a request that came from the business page itself, not
# from a match found at sign-up: the admin's email opens differently.
FROM_PAGE = "business_page"


def _load_requests(row: AdminSetting | None) -> dict[str, Any]:
    raw = cast("str | None", row.value) if row is not None else None
    try:
        state = json.loads(raw) if raw else {}
    except ValueError:
        logger.warning(
            "[MEH-4096] saved access-request row unreadable; reading it as empty"
        )
        return {}
    return state if isinstance(state, dict) else {}


def _asked_recently(state: dict[str, Any], requester: str, today: date) -> bool:
    asked = state.get("asked")
    last = asked.get(requester) if isinstance(asked, dict) else None
    if not isinstance(last, str):
        return False
    try:
        return today - date.fromisoformat(last) < timedelta(days=SAME_REQUESTER_DAYS)
    except ValueError:
        return False


def _day_full(state: dict[str, Any], today: date) -> bool:
    count = state.get("count") if state.get("day") == today.isoformat() else 0
    return isinstance(count, int) and count >= PER_BUSINESS_PER_DAY


def _recorded(state: dict[str, Any], requester: str, today: date) -> str:
    """The row after one more sent request: this week's askers only, so it
    stays small however many people ever ask."""
    cutoff = today - timedelta(days=SAME_REQUESTER_DAYS)
    asked_raw = state.get("asked")
    asked: dict[str, str] = {}
    if isinstance(asked_raw, dict):
        for k, v in asked_raw.items():
            try:
                if isinstance(k, str) and date.fromisoformat(v) > cutoff:
                    asked[k] = v
            except (TypeError, ValueError):
                continue
    asked[requester] = today.isoformat()
    same_day = state.get("day") == today.isoformat()
    prior = state.get("count")
    count = prior if same_day and isinstance(prior, int) else 0
    return json.dumps({"day": today.isoformat(), "count": count + 1, "asked": asked})


def build_access_request_email(business: str, name: str, email: str) -> tuple[str, str]:
    """(subject, body). Copy approved by Sapir 01/12 («מאשרת את הניסוח שתבחר»)."""
    # Every value here was typed outside Mehamakor: flattened so a crafted
    # value cannot add a line (as identity_nightly_scan._pair_line).
    biz = _sanitize_wa_param(business) or "העסק"
    who = _sanitize_wa_param(name)
    addr = _sanitize_wa_param(email)
    subject = f"מהמקור - בקשה להצטרף לצוות של {biz}"
    body = (
        f"התקבלה במהמקור בקשה להצטרף לצוות של {biz}.\n"
        f"הבקשה נשלחה בשם {who}, מהמייל {addr}.\n\n"
        "מכירים? אפשר להוסיף לצוות בלוח הבקרה, בעמוד «כלים»: "
        f"{settings.frontend_url}/producer/dashboard/tools\n"
        "לא מכירים? אין צורך לעשות כלום. הבקשה לא נותנת גישה לחנות שלכם."
    )
    return subject, body


def _saved_contacts(producer: Any) -> list[str]:
    """The phones and the email saved on the business: the only ones the page
    may be handed to."""
    saved = (producer.phone, producer.secondary_phone, producer.contact_email)
    flat = [_sanitize_wa_param(str(value)) for value in saved if value]
    return [value for value in flat if value]


def can_request_ownership(db: Session, producer: Any, viewer: User | None) -> bool:
    """Does the business page offer «לניהול החנות»: a live business that no
    account owns, with a saved phone or email. Without one the window's
    promise («ניצור קשר בטלפון או במייל … ששמורים אצלנו») would be untrue.
    An admin sees it on a test shop too: the trial of
    start_handover runs there."""
    return (
        is_business_row(producer, include_test=is_test_run(producer, viewer))
        and bool(_saved_contacts(producer))
        and not business_has_owner(db, producer.id)
    )


def build_unowned_request_email(
    match: IdentityMatch, name: str, email: str, contacts: list[str]
) -> tuple[str, str]:
    """(subject, body) to the admin: someone asked for a page that has no
    account, at sign-up or on the page itself (MEH-4590). Neither proves who
    asked, and the email says so. `contacts` are the saved ones: she writes to
    those, and with none there is nobody to check with, so no hand-over.
    The way to hand a page over is on its edit page only while it is a draft,
    approved or hidden (AccountLinkPanel.jsx); for any other status the email
    says that there is no link: no screen moves such a page back."""
    biz = _sanitize_wa_param(match.name or "") or "העסק"
    if match.status in _HANDOVER_STATUSES:
        step = "במסך העריכה של החנות נמצא «הקישור לשיוך החשבון»."
    else:
        step = (
            "החנות ממתינה לאישור או נדחתה, ולכן אין לה «הקישור לשיוך החשבון». "
            "הוא קיים רק בטיוטה, בחנות שאושרה ובחנות מוסתרת."
        )
    if FROM_PAGE in match.reasons:
        opening = f"בחנות של {biz} ביקשו לנהל אותה."
    else:
        opening = f"בהרשמה נמצאה התאמה לחנות שהכנו עבור {biz}, וביקשו לקבל אותה."
    if contacts:
        todo = (
            f"הפרטים ששמורים אצלנו לעסק: {', '.join(contacts)}\n"
            "קודם מוודאים בטלפון או במייל האלה שהבקשה באמת מהם. "
            f"{step} את הקישור שולחים רק לטלפון או למייל ששמורים אצלנו "
            "לעסק הזה, ולא למייל שבבקשה.\nמסך העריכה: "
        )
    else:
        todo = (
            "אין אצלנו טלפון או מייל שמורים לעסק הזה, ולכן לא מעבירים את החנות "
            "לפי הבקשה הזאת בלבד. אם בחנות יש אינסטגרם או פייסבוק של "
            "העסק, אפשר לשאול שם אם הבקשה באמת מהם.\nמסך העריכה: "
        )
    subject = f"מהמקור - ביקשו לקבל את החנות של {biz}"
    body = (
        f"{opening}\n"
        f"הבקשה נשלחה בשם {_sanitize_wa_param(name)}, "
        f"{_sanitize_wa_param(email)}. זה עוד לא מוכיח בעלות על העסק.\n\n"
        f"{todo}"
        f"{settings.frontend_url}/admin/producers/{match.producer_id}/edit?tab=owner"
    )
    return subject, body


def _owner_is_test(db: Session, owner_email: str) -> bool:
    flag = (
        db.query(User.is_test)
        .filter(func.lower(User.email) == canonical_email(owner_email))
        .limit(1)
        .scalar()
    )
    return bool(flag)


def _count_request(db: Session, producer_id: Any, requester: str) -> str:
    """Lock the business's row and count this request. "full" (the day's cap),
    "repeat" (asked this week: nothing to send), "race"
    (a first row inserted twice) or "claimed" (counted, uncommitted: the
    caller commits after the send, or rolls back).

    "full" is decided FIRST, for everyone: on a full day every address gets
    the same `false`, so the answer never tells who asked before or which
    address is the owner's (rule-5a review, 01/12). The owner's own address is
    counted like any other for the same reason (MEH-4900)."""
    key = f"{KEY_PREFIX}{producer_id}"
    today = israel_today()
    # The row lock keeps two clicks from both passing the cap.
    row: Any = (
        db.query(AdminSetting).filter(AdminSetting.key == key).with_for_update().first()
    )
    state = _load_requests(row)
    if _day_full(state, today):
        logger.info("[MEH-4096] access requests for %s capped for today", producer_id)
        return "full"
    if _asked_recently(state, requester, today):
        return "repeat"
    value = _recorded(state, requester, today)
    if row is None:
        db.add(AdminSetting(key=key, value=value))
    else:
        row.value = value
    try:
        db.flush()
    except IntegrityError:
        return "race"
    return "claimed"


def request_access(
    db: Session,
    match: IdentityMatch,
    *,
    name: str,
    email: str,
    requester_is_test: bool = False,
) -> bool:
    """Email the owner of `match`, or the admin when the page has no account
    (MEH-4590). True when the request is done, which
    includes a repeat inside the week and the owner asking for her own page:
    the answer must not tell the two apart from a real send. False when there
    is nobody to write to, the day's cap is reached (for every address alike), or the
    send failed (nothing is counted then). The row lock is held across the
    send, so a click that races this one waits for its outcome."""
    requester = email_key(email)
    owner = match.owner_email
    to = owner or settings.admin_email
    if not to:
        logger.error("[MEH-4590] ADMIN_EMAIL is not set: a shop request was dropped")
        return False
    if requester is None:
        return False
    own = owner is not None and email_key(owner) == requester
    claim = _count_request(db, match.producer_id, requester)
    if claim == "race":  # the other request's row is committed now: count on it
        db.rollback()
        claim = _count_request(db, match.producer_id, requester)
    if claim != "claimed":
        db.rollback()
        return claim == "repeat"
    if own:  # counted like the rest; she does not need a mail from herself
        db.commit()
        return True
    if owner is None:
        contacts = _saved_contacts(db.get(Producer, match.producer_id))
        subject, body = build_unowned_request_email(match, name, email, contacts)
    else:
        subject, body = build_access_request_email(match.name or "", name, email)
    outcome = send_email_result(
        to,
        subject,
        body,
        # DO NOT set a reply address for the admin's email: a reply would hand
        # the page to whoever typed the phone (MEH-4590).
        reply_to=email if owner else None,
        # A page with no account needs no flag of its own: signup_match shows a
        # test business only to a test user.
        test_cause=requester_is_test
        or (owner is not None and _owner_is_test(db, owner)),
        kind="access_request" if owner else "admin_shop_request",
    )
    if outcome not in ("sent", "skipped_test"):
        db.rollback()
        logger.warning("[MEH-4096] access request email not sent: %s", outcome)
        return False
    db.commit()
    return True


# --- the shop goes to its owner with no person in between (MEH-4590) ---------
# Sapir, 31/12/2026: «אני לא רוצה עוד עבודה בלנהל את זה». Whoever asked on the
# page proves that she holds the phone or the mailbox SAVED on it, and gets the
# owner invite an admin would have sent. Nothing typed is ever a destination.
# The invite's own page connects her, after its email code and declarations.

Step = Literal["code", "link"]

# Fewer than the claim page's 5: that one needs a signed-in account behind it,
# this one is open to any visitor and rings the business's own phone.
HANDOVER_CODES_PER_DAY = 3


def handover_enabled(producer: Producer) -> bool:
    """DO NOT open this to real shops by dropping `is_test`: Sapir approved a
    trial on a test shop only (her card, 31/12/2026)."""
    return bool(producer.is_test)


def _contact_of_two(db: Session, producer: Producer) -> tuple[bool, bool]:
    """Is the saved phone / email on another business too. Then holding it
    does not say which of them she runs, and a person decides."""
    phone, email = real_phone(producer.phone), email_key(producer.contact_email)  # type: ignore[arg-type]
    phones: set[str | None] = set()
    emails: set[str | None] = set()
    for first, second, mail in db.query(
        Producer.phone, Producer.secondary_phone, Producer.contact_email
    ).filter(Producer.id != producer.id):
        phones |= {real_phone(first), real_phone(second)}
        emails.add(email_key(mail))
    return phone in phones, email in emails


def _can_get_a_code(producer: Producer) -> bool:
    from app.routers.producer_me_review import _otp_test_code_for

    # A landline has no WhatsApp; a dummy number is nobody's.
    if not real_phone(producer.phone) or not canonical_il_msisdn(producer.phone):  # type: ignore[arg-type]
        return False
    # Nothing is ever sent for a test shop, so only a number with a fixed test
    # code can finish; any other would wait for a code that never comes.
    return not producer.is_test or _otp_test_code_for(str(producer.phone)) is not None


def _send_code(db: Session, producer: Producer) -> bool:
    if codes_sent_today(db, producer) >= HANDOVER_CODES_PER_DAY:
        return False
    try:
        issue_claim_code(db, producer, test_cause=bool(producer.is_test))
    except HTTPException:  # WhatsApp did not take it, and the code is gone
        return False
    return True


def _send_link(db: Session, producer: Producer) -> bool:
    from app.routers.producer_owner_invite import _invite_url, _mint

    expires = producer.owner_invite_expires_at
    # DO NOT mint over a live invite: that kills the link its holder has, and
    # here any visitor could do it with one press.
    if producer.owner_invite_token_hash and expires and expires > utc_now():
        return False
    token, _ = _mint(producer, None)
    producer.owner_invite_email = None  # type: ignore[assignment]
    producer.owner_invite_name = None  # type: ignore[assignment]
    # DO NOT write owner_invite_consent_note here or in finish_handover: it is
    # the owner's recorded consent, and _claim_link_usable revives an old /c/
    # link on it.
    outcome = send_ownership_link_email(
        str(producer.contact_email),
        str(producer.name),
        _invite_url(token),
        test_cause=bool(producer.is_test),
    )
    # Not "skipped_test" either: nobody would hold the link, and it would block
    # a new one for a week. So a test shop's email request goes to a person.
    if outcome != "sent":
        db.rollback()
        return False
    db.commit()
    return True


def start_handover(db: Session, producer: Producer) -> Step | None:
    """Send the code or the link and say which, or None when a person has to
    handle the request: the caller then mails the admin as before. The caller
    has checked that the page offers the request at all."""
    from app.routers.producer_owner_invite import _load_invitable

    if not handover_enabled(producer):
        return None
    producer_id = producer.id
    try:
        # Locks the row, so presses that land together are counted in turn.
        locked = _load_invitable(db, producer_id)  # type: ignore[arg-type]
        assert_invitable_content(db, locked)
    except HTTPException:
        db.rollback()
        return None
    if not handover_enabled(locked):  # again, on the row as it is under the lock
        db.rollback()
        return None
    shared_phone, shared_email = _contact_of_two(db, locked)
    step: Step | None = None
    if _can_get_a_code(locked):
        if not shared_phone and _send_code(db, locked):
            step = "code"
    elif locked.contact_email and not shared_email and _send_link(db, locked):
        step = "link"
    if step is None:
        db.rollback()
    logger.info("[MEH-4590] shop hand-over for %s: %s", producer_id, step)
    return step


def finish_handover(
    db: Session, producer: Producer, code: str, name: str
) -> str | None:
    """The invite token for whoever typed the code, or None for a wrong or
    dead code. An older live invite dies here, and may: she proved the phone."""
    from app.routers.producer_owner_invite import _load_invitable, _mint

    if not handover_enabled(producer):
        return None
    locked = _load_invitable(db, producer.id)  # type: ignore[arg-type]
    if not handover_enabled(locked) or not spend_claim_code(db, locked, code):
        return None
    locked.phone_verified = True  # type: ignore[assignment]
    token, _ = _mint(locked, None)
    locked.owner_invite_email = None  # type: ignore[assignment]
    locked.owner_invite_name = name  # type: ignore[assignment]
    producer_id = locked.id
    db.commit()
    logger.info("[MEH-4590] saved phone of %s proved", producer_id)
    return token
