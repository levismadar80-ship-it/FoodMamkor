"""Email notifications for the experiences moderation flow.

All sends are best-effort via the shared send_email() helper (Resend HTTP API).
The admin_experiences router must never fail because an email didn't go out.

MEH-2952: every notifier takes `test_cause` — True when the host account or
its business is a seeded test row (`host_test_cause`) — and send_email then
sends nothing.
"""

from __future__ import annotations

from typing import Any
import logging

from app.config import settings
from app.services.email import send_email

logger = logging.getLogger(__name__)


def host_test_cause(host: Any) -> bool:
    """MEH-2952: the host (a User) or the business she owns is a test row."""
    if host is None:
        return False
    producer = getattr(host, "producer", None)
    return bool(host.is_test or (producer is not None and producer.is_test))


def _send_email(
    to_email: str, subject: str, body: str, test_cause: bool = False, **opts: Any
) -> None:
    # MEH-3839: `kind=` passes through in opts.
    send_email(to_email, subject, body, test_cause=test_cause, **opts)


# --- Templates ---


def notify_admin_new_submission(
    title: str,
    host_name: str,
    city: str | None,
    moderation_status: str,
    test_cause: bool = False,
) -> None:
    """Fired from POST /experiences once the row is persisted.

    MEH-4148 (Sapir 02/12): a line in the admin's morning digest, not an
    email. The queue, with the AI verdict, is in /admin/experiences."""
    del host_name, city, moderation_status
    if test_cause:  # MEH-2952
        logger.info("[notifications] experience digest line skipped: test row")
        return
    from app.services import admin_digest
    from app.services.auth_notifications import _sanitize_wa_param

    # The title is typed by the host: flattened so it cannot add a line.
    admin_digest.defer(
        admin_digest.APPROVE, f"סדנה או חוויה חדשה: {_sanitize_wa_param(title)}"
    )


def notify_admin_edit_waiting(title: str, test_cause: bool = False) -> None:
    """An edit took a workshop that was up off the site until she approves it:
    a line in the same morning digest as a new one (MEH-4148)."""
    if test_cause:  # MEH-2952
        logger.info("[notifications] experience digest line skipped: test row")
        return
    from app.services import admin_digest
    from app.services.auth_notifications import _sanitize_wa_param

    admin_digest.defer(
        admin_digest.APPROVE,
        f"סדנה שנערכה ולא מוצגת באתר עד לאישור: {_sanitize_wa_param(title)}",
    )


def notify_host_approved(
    host_email: str,
    title: str,
    experience_id: str,
    test_cause: bool = False,
    on_site: bool = True,
) -> None:
    """`on_site`: False while the business itself waits for approval. The page
    is a 404 until then, so the email says when it opens and links nowhere."""
    where = (
        "הדף באתר פתוח עכשיו לכולם.\n\n"
        f"לצפייה: {settings.frontend_url}/experiences/{experience_id}\n\n"
        if on_site
        else "הדף ייפתח לכולם כשבית העסק שלכם יאושר.\n\n"
    )
    subject = f'מהמקור: אישרנו את "{title}"'
    body = f'שלום,\n\nשמחים לבשר שאישרנו את "{title}".\n{where}בברכה,\nצוות מהמקור'
    _send_email(
        host_email, subject, body, test_cause=test_cause, kind="experience_approved"
    )


def notify_host_changes_requested(
    host_email: str,
    title: str,
    experience_id: str,
    feedback: str,
    test_cause: bool = False,
) -> None:
    feedback = feedback.replace("\r", "").replace("\n", " ")
    subject = f'מהמקור: נדרשים שינויים ב"{title}"'
    body = (
        f"שלום,\n\n"
        f'צוות מהמקור עבר על "{title}" ומבקש כמה התאמות '
        f"לפני הפרסום.\n\n"
        f"הערות מהצוות:\n{feedback}\n\n"
        f"אחרי שתעדכנו את הפרטים, נבדוק שוב. אין צורך לשלוח מחדש.\n"
        # The item is not public yet, so the public page is a 404 for her.
        f"לעריכה: {settings.frontend_url}/producer/dashboard/experiences/{experience_id}/edit\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    _send_email(
        host_email, subject, body, test_cause=test_cause, kind="experience_changes"
    )


def notify_host_rejected(
    host_email: str, title: str, reason: str, test_cause: bool = False
) -> None:
    reason = reason.replace("\r", "").replace("\n", " ") if reason else reason
    subject = f'מהמקור: עדכון לגבי "{title}"'
    reason_line = f"\nסיבה: {reason}\n" if reason else ""
    body = (
        f"שלום,\n\n"
        f'לצערנו לא אישרנו את "{title}" לפרסום במהמקור.{reason_line}\n'
        # MEH-1965: was the bare relative path "ב-/about". An email has no base
        # URL, so that rendered as literal unclickable text — in the one email
        # where the recipient most needs the contact route. Every other link in
        # every other email body in this repo interpolates settings.frontend_url;
        # this was the only exception (measured by grep across all send sites).
        f"לפרטים נוספים אפשר לכתוב לנו: "
        f"{settings.frontend_url}/contact\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    _send_email(
        host_email, subject, body, test_cause=test_cause, kind="experience_rejected"
    )


def notify_host_taken_down(
    host_email: str,
    title: str,
    reason: str,
    signups_cancelled: bool,
    test_cause: bool = False,
) -> None:
    """A workshop that was already on the site came down (MEH-4467)."""
    title = " ".join(title.split())
    reason = " ".join(reason.split())
    signups = (
        "ביטלנו את ההרשמות שנעשו דרך האתר ושלחנו על כך מייל לנרשמים."
        if signups_cancelled
        else ""
    )
    parts = (
        "שלום,",
        f'הסדנה "{title}" כבר לא מופיעה במהמקור.',
        f"סיבה: {reason}" if reason else "",
        signups,
        f"לשאלות אפשר לכתוב לנו: {settings.frontend_url}/contact",
        "בברכה,\nצוות מהמקור",
    )
    _send_email(
        host_email,
        f'מהמקור: עדכון לגבי "{title}"',
        "\n\n".join(p for p in parts if p),
        test_cause=test_cause,
        kind="experience_taken_down",
    )
