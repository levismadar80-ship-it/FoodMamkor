"""
Module:   draft_merge_emails
Purpose:  The two emails of the draft-twin flow (MEH-3865): the admin hears
          that a business sent for review looks like a draft she prepared, and
          the owner hears that the prepared page is now in his account.
Touches:  Resend (send_email). Reads nothing.
Does NOT: decide whether two businesses match (services/draft_twins.py) or
          move anything (routers/admin_draft_merge.py). Never tells the owner
          about a draft before the admin merged it.
Related:  services/auth_notifications.py notify_admin_draft_claimed (the same
          admin email shape) · services/auth_emails.py send_welcome_email
          (the owner greeting).
History:  MEH-3865 (creation). Copy: approved table on MEH-3865.
          MEH-3884: notify_admin_identity_matches — a business that looks like
          ANY existing one (with an owner or without), at signup and at
          submit-for-review. Copy: table on MEH-3883.
          MEH-3885: the two emails of a merge of two owned pages (the owner
          whose page went away, the owner whose page stayed).
"""

import logging
from dataclasses import dataclass
from typing import TYPE_CHECKING

from app.config import settings
from app.services import admin_digest
from app.services.auth_notifications import _sanitize_wa_param, _skip_test_cause
from app.services.email import send_email

if TYPE_CHECKING:  # MEH-3884: business_identity imports this module lazily
    from app.services.business_identity import IdentityMatch

logger = logging.getLogger(__name__)

# One short label per reason code of services/draft_twins.py.
REASON_LABELS = {
    "phone": "אותו טלפון",
    "email": "אותו מייל",
    "instagram": "אותו אינסטגרם",
    "website": "אותו אתר",
    "facebook": "אותו פייסבוק",
    "name_city": "אותו שם, אותה עיר",
    "name_contains_city": "שם דומה, אותה עיר",
}


def reasons_text(reasons: list[str]) -> str:
    return " · ".join(REASON_LABELS.get(r, r) for r in reasons)


def notify_admin_draft_twin(
    target_name: str,
    draft_name: str,
    reasons: list[str],
    test_cause: bool = False,
) -> None:
    """A business was sent for review, and a draft without an owner matches it."""
    if test_cause:
        _skip_test_cause("notify_admin_draft_twin", None)
        return
    # Both names were typed outside Mehamakor (the owner's one certainly):
    # flatten each so a crafted value cannot add a line to the message.
    safe_target = _sanitize_wa_param(target_name) or "ללא שם"
    # MEH-4148 (Sapir 02/12): a line in the morning digest, not an email.
    del draft_name, reasons  # the match and its reasons are in /admin/producers
    try:
        admin_digest.defer(admin_digest.CHECK, f"ייתכן שיש טיוטה מוכנה ל{safe_target}")
    except Exception as e:  # noqa: BLE001 — fire-and-forget, log with context
        logger.error(
            "[NOTIFY] Draft-twin digest line FAILED for '%s': %s", safe_target, e
        )


def notify_admin_identity_matches(
    new_name: str,
    matches: "list[IdentityMatch]",
    moment: str,
    test_cause: bool = False,
) -> None:
    """One email: a business that looks like one or more we already have."""
    if test_cause:
        _skip_test_cause("notify_admin_identity_matches", None)
        return
    # Every name and email was typed outside Mehamakor: flatten each so a
    # crafted value cannot add a line to the message (as notify_admin_draft_twin).
    safe_new = _sanitize_wa_param(new_name) or "ללא שם"
    # MEH-4148 (Sapir 02/12): a line in the morning digest, not an email.
    del matches, moment  # the matches are in /admin/producers
    try:
        admin_digest.defer(admin_digest.CHECK, f"ייתכן שיש כבר עמוד ל{safe_new}")
    except Exception as e:  # noqa: BLE001 — fire-and-forget, log with context
        logger.error(
            "[NOTIFY] Identity-match digest line FAILED for '%s': %s", safe_new, e
        )


def send_owner_draft_merged(
    email: str,
    name: str | None,
    draft_name: str,
    test_cause: bool = False,
) -> None:
    """The owner's prepared page is now the page in his account."""
    first_name = ((name or "").split() or [""])[0]
    greeting = f"שלום {first_name}," if first_name else "שלום,"
    safe_draft = _sanitize_wa_param(draft_name) or "העסק"
    body = (
        f"{greeting}\n\n"
        f"הכנו מראש חנות ל{safe_draft} במהמקור, וחיברנו אותה לחשבון שלכם.\n"
        f"המוצרים והפרטים שהוספתם עברו אליה, ואין יותר חנות כפולה.\n\n"
        f"אפשר לבדוק את החנות ולהשלים אותה בלוח הבקרה: "
        f"{settings.frontend_url}/producer/dashboard\n\n"
        f"יש שאלה? אפשר פשוט להשיב למייל הזה.\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    try:
        send_email(
            email,
            "מהמקור - החנות שהכנו לכם חוברה לחשבון",
            body,
            test_cause=test_cause,
            kind="page_merged",
        )
    except Exception as e:  # noqa: BLE001 — fire-and-forget, log with context
        logger.error("[EMAIL] Draft-merged email FAILED: %s", e)


@dataclass(frozen=True)
class MergedPage:
    """MEH-3885: what one owner's email says about a merge of two owned pages:
    the page HER email names, the other side's account (masked), and whether
    content moved (False when the kept page was already reviewed)."""

    name: str
    other_account: str | None
    content_moved: bool


def send_other_owner_merged(
    email: str,
    name: str | None,
    page: MergedPage,
    test_cause: bool = False,
) -> None:
    """MEH-3885: the page she opened was joined into the business's existing
    page, and her account is no longer linked to a business."""
    other_name, keep_owner_masked = page.name, page.other_account
    content_moved = page.content_moved
    first_name = ((name or "").split() or [""])[0]
    greeting = f"שלום {first_name}," if first_name else "שלום,"
    safe_other = _sanitize_wa_param(other_name) or "העסק"
    account = f" (החשבון {keep_owner_masked})" if keep_owner_masked else ""
    moved = (
        "מוצרים ופרטים שהוספתם ושלא היו בחנות הקיימת עברו אליה."
        if content_moved
        else "החנות הקיימת כבר באוויר, אז מה שהוספתם לא עבר אליה. "
        "בעלי העסק יכולים להוסיף אותו מלוח הבקרה."
    )
    body = (
        f"{greeting}\n\n"
        f"החנות שפתחתם ל{safe_other} במהמקור היא לעסק שכבר יש לו חנות אצלנו.\n"
        f"איחדנו את שתי החנויות לחנות אחת, שמנוהלת מהחשבון של בעלי העסק{account}.\n"
        f"{moved}\n\n"
        f"החשבון שלכם נשאר פעיל, אבל הוא כבר לא מחובר לעסק. כדי לעבוד על החנות, "
        f"אפשר לבקש מבעלי העסק להוסיף אתכם לצוות.\n\n"
        f"יש שאלה? אפשר פשוט להשיב למייל הזה.\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    try:
        send_email(
            email,
            "מהמקור - החנות שפתחתם אוחדה עם החנות הקיימת של העסק",
            body,
            test_cause=test_cause,
            kind="page_merged",
        )
    except Exception as e:  # noqa: BLE001 — fire-and-forget, log with context
        logger.error("[EMAIL] Other-owner merged email FAILED: %s", e)


def send_keep_owner_merged(
    email: str,
    name: str | None,
    page: MergedPage,
    test_cause: bool = False,
) -> None:
    """MEH-3885: a second page of her business was joined into hers."""
    keep_name, other_owner_masked = page.name, page.other_account
    content_moved = page.content_moved
    first_name = ((name or "").split() or [""])[0]
    greeting = f"שלום {first_name}," if first_name else "שלום,"
    safe_keep = _sanitize_wa_param(keep_name) or "העסק"
    account = f" מהחשבון {other_owner_masked}" if other_owner_masked else ""
    moved = (
        "מה שכבר היה בחנות שלכם נשאר כמו שהוא. מהחנות השנייה עברו רק מוצרים "
        "ופרטים שלא היו אצלכם."
        if content_moved
        else "החנות שלכם נשארת בדיוק כמו שהיא, והחנות השנייה הוסרה."
    )
    body = (
        f"{greeting}\n\n"
        f"נפתחה במהמקור חנות נוספת ל{safe_keep}{account}. "
        f"כדי שתהיה לעסק חנות אחת, איחדנו אותה עם החנות שלכם.\n"
        f"{moved}\n\n"
        f"כדאי לעבור על החנות שלכם בלוח הבקרה: {settings.frontend_url}/producer/dashboard\n"
        f"אם מי שפתח את החנות השנייה עובד אצלכם, אפשר להוסיף אותו לצוות מלוח הבקרה.\n\n"
        f"יש שאלה? אפשר פשוט להשיב למייל הזה.\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    try:
        send_email(
            email,
            "מהמקור - איחדנו חנות כפולה של העסק שלכם",
            body,
            test_cause=test_cause,
            kind="page_merged",
        )
    except Exception as e:  # noqa: BLE001 — fire-and-forget, log with context
        logger.error("[EMAIL] Keep-owner merged email FAILED: %s", e)
