# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   change_notices
Purpose:  One short email to the person a decision or a change is about, for
          the changes that used to happen in silence: her page is back on the
          site, her praise screenshot or category request was answered, someone
          joined or left her order staff, a staff member's orders or access
          changed, a customer's review was hidden, shown again or deleted by
          the admin, her reply to a review was removed.
Touches:  a row of email_outbox, in the caller's transaction: the change and
          its email are saved together, so a restart cannot leave one without
          the other. The queue sends it, with retries.
Does NOT: commit, or decide anything. A route calls it BEFORE its commit, with
          a lock on what it changes, and only when something really changed:
          that lock is what makes two presses one email. A notice that fails is
          undone alone and reported; the change is still saved. The invite that
          nobody answered is a daily job: services/staff_invite_expiry.py.
Related:  services/content_notifications.py (recipes, kashrut, video, name, a
          new review), services/staff_emails.py (the invite itself),
          services/booking_cancellations.py `send_owner_delisted` (the page is
          hidden; `page_back` is its other half).
History:  MEH-4467 (creation, 30/12/2026).

The owner is `verified_owner`: these are mailed unasked. No reason is given for
a decision, as in every delisting email; the contact page is where one asks.
"""

from collections.abc import Callable
from functools import wraps
from typing import Any

from sqlalchemy.orm import Session

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer, ProducerReview, User
from app.sentry import one_row
from app.services.booking_still_true import cause_ref
from app.services.business_owner import verified_owner
from app.services.content_notifications import _one_line
from app.services.email_outbox import enqueue_email
from app.services.review_conflicts import conflict_free
from app.services.submission_gate import is_host_page
from app.utils.clock import ISRAEL_TZ

PAGE_BACK = "page_back"
TESTIMONIAL_DECIDED = "testimonial_decided"
CATEGORY_ANSWERED = "category_request_answered"
STAFF_NEWS = "staff_news"
STAFF_ACCESS = "staff_access"
REVIEW_VISIBILITY = "review_visibility"
REPLY_REMOVED = "reply_removed"
KINDS = (
    PAGE_BACK,
    TESTIMONIAL_DECIDED,
    CATEGORY_ANSWERED,
    STAFF_NEWS,
    STAFF_ACCESS,
    REVIEW_VISIBILITY,
    REPLY_REMOVED,
)


def site_link(path: str) -> str:
    return f"{settings.frontend_url}{path}"


def ltr(address: str) -> str:
    """An email address keeps its order inside a Hebrew sentence."""
    return f"\u2066{_one_line(address)}\u2069"


def letter(text: str) -> str:
    return f"שלום,\n\n{text}\n\nבברכה,\nצוות מהמקור"


def _on_site(producer: Any) -> bool:
    """A hidden or paused page answers 404: no email sends anyone there."""
    return str(producer.status) == "approved"


def _business_page(producer: Any) -> str:
    return f"/p/{producer.slug}" if producer.slug else f"/producer/{producer.id}"


def _queue_notice(  # noqa: PLR0913 — one email, field by field
    db: Session,
    to: str,
    subject: str,
    text: str,
    *,
    test_cause: bool,
    kind: str,
    about: str | None = None,
) -> None:
    enqueue_email(
        db, kind, to, subject, letter(text), test_cause=test_cause, about=about
    )


def _quiet(notice: Callable[..., None]) -> Callable[..., None]:
    """A notice that fails must not undo the change: it has a savepoint of its
    own. The change is flushed first, so its own error still reaches the route."""

    @wraps(notice)
    def run(db: Session, *args: Any, **kwargs: Any) -> None:
        db.flush()
        with one_row(db, "change_notices", notice.__name__):
            notice(db, *args, **kwargs)

    return run


def _mail_owner(  # noqa: PLR0913 — one email, field by field
    db: Session,
    producer: Any,
    subject: str,
    text: str,
    kind: str,
    about: str | None = None,
) -> None:
    owner = verified_owner(db, producer.id)
    if owner is None:
        return
    _queue_notice(
        db,
        str(owner.email),
        subject,
        text,
        test_cause=bool(producer.is_test or owner.is_test),
        kind=kind,
        about=about,
    )


def _hidden_still_waits(db: Session, about: str) -> bool:
    """«Hidden» did not leave yet, and will be dropped (joining_still_true.py):
    «back» alone, about a pause she never heard of, only worries. The lock waits
    for one that is leaving right now, which then is no longer pending."""
    waiting = db.query(EmailOutbox).filter(
        EmailOutbox.kind == "page_hidden",
        EmailOutbox.outcome == "pending",
        EmailOutbox.about == about,
    )
    return waiting.with_for_update().first() is not None


@_quiet
def page_back(db: Session, producer: Any) -> None:
    about = cause_ref("producer", producer.id)
    if _hidden_still_waits(db, about):
        return
    page = "העמוד" if is_host_page(producer) else "החנות"
    name = _one_line(producer.name)
    _mail_owner(
        db,
        producer,
        f"{page} של {name} שוב באתר מהמקור",
        f"{page} של {name} שוב באתר, ולקוחות יכולים להיכנס.\n\n"
        f"לצפייה: {site_link(_business_page(producer))}",
        PAGE_BACK,
        about=about,  # asked again before it leaves: joining_still_true.py
    )


@_quiet
def testimonial_decided(db: Session, producer: Any, before: str, after: str) -> None:
    if before == after:
        return
    where = site_link("/producer/dashboard/reviews")
    if after == "approved":
        subject = "צילום ההמלצה שהעליתם אושר"
        text = (
            f"צילום ההמלצה שהעליתם אושר, ולקוחות רואים אותו באתר.\n\n"
            f"לצפייה: {site_link(_business_page(producer))}"
            if _on_site(producer)
            else f"צילום ההמלצה שהעליתם אושר.\n\nכל צילומי ההמלצות שלכם: {where}"
        )
    elif before == "approved":
        subject = "צילום המלצה ירד מהאתר"
        text = (
            f"הורדנו מהאתר צילום המלצה שהעליתם.\n\nכל צילומי ההמלצות שלכם: {where}\n"
            f"לשאלות אפשר לכתוב לנו: {site_link('/contact')}"
        )
    else:
        subject = "צילום ההמלצה שהעליתם לא אושר"
        text = (
            f"לא אישרנו את צילום ההמלצה שהעליתם, והוא לא יופיע באתר.\n\n"
            f"אפשר להעלות צילום אחר: {where}\n"
            f"לשאלות אפשר לכתוב לנו: {site_link('/contact')}"
        )
    _mail_owner(db, producer, subject, text, TESTIMONIAL_DECIDED)


_CATEGORY_TEXT = {
    "approved": (
        # The category itself is created on another admin screen, maybe later.
        "הבקשה שלכם לקטגוריה חדשה אושרה",
        'אישרנו את הבקשה שלכם לקטגוריה "{name}". אפשר יהיה לבחור אותה אחרי שנוסיף אותה לרשימה.',
    ),
    "merged": (
        "כבר יש קטגוריה שמתאימה לבקשה שלכם",
        'ביקשתם להוסיף את הקטגוריה "{name}". כבר יש במהמקור קטגוריה דומה, ולכן לא הוספנו עוד אחת.',
    ),
    "rejected": (
        "הקטגוריה שביקשתם לא נוספה",
        'ביקשתם להוסיף את הקטגוריה "{name}", והחלטנו לא להוסיף אותה.',
    ),
}


@_quiet
def category_answered(db: Session, request: Any, before: str) -> None:
    """`request` is the CategoryRequest row. One sent by a visitor who has no
    business names nobody to tell. The admin's notes are internal."""
    words = _CATEGORY_TEXT.get(str(request.status))
    if words is None or before == request.status or request.producer_id is None:
        return
    producer = db.get(Producer, request.producer_id)
    if producer is None:
        return
    edit = site_link("/producer/dashboard/edit#categories")
    text = words[1].format(name=_one_line(request.requested_name))
    _mail_owner(
        db,
        producer,
        words[0],
        f"{text}\n\nלבחירת הקטגוריות שלכם: {edit}",
        CATEGORY_ANSWERED,
    )


@_quiet
def staff_changed(db: Session, producer_id: Any, email: str, *, joined: bool) -> None:
    """To the owner: the invited person accepted, or a member left."""
    producer = db.get(Producer, producer_id)
    if producer is None:
        return
    who, team = ltr(email), site_link("/producer/dashboard/tools#staff")
    if joined:
        subject = "הצטרפות חדשה לצוות שלכם"
        text = f"מעכשיו {who} בצוות שלכם, עם גישה להזמנות לפי מה שבחרתם."
    else:
        subject = "שינוי בצוות שלכם"
        text = f"{who} כבר לא בצוות שלכם, ואין יותר לחשבון הזה גישה להזמנות."
    _mail_owner(db, producer, subject, f"{text}\n\nלצוות שלכם: {team}", STAFF_NEWS)


@_quiet
def staff_access_changed(
    db: Session,
    producer_id: Any,
    user_id: Any,
    *,
    removed: bool,
) -> None:
    """To the staff member: the owner changed which orders they handle, or
    took them off the team."""
    producer, person = db.get(Producer, producer_id), db.get(User, user_id)
    if producer is None or person is None or not person.email or person.is_blocked:
        return
    name = _one_line(str(producer.name))
    if removed:
        subject = f"אין לכם יותר גישה להזמנות של {name}"
        text = (
            f"בית העסק {name} הסיר אתכם מהצוות שמטפל בהזמנות.\n"
            "החשבון שלכם במהמקור נשאר פעיל."
        )
    else:
        subject = f"{name}: השתנו ההזמנות שאתם רואים"
        text = (
            f"בית העסק {name} שינה באילו הזמנות אתם מטפלים.\n\n"
            f"להזמנות: {site_link('/producer/dashboard/orders')}"
        )
    _queue_notice(
        db,
        str(person.email),
        subject,
        text,
        test_cause=bool(producer.is_test or person.is_test),
        kind=STAFF_ACCESS,
    )


@_quiet
def review_visibility(db: Session, review: Any, was_hidden: bool, edited: bool) -> None:
    """To the author. `edited`: a hidden review was edited and waited for an
    answer, so keeping it hidden is news too."""
    hidden = bool(review.is_hidden)
    if hidden == was_hidden and not (hidden and edited):
        return
    author, producer = (
        db.get(User, review.user_id),
        db.get(Producer, review.producer_id),
    )
    if author is None or producer is None or not author.email or author.is_blocked:
        return
    name = _one_line(str(producer.name))
    if not hidden:
        shown = db.query(ProducerReview.id).filter(
            ProducerReview.id == review.id, conflict_free()
        )
        if not _on_site(producer) or shown.first() is None:
            return  # not hidden any more, and still not on the page
        subject = f"הביקורת שלכם על {name} שוב באתר"
        text = f"הביקורת שכתבתם על {name} שוב באתר.\n\nלצפייה: {site_link(_business_page(producer))}#reviews"
    else:
        subject = f"הביקורת שלכם על {name} לא מוצגת באתר"
        first = (
            f"קראנו את הביקורת על {name} אחרי העריכה שלכם, והיא עדיין לא מוצגת באתר."
            if was_hidden
            else f"הביקורת שכתבתם על {name} לא מוצגת באתר."
        )
        text = f"{first}\n\nלשאלות אפשר לכתוב לנו: {site_link('/contact')}"
    _queue_notice(
        db,
        str(author.email),
        subject,
        text,
        test_cause=bool(producer.is_test or author.is_test),
        kind=REVIEW_VISIBILITY,
    )


@_quiet
def review_deleted(db: Session, author_id: Any, producer_id: Any) -> None:
    """To the author: the admin deleted a review that was on the page."""
    author, producer = db.get(User, author_id), db.get(Producer, producer_id)
    if author is None or producer is None or not author.email or author.is_blocked:
        return
    name = _one_line(str(producer.name))
    _queue_notice(
        db,
        str(author.email),
        f"הביקורת שלכם על {name} הוסרה מהאתר",
        f"הסרנו מהאתר את הביקורת שכתבתם על {name}.\n\n"
        f"לשאלות אפשר לכתוב לנו: {site_link('/contact')}",
        test_cause=bool(producer.is_test or author.is_test),
        kind=REVIEW_VISIBILITY,
    )


@_quiet
def reply_removed(db: Session, review: Any) -> None:
    producer = db.get(Producer, review.producer_id)
    if producer is None:
        return
    day = f"{review.created_at.astimezone(ISRAEL_TZ):%d.%m.%Y}"
    _mail_owner(
        db,
        producer,
        "התשובה שלכם לביקורת הוסרה",
        f"הסרנו מהאתר את התשובה שכתבתם לביקורת מ-{day}. הביקורת עצמה נשארה.\n\n"
        f"אפשר לכתוב תשובה חדשה: {site_link('/producer/dashboard/reviews')}\n"
        f"לשאלות אפשר לכתוב לנו: {site_link('/contact')}",
        REPLY_REMOVED,
    )
