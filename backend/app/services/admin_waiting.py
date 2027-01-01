# guard-ok: backend/pyproject.toml is edit-denied for this session; Sapir adds this file to [tool.mypy].files (MEH-4467 PR body).
"""
Module:   admin_waiting
Purpose:  The one list of what people sent to the site's team and is not
          answered yet, with how many of each wait. The admin home counts from
          it, and the morning digest repeats it every day until it is empty:
          a request used to be told once, or not at all, and nothing spoke
          again when the days promised to the sender passed.
Touches:  read-only counts over the moderation queues.
Does NOT: count businesses waiting for approval (admin_pending_reminder.py).
          tests/request_register.py says where every request stands.
Related:  services/admin_dashboard.py `_stats` · services/admin_digest.py ·
          frontend/app/[locale]/admin/queues.js (the screens).
History:  refs MEH-4467 (creation, 29/12/2026: Sapir asked that every request
          sent to us be checked, not only orders).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from sqlalchemy import and_, exists, func
from sqlalchemy.orm import Session, aliased

from app.models import (
    ContactMessage,
    Experience,
    InboundMessage,
    OutreachLead,
    Producer,
    ProducerReview,
    Product,
    Report,
    User,
)
from app.models.models import (
    CategoryRequest,
    KashrutBadgeRequest,
    ProducerNameChangeRequest,
    ProducerRecipe,
)
from app.services import request_inbox
from app.services.owner_products import not_owner_removed


@dataclass(frozen=True)
class Queue:
    """`stat`: its key in GET /admin/dashboard. `label`: the word the admin
    menu uses for the screen. `waits`: true while the answer is ours to give.
    `real`: not a test business's, so its rows stay out of the mail."""

    stat: str
    label: str
    row_id: Any
    waits: Any
    real: Any = None


# Aliases: two queues count producers, and a plain Producer inside `exists`
# would be read as the outer row.
_business = aliased(Producer)
_owner = aliased(User)


def _real_business(producer_id: Any) -> Any:
    return and_(
        ~exists().where(_business.id == producer_id, _business.is_test.is_(True)),
        ~exists().where(_owner.producer_id == producer_id, _owner.is_test.is_(True)),
    )


def _real_host(user_id: Any) -> Any:
    """A workshop hangs on its host, who may have no business."""
    return and_(
        ~exists().where(_owner.id == user_id, _owner.is_test.is_(True)),
        ~exists().where(
            _owner.id == user_id,
            _business.id == _owner.producer_id,
            _business.is_test.is_(True),
        ),
    )


QUEUES: tuple[Queue, ...] = (
    Queue(
        "open_reports",
        "דיווחים",
        Report.id,
        Report.status == "open",
        _real_business(Report.producer_id),
    ),
    # What a person answers by hand, on the screen «פניות».
    Queue(
        "requests_awaiting_answer",
        "פניות",
        ContactMessage.id,
        request_inbox.form_waits,
        _real_business(ContactMessage.producer_id),
    ),
    # People, not messages: the screen has one row per phone.
    Queue(
        "whatsapp_awaiting_answer",
        "הודעות בוואטסאפ",
        InboundMessage.from_phone.distinct(),
        request_inbox.whatsapp_waits,
    ),
    Queue(
        "pending_kashrut_requests",
        "תעודות",
        KashrutBadgeRequest.id,
        KashrutBadgeRequest.status == "pending",
        _real_business(KashrutBadgeRequest.producer_id),
    ),
    # Same predicate as GET /admin/product-stamps: a draft product waits for
    # its owner, not for us.
    Queue(
        "pending_packaging_stamps",
        "חותמות כשרות על אריזה",
        Product.id,
        and_(Product.packaging_stamp_status == "pending", Product.is_draft.is_(False)),
        _real_business(Product.producer_id),
    ),
    Queue(
        "pending_category_requests",
        "בקשות קטגוריה",
        CategoryRequest.id,
        CategoryRequest.status == "pending",
        _real_business(CategoryRequest.producer_id),
    ),
    Queue(
        "pending_name_change_requests",
        "בקשות שינוי שם",
        ProducerNameChangeRequest.id,
        ProducerNameChangeRequest.status == "pending",
        _real_business(ProducerNameChangeRequest.producer_id),
    ),
    # Businesses, not screenshots: the page has one row per business.
    Queue(
        "pending_testimonials",
        "צילומי המלצות",
        Producer.id,
        Producer.testimonial_images.contains([{"status": "pending"}]),
        _real_business(Producer.id),
    ),
    Queue(
        "pending_videos",
        "סרטונים",
        Producer.id,
        Producer.video_pending_id.isnot(None),
        _real_business(Producer.id),
    ),
    # «pending» only: changes_requested / needs_revision wait for the owner. A
    # workshop its host cancelled waits for nobody.
    Queue(
        "experiences_awaiting_review",
        "חוויות",
        Experience.id,
        and_(Experience.status == "pending", Experience.is_active.is_(True)),
        _real_host(Experience.host_user_id),
    ),
    Queue(
        "recipes_awaiting_review",
        "מתכונים",
        ProducerRecipe.id,
        ProducerRecipe.moderation_status == "pending",
        _real_business(ProducerRecipe.producer_id),
    ),
    # Products a connected store or sheet sent; the owner is told they wait for
    # us. Drafts of a page we are still building ourselves are not a request.
    Queue(
        "synced_products_awaiting",
        "מוצרים מחנות מחוברת",
        Product.id,
        and_(
            Product.is_draft.is_(True),
            Product.connection_id.isnot(None),
            not_owner_removed(),
            exists().where(
                _business.id == Product.producer_id, _business.status == "approved"
            ),
        ),
        _real_business(Product.producer_id),
    ),
    # The author rewrote a review we hid (MEH-2381).
    Queue(
        "hidden_reviews_edited",
        "ביקורות מוסתרות שנערכו",
        ProducerReview.id,
        and_(
            ProducerReview.is_hidden.is_(True),
            ProducerReview.edited_after_hidden_at.isnot(None),
        ),
        _real_business(ProducerReview.producer_id),
    ),
    # A business that asked us to build its page, promised within a business
    # day. A visitor's recommendation is not here: nobody is promised a date.
    Queue(
        "own_page_requests",
        "בקשות לבניית עמוד",
        OutreachLead.id,
        and_(OutreachLead.source == "self_request", OutreachLead.status == "new"),
    ),
    # She asked to hear when the business she recommended joins; the thank-you
    # is a button on /admin/outreach and nothing said that it is due.
    Queue(
        "suggesters_to_thank",
        "עדכון לממליצים",
        OutreachLead.id,
        and_(
            OutreachLead.status == "registered",
            OutreachLead.suggester_wants_update.is_(True),
            OutreachLead.suggester_thanked_at.is_(None),
            # The button refuses an address with no verified account.
            exists().where(
                func.lower(User.email) == func.lower(OutreachLead.suggested_by_email),
                User.email_verified.is_(True),
            ),
        ),
    ),
)


def queue_counts(db: Session, *, tests: bool = True) -> dict[str, int]:
    """How many wait in each queue, by its `stat`. `tests=False` leaves out
    what belongs to a test business, as every admin email does."""
    counts = {}
    for queue in QUEUES:
        rows = db.query(func.count(queue.row_id)).filter(queue.waits)
        if not tests and queue.real is not None:
            rows = rows.filter(queue.real)
        counts[queue.stat] = int(rows.scalar() or 0)
    return counts


def waiting_lines(db: Session) -> list[str]:
    """The digest's line: every queue with something in it, or no line."""
    counts = queue_counts(db, tests=False)
    parts = [f"{q.label} ({counts[q.stat]})" for q in QUEUES if counts[q.stat]]
    return [f"עוד מחכים לתשובה: {', '.join(parts)}"] if parts else []
