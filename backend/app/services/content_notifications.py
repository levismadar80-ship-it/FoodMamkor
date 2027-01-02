"""Email notifications for recipe, kashrut and name moderation, and for reviews.

MEH-2602: the staging sweep (29/10) found that an owner hears nothing when
the team approves her recipe or her kashrut certificate, when a buyer leaves
a review, and that a buyer hears nothing when the owner answers. Experiences
already mail on every moderation outcome (experience_notifications.py); this
module gives the other surfaces the same courtesy and copies its tone.

All sends are best-effort through send_email() (Resend, fail-open). Callers
queue them as background tasks, so a mail problem never fails a request.

MEH-2952: every notifier takes `test_cause` — True when the business (or, for
`notify_reviewer_reply`, the business that replied) is a test row — and hands
it to send_email, which then sends nothing.
"""

from __future__ import annotations

from app.config import settings
from typing import Any

from app.services import owner_email_prefs
from app.services.email import send_email


def _one_line(text: str | None) -> str:
    # Same header-injection guard as experience_notifications: the admin's
    # free text never carries a line break into the mail.
    return (text or "").replace("\r", "").replace("\n", " ").strip()


def _link(path: str) -> str:
    return f"{settings.frontend_url}{path}"


def _where_to_look(path: str | None) -> str:
    """The last line of an approval. `path` is None while customers cannot open
    the page (a business still waiting, or paused): then the email must not say
    that the thing is showing, and links to the dashboard (MEH-4467)."""
    if path:
        return f"לצפייה: {_link(path)}"
    return f"ללוח הבקרה: {_link('/producer/dashboard')}"


# --- Recipes (admin_recipes.py) ---


def notify_recipe_approved(
    to_email: str, title: str, path: str | None, test_cause: bool = False
) -> None:
    published = " ופורסם" if path else ""
    showing = " ומופיע עכשיו בחנות שלכם במהמקור" if path else ""
    subject = f'מהמקור: המתכון "{_one_line(title)}" אושר{published}'
    body = (
        f"שלום,\n\n"
        f'המתכון "{title}" אושר{showing}.\n\n'
        f"{_where_to_look(path)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    send_email(to_email, subject, body, test_cause=test_cause, kind="recipe_approved")


def notify_recipe_changes_requested(
    to_email: str, title: str, feedback: str, test_cause: bool = False
) -> None:
    subject = f'מהמקור: נדרשים שינויים במתכון "{_one_line(title)}"'
    body = (
        f"שלום,\n\n"
        f'עברנו על המתכון "{title}" ונשמח לכמה התאמות לפני שנפרסם אותו.\n\n'
        f"הערות מהצוות:\n{_one_line(feedback)}\n\n"
        f"אחרי העדכון המתכון יחזור לבדיקה.\n"
        f"לעריכה: {_link('/producer/dashboard/recipes')}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    send_email(to_email, subject, body, test_cause=test_cause, kind="recipe_changes")


def notify_recipe_rejected(
    to_email: str, title: str, reason: str | None, test_cause: bool = False
) -> None:
    subject = f'מהמקור: עדכון לגבי המתכון "{_one_line(title)}"'
    reason_line = f"\nסיבה: {_one_line(reason)}\n" if _one_line(reason) else ""
    body = (
        f"שלום,\n\n"
        f'לצערנו המתכון "{title}" לא אושר לפרסום.{reason_line}\n'
        f"אפשר תמיד להעלות מתכון חדש מלוח הבקרה: "
        f"{_link('/producer/dashboard/recipes')}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    send_email(to_email, subject, body, test_cause=test_cause, kind="recipe_rejected")


# --- Kashrut (admin_kashrut.py) ---


def notify_kashrut_approved(
    to_email: str,
    producer_name: str,
    expires_on: str,
    path: str | None,
    test_cause: bool = False,
) -> None:
    showing = ", ותג הכשרות מופיע עכשיו בחנות שלכם" if path else ""
    subject = "מהמקור: תעודת הכשרות אושרה"
    body = (
        f"שלום,\n\n"
        f'תעודת הכשרות של "{producer_name}" אושרה{showing}.\n'
        f"התעודה רשומה אצלנו בתוקף עד {expires_on}. לפני שהיא פגה אפשר "
        f"להעלות תעודה מחודשת מלוח הבקרה.\n\n"
        f"{_where_to_look(path)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    send_email(to_email, subject, body, test_cause=test_cause, kind="kashrut_approved")


def notify_kashrut_rejected(
    to_email: str, producer_name: str, notes: str | None, test_cause: bool = False
) -> None:
    subject = "מהמקור: עדכון לגבי תעודת הכשרות"
    reason_line = f"\nהערות מהצוות: {_one_line(notes)}\n" if _one_line(notes) else ""
    body = (
        f"שלום,\n\n"
        f'לא יכולנו לאשר את תעודת הכשרות שהועלתה עבור "{producer_name}".'
        f"{reason_line}\n"
        f"אפשר להעלות תעודה מעודכנת מלוח הבקרה: "
        # MEH-2884 (audit item 11): open the kashrut card itself — #kashrut
        # resolves to the edit tab's "trust" group (lib/dashboard-edit-anchors.js).
        f"{_link('/producer/dashboard/edit#kashrut')}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    send_email(to_email, subject, body, test_cause=test_cause, kind="kashrut_rejected")


# --- Business video (producer_video.py, MEH-339) ---


def notify_video_approved(
    to_email: str, producer_name: str, path: str | None, test_cause: bool = False
) -> None:
    showing = ", והוא מופיע עכשיו בחנות שלכם" if path else ""
    subject = "מהמקור: הסרטון אושר"
    body = (
        f"שלום,\n\n"
        f'הסרטון של "{_one_line(producer_name)}" אושר{showing}.\n\n'
        f"{_where_to_look(path)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    send_email(to_email, subject, body, test_cause=test_cause, kind="video_approved")


def notify_video_rejected(
    to_email: str, producer_name: str, notes: str | None, test_cause: bool = False
) -> None:
    subject = "מהמקור: עדכון לגבי הסרטון"
    reason_line = f"\nהערות מהצוות: {_one_line(notes)}\n" if _one_line(notes) else ""
    body = (
        f"שלום,\n\n"
        f'לא יכולנו לאשר את הסרטון שנשלח עבור "{_one_line(producer_name)}".'
        f"{reason_line}\n"
        f"אפשר לשלוח קישור אחר מלוח הבקרה: "
        f"{_link('/producer/dashboard/edit#images')}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    send_email(to_email, subject, body, test_cause=test_cause, kind="video_rejected")


# --- Business name (producer_name_requests.py, MEH-4467) ---


def notify_name_approved(
    to_email: str,
    name: str,
    path: str | None,
    *,
    host_page: bool = False,
    test_cause: bool = False,
) -> None:
    """`path` is the public page, or None while customers cannot see it: then
    the email must not say that the name is showing."""
    page = "העמוד" if host_page else "החנות"
    if path:
        line = f'השם "{_one_line(name)}" מופיע עכשיו ב{page[1:]} שלכם: {_link(path)}'
    else:
        line = (
            f'השם "{_one_line(name)}" הוא עכשיו השם של {page} שלכם. '
            f"ללוח הבקרה: {_link('/producer/dashboard')}"
        )
    send_email(
        to_email,
        f"השם החדש של {page} אושר",
        f"שלום,\n\n{line}\n\nבברכה,\nצוות מהמקור",
        test_cause=test_cause,
        kind="name_change_approved",
    )


def notify_name_rejected(
    to_email: str, name: str, reason: str | None, test_cause: bool = False
) -> None:
    why = _one_line(reason)
    reason_line = f"הסיבה: {why}\n" if why else ""
    send_email(
        to_email,
        "השם החדש לא אושר",
        f"שלום,\n\n"
        f'לא אישרנו את השם "{_one_line(name)}", והשם הנוכחי נשאר.\n'
        f"{reason_line}"
        f"אפשר לשלוח שם אחר מלוח הבקרה: "
        f"{_link('/producer/dashboard/edit#business-name')}\n\n"
        f"בברכה,\nצוות מהמקור",
        test_cause=test_cause,
        kind="name_change_rejected",
    )


# --- Reviews (reviews.py) ---


def notify_owner_new_review(  # noqa: PLR0913 — +producer_id for the stop link
    to_email: str,
    producer_name: str,
    stars: int,
    path: str,
    test_cause: bool = False,
    producer_id: Any = None,
) -> None:
    subject = f"מהמקור: ביקורת חדשה על {_one_line(producer_name)}"
    body = (
        f"שלום,\n\n"
        f'לקוח השאיר ביקורת חדשה על "{producer_name}" ({stars} מתוך 5).\n'
        f"אפשר לקרוא אותה ולהגיב עליה בחנות שלכם.\n\n"
        f"לביקורת: {_link(path)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    headers = None
    if producer_id is not None:
        # Notifications audit 10/12: the «customer_activity» stop link.
        stop_line, headers = owner_email_prefs.stop_footer(
            producer_id, owner_email_prefs.CUSTOMER_ACTIVITY
        )
        body = f"{body}\n\n{stop_line}\n"
    send_email(
        to_email,
        subject,
        body,
        test_cause=test_cause,
        headers=headers,
        kind="review_new",
    )


def notify_reviewer_reply(
    to_email: str, producer_name: str, path: str, test_cause: bool = False
) -> None:
    subject = f"מהמקור: בית העסק {_one_line(producer_name)} הגיב לביקורת"
    body = (
        f"שלום,\n\n"
        f"בית העסק {producer_name} הגיב לביקורת שכתבתם במהמקור.\n\n"
        f"לקריאת התגובה: {_link(path)}\n\n"
        f"בברכה,\nצוות מהמקור"
    )
    send_email(to_email, subject, body, test_cause=test_cause, kind="review_reply")


# --- Brand posts (admin_social_posts.py, MEH-3324) ---


def notify_owner_brand_post(  # noqa: PLR0913 — one mail, its parts
    to_email: str,
    producer_name: str,
    post_url: str | None,
    collaborator: str | None,
    page_path: str,
    test_cause: bool = False,
    on_facebook: bool = True,
    tagged_in_story: bool = False,
) -> None:
    """The post about the business is live (Sapir 10/12): the link, the Collab
    invite to accept when there is one, and the page link. on_facebook=False
    when only Instagram took it (MEH-3327, 16/12). tagged_in_story only when
    Instagram confirmed the story (MEH-4467; the sentence is Sapir's, 29/12)."""
    name = _one_line(producer_name)
    subject = f"מהמקור: הפוסט על {name} עלה"
    parts = [
        "שלום,",
        f"היום פרסמנו פוסט על {name} באינסטגרם"
        f"{' ובפייסבוק' if on_facebook else ''} של מהמקור.",
    ]
    if post_url:
        parts.append(f"לפוסט: {post_url}")
    if collaborator:
        parts.append(
            f"שלחנו לחשבון האינסטגרם שלכם, @{_one_line(collaborator)}, הזמנה "
            "לשתף את הפוסט (Collab). ההזמנה מחכה בהתראות של אינסטגרם. אחרי "
            "שתאשרו אותה, הפוסט יופיע גם בפרופיל שלכם."
        )
    if tagged_in_story:
        parts.append(
            "תייגנו אתכם גם בסטורי, ואפשר להעלות את הסטורי גם אצלכם. "
            "הסטורי נעלם אחרי 24 שעות."
        )
    parts.append(f"החנות שלכם: {_link(page_path)}")
    parts.append("בברכה,\nצוות מהמקור")
    send_email(
        to_email,
        subject,
        "\n\n".join(parts),
        test_cause=test_cause,
        kind="brand_post_live",
    )


def notify_admin_brand_post_failed(
    producer_name: str,
    error: str,
    live_on_instagram: bool = False,
    on_facebook: bool = False,
    story_failed: bool = False,
) -> None:
    """MEH-3327 (16/12): an approved brand post did not fully go out. Sapir
    hears at once; the row on /admin/social-posts carries the reason. Nothing
    retries by itself. live_on_instagram: the post is up, and only Facebook,
    the story (MEH-4467) or both are missing."""
    if not settings.admin_email:
        return
    name = _one_line(producer_name)
    if live_on_instagram and story_failed and "לא ידוע אם הסטורי עלה" in error:
        subject = f"מהמקור: לא ידוע אם הסטורי על {name} עלה"
        first = (
            f"הפוסט על {name} עלה באינסטגרם ובפייסבוק."
            if on_facebook
            else f"הפוסט על {name} עלה באינסטגרם, אבל לא בפייסבוק."
        )
    elif live_on_instagram and story_failed:
        subject = f"מהמקור: הסטורי על {name} לא עלה"
        first = (
            f"הפוסט על {name} עלה באינסטגרם ובפייסבוק, אבל הסטורי לא."
            if on_facebook
            else f"הפוסט על {name} עלה באינסטגרם, אבל לא בפייסבוק, וגם הסטורי לא עלה."
        )
    elif live_on_instagram:
        subject = f"מהמקור: הפוסט על {name} עלה רק באינסטגרם"
        first = f"הפוסט על {name} עלה באינסטגרם, אבל לא בפייסבוק."
    else:
        subject = f"מהמקור: הפוסט על {name} לא עלה"
        first = f"הפוסט על {name} לא עלה."
    body = "\n\n".join(
        [
            first,
            f"הסיבה: {_one_line(error)}",
            f"הפרטים במסך הפוסטים: {_link('/admin/social-posts')}",
        ]
    )
    send_email(settings.admin_email, subject, body, kind="brand_post_failed")
