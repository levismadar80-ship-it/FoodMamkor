"""
Module:   report_notifications
Purpose:  Tell the admin, by email, that a business was just reported
          (D12 of the 14/11 grill retro, MEH-3223). Before this a report only
          moved a counter in the admin menu, while ADMIN.md promises a reply
          within 24 hours.
Touches:  Resend (send_email). No DB.
Does NOT: decide whether to send — reports.report_producer queues this only
          after its commit succeeded, so a duplicate report (409) sends
          nothing. No WhatsApp: a free-text message reaches the admin only
          inside Meta's 24-hour window, so it would mostly be dropped
          (the MEH-3147 finding for the other admin notifiers).
Related:  backend/app/routers/reports.py::report_producer ·
          services/auth_notifications.py::notify_admin_new_category_request
          (same shape: admin_email, fail-open, flattened free text).
History:  MEH-3223 (creation); MEH-4182 (an item report names the item)
"""

import logging

from app.config import settings
from app.services.email import send_email
from app.services.sanitization import unlinked

logger = logging.getLogger(__name__)

# The reporter's own words go into the mail; cap them like the WhatsApp
# notifiers cap free text, and flatten line breaks so a crafted reason cannot
# fake extra lines (a second "לטיפול:" link) under it.
_REASON_CAP = 500

# The words the reporter chose from (messages he.json report.category_*).
CATEGORY_LABELS = {
    "food_safety": "בעיה בבטיחות המזון",
    "misleading": "העמוד מטעה או מתחזה לבית עסק אחר",
    "order": "בעיה בהזמנה או בתשלום",
    "other": "בעיה אחרת",
}
# The same choice reads otherwise in an item's window (report.category_item_wrong).
ITEM_MISLEADING = "המידע לא נכון או מטעה"


def _flat(text: str | None) -> str:
    return " ".join((text or "").split())[:_REASON_CAP]


def notify_admin_new_report(  # noqa: PLR0913 — plain values for a background task
    producer_name: str,
    reason: str,
    open_count: int,
    test_cause: bool = False,
    item: str | None = None,
    category: str | None = None,
    guest: bool = False,
    reporter_email: str | None = None,
) -> None:
    """BackgroundTask entry point — never raises (nothing would catch it).
    MEH-4182: `item` («מתכון «שם»») names a reported item of the business.
    `reporter_email` is what she typed to be answered on; it lives only here."""
    if not settings.admin_email:
        return
    name = _flat(producer_name)
    subject = f"מהמקור - דיווח חדש על {name}"
    if category == "food_safety":
        subject = f"מהמקור - דיווח על בטיחות מזון: {name}"
    first = (
        f"דיווח חדש על {_flat(item)} של בית העסק {name}.\n"
        if item
        else f"דיווח חדש על בית העסק {name}.\n"
    )
    chosen = CATEGORY_LABELS.get(category or "")
    if item and category == "misleading":
        chosen = ITEM_MISLEADING
    body = (
        first
        + (f"סוג: {chosen}\n" if chosen else "")
        + f"סיבה: {unlinked(_flat(reason))}\n"
        + ("הדיווח נשלח בלי חשבון.\n" if guest else "")
        + (f"מייל לחזרה: {_flat(reporter_email)}\n" if reporter_email else "")
        + f"דיווחים פתוחים על בית העסק: {open_count}\n"
        f"לטיפול: {settings.frontend_url}/admin/reports"
    )
    try:
        send_email(
            settings.admin_email,
            subject,
            body,
            reply_to=reporter_email,
            test_cause=test_cause,
            kind="admin_report",
        )
    except Exception as e:  # noqa: BLE001 — fire-and-forget, log with context
        logger.error("[NOTIFY] Admin new-report email FAILED for '%s': %s", name, e)
