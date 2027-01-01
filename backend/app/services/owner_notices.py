# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   owner_notices
Purpose:  The emails that tell a business owner what the team changed on her
          page and nobody told her about (MEH-4467): a video, a kashrut badge
          or an update taken down, an organic or olive-oil certificate, a
          stamp on a package, the «מאומת» badge, and order copies that stopped.
Touches:  sends through services/email.py (mail_owner_after, after the route's
          commit) or owes a row in the email outbox (owe_owner, inside the
          caller's transaction).
Does NOT: decide when a change happened: each caller compares before and after
          and calls only for a change the owner's customers could see.
Related:  backend/app/services/content_notifications.py (the older notices,
          whose tone and closing lines these keep).
History:  MEH-4467 (creation). Copy: approved by Sapir 30/12/2026, after a
          review of each sentence against the code.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, NamedTuple

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.models.order_destinations import ProducerOrderDestination
from app.services.business_owner import owner_account, owner_email
from app.services.content_notifications import _link, _one_line, _where_to_look
from app.services.email import send_email
from app.services.email_outbox import enqueue_email
from app.services.rescue_emails import israel_date
from app.utils.phone import local_digits

_EDIT = "/producer/dashboard/edit"
_REPLY = "לשאלות אפשר להשיב למייל הזה."
# As the page shows them (kashrut.badges and badges in frontend/messages/he.json;
# tests/test_owner_notices.py keeps the two equal).
BADGE_LABELS = {
    "rabanut": "כשר מרבנות",
    "badatz": "בד״ץ",
    "chalak": "בשר חלק (גלאט)",
    "mehadrin": "מהדרין",
    "shmitta": "שמיטה",
    "kilayim": "ללא כלאיים",
    "organic-certified": "אורגני בתעודה",
    "olive-oil-lab": "בדיקת מעבדה לשמן",
    "olive-oil-board": "אישור מועצת הזית",
}
_SNIPPET = 40


class OwnerMail(NamedTuple):
    kind: str
    subject: str
    body: str


def _letter(kind: str, subject: str, *parts: str | None) -> OwnerMail:
    text = "\n\n".join(p for p in ("שלום,", *parts, "בברכה,\nצוות מהמקור") if p)
    return OwnerMail(kind, f"מהמקור: {subject}", text)


def _notes(notes: str | None) -> str | None:
    line = _one_line(notes)
    return f"הערות מהצוות: {line}" if line else None


def _post_start(text: str) -> str:
    line = " ".join(text.split())
    if len(line) <= _SNIPPET:
        return line
    return line[:_SNIPPET].rsplit(" ", 1)[0] + "…"


def mail_owner_after(
    db: Session, background_tasks: BackgroundTasks, producer: Any, mail: OwnerMail
) -> None:
    """Send it once the response left. Call after the commit."""
    email = owner_email(db, producer.id)
    if email:
        background_tasks.add_task(
            send_email,
            email,
            mail.subject,
            mail.body,
            test_cause=bool(producer.is_test),  # MEH-2952
            kind=mail.kind,
        )


def owe_owner(db: Session, producer: Any, mail: OwnerMail) -> None:
    """Owe it in the caller's transaction, for a job that has no response."""
    owner = owner_account(db, producer.id)
    if owner is not None:
        enqueue_email(
            db,
            mail.kind,
            owner.email,  # type: ignore[arg-type]  # users.email is NOT NULL and enqueue_email also takes None; mypy sees Column[str]
            mail.subject,
            mail.body,
            test_cause=bool(producer.is_test or owner.is_test),
        )


# --- the page ---


def video_removed(name: str) -> OwnerMail:
    return _letter(
        "video_removed",
        "עדכון לגבי הסרטון",
        f'הסרטון של "{_one_line(name)}" כבר לא מופיע בחנות שלכם.',
        f"אפשר לשלוח קישור אחר מלוח הבקרה: {_link(_EDIT + '#images')}",
        _REPLY,
    )


def kashrut_removed(
    name: str, badge_code: str, any_left: bool, notes: str | None
) -> OwnerMail:
    badge = f'התג "{BADGE_LABELS[badge_code]}"' if any_left else "תג הכשרות"
    return _letter(
        "kashrut_removed",
        "עדכון לגבי תעודת הכשרות",
        f'{badge} של "{_one_line(name)}" כבר לא מופיע בחנות שלכם.',
        _notes(notes),
        f"אפשר להעלות תעודה מעודכנת מלוח הבקרה: {_link(_EDIT + '#kashrut')}",
    )


def certificate_approved(
    name: str, badge_code: str, expires_on: date, path: str | None
) -> OwnerMail:
    """`path` is None while the badge does not show: a business that is not
    public, or the olive board's badge beside a valid lab test."""
    label = BADGE_LABELS[badge_code]
    showing = f', והתג "{label}" מופיע עכשיו בחנות שלכם' if path else ""
    return _letter(
        "certificate_approved",
        "התעודה אושרה",
        f'התעודה של "{_one_line(name)}" אושרה{showing}.\n'
        f"התעודה רשומה אצלנו בתוקף עד {expires_on:%d.%m.%Y}. לפני שהיא פגה "
        f"אפשר להעלות תעודה מחודשת מלוח הבקרה.",
        _where_to_look(path),
    )


_UPLOAD_CERTIFICATE = "אפשר להעלות תעודה מעודכנת מלוח הבקרה: {link}"


def certificate_rejected(name: str, badge_code: str, notes: str | None) -> OwnerMail:
    return _letter(
        "certificate_rejected",
        "עדכון לגבי התעודה",
        f'לא יכולנו לאשר את התעודה שהועלתה עבור "{_one_line(name)}" '
        f'לתג "{BADGE_LABELS[badge_code]}".',
        _notes(notes),
        _UPLOAD_CERTIFICATE.format(link=_link(_EDIT + "#certificates")),
    )


def certificate_removed(name: str, badge_code: str, notes: str | None) -> OwnerMail:
    return _letter(
        "certificate_removed",
        "עדכון לגבי התעודה",
        f'התג "{BADGE_LABELS[badge_code]}" של "{_one_line(name)}" '
        f"כבר לא מופיע בחנות שלכם.",
        _notes(notes),
        _UPLOAD_CERTIFICATE.format(link=_link(_EDIT + "#certificates")),
    )


# --- «מי משגיח» (kashrut_supervision.py) ---

_SUPERVISORS = "#supervisors"


def supervisor_approved(
    name: str, body: str, expires_on: date, path: str | None, no_rabbinate: bool
) -> OwnerMail:
    """`path` is None while the page does not show it. `no_rabbinate`: the page
    says beside the name that the business has no rabbinate certificate."""
    showing = ", ובחנות שלכם מופיע עכשיו מי משגיח" if path else ""
    beside = "בחנות כתוב גם שלבית העסק אין תעודת הכשר מהרבנות הראשית."
    return _letter(
        "supervisor_approved",
        "התעודה אושרה",
        f'התעודה של {_one_line(body)} עבור "{_one_line(name)}" אושרה{showing}.',
        f"התעודה רשומה אצלנו בתוקף עד {expires_on:%d.%m.%Y}.",
        beside if path and no_rabbinate else None,
        _where_to_look(path),
    )


def supervisor_rejected(name: str, body: str, notes: str | None) -> OwnerMail:
    return _letter(
        "supervisor_rejected",
        "עדכון לגבי התעודה",
        f'לא יכולנו לאשר את התעודה של {_one_line(body)} עבור "{_one_line(name)}".',
        _notes(notes),
        _UPLOAD_CERTIFICATE.format(link=_link(_EDIT + _SUPERVISORS)),
    )


def supervisor_removed(name: str, body: str, notes: str | None) -> OwnerMail:
    return _letter(
        "supervisor_removed",
        "עדכון לגבי התעודה",
        f'ההשגחה של {_one_line(body)} כבר לא מופיעה בחנות של "{_one_line(name)}".',
        _notes(notes),
        _UPLOAD_CERTIFICATE.format(link=_link(_EDIT + _SUPERVISORS)),
    )


# --- package stamp ---


def stamp_approved(product: str, supervisor: str, path: str | None) -> OwnerMail:
    """`path` is None while customers cannot see the product."""
    line = f"על האריזה: בהשגחת {_one_line(supervisor)}"
    showing = f', והשורה "{line}" מופיעה עכשיו במוצר' if path else ""
    return _letter(
        "stamp_approved",
        "החותמת אושרה",
        f'החותמת על המוצר "{_one_line(product)}" אושרה{showing}.',
        _where_to_look(path),
    )


def stamp_rejected(product: str) -> OwnerMail:
    return _letter(
        "stamp_rejected",
        "עדכון לגבי החותמת",
        f'לא יכולנו לאשר את החותמת על המוצר "{_one_line(product)}".',
        f"אפשר להעלות צילום חד של החותמת ולכתוב את השם בדיוק כמו שמודפס: "
        f"{_link(_EDIT + '#products')}",
    )


def post_removed(body: str, published: datetime) -> OwnerMail:
    return _letter(
        "post_removed",
        "עדכון שפרסמתם הוסר",
        f"הסרנו מהחנות שלכם את העדכון שפרסמתם ב-{israel_date(published):%d.%m.%Y}: "
        f'"{_post_start(body)}".',
        f"אפשר לפרסם עדכון חדש מלוח הבקרה: {_link('/producer/dashboard/offer')}",
        _REPLY,
    )


def verified_given(name: str, path: str | None) -> OwnerMail:
    showing = ", והוא מופיע עכשיו בחנות שלכם" if path else ""
    return _letter(
        "verified_given",
        'קיבלתם את התג "מאומת"',
        f'התג "מאומת" ניתן ל"{_one_line(name)}"{showing}.',
        _where_to_look(path),
    )


def verified_removed(name: str) -> OwnerMail:
    return _letter(
        "verified_removed",
        'עדכון לגבי התג "מאומת"',
        f'התג "מאומת" של "{_one_line(name)}" כבר לא מופיע בחנות שלכם.',
        _REPLY,
    )


# --- order copies (order_destination_outbox.py) ---


def order_copies_stopped(
    destination: ProducerOrderDestination, opted_out: bool
) -> OwnerMail:
    address = str(destination.address)
    if destination.channel == "whatsapp":
        address = local_digits(f"+{address}") or address
    label = _one_line(destination.label)  # type: ignore[arg-type]  # _one_line takes None for an empty label; mypy sees Column[str]
    who = f'"{label or address}"'
    settings_link = _link("/producer/dashboard/orders?tab=settings")
    still = "ההזמנות עצמן ממשיכות להישלח אליכם כרגיל."
    if opted_out:
        origin = f"מהכתובת של {who}" if label else f"מהכתובת {who}"
        lines = (
            f"{origin} ביקשו להפסיק לקבל עותקים של ההזמנות, ולכן הפסקנו "
            f"לשלוח אליה. {still}",
            f"את הכתובת הזאת אי אפשר להוסיף שוב. אפשר להוסיף מישהו אחר "
            f"בהגדרות ההזמנות: {settings_link}",
        )
    else:
        lines = (
            f"הפסקנו לשלוח עותקים של ההזמנות אל {who}, כי כמה הודעות ברצף "
            f"לא נמסרו. {still}",
            f"בדקו שהמספר או המייל נכונים. כדי לחדש, מסירים את {who} בהגדרות "
            f"ההזמנות ומוסיפים שוב, ואז צריך לאשר שם שוב: {settings_link}",
        )
    return _letter("order_copies_stopped", "עותקי ההזמנות הפסיקו להישלח", *lines)
