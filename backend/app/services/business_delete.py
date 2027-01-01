# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   business_delete
Purpose:  Deletes a business for good: tells whoever still waits on it, closes its account, lets its owner go, then removes the row.
Does NOT: hold a route; routers/admin.py does.
Related:  backend/app/routers/admin.py.
History:  Moved out of routers/admin.py, unchanged, because other files use it too (MEH-4467).
"""

from typing import Any, cast
from uuid import UUID

from app.models import User
from app.services import (
    admin_passkey,
    billing_closing,
    billing_receipt_details,
    billing_report,
    indexnow,
    retired_slugs,
)
from app.services.admin_digest import forget_shop_answers
from app.services.booking_cancellations import delist_business
from app.services.producer_queries import get_producer_or_404
from app.services.product_order_guards import refuse_delete_with_open_orders
from app.services.review_conflicts import (
    recompute_after_owner_unlinked,
    reviewed_by_owners_of,
)
from fastapi import BackgroundTasks
from sqlalchemy.orm import Session


def delete_business(
    producer_id: UUID, background_tasks: BackgroundTasks, db: Session
) -> dict[str, Any]:
    producer = get_producer_or_404(db, producer_id)
    refuse_delete_with_open_orders(db, producer.id)  # MEH-3262

    # MEH-1335: the owner photo is read before the delete and destroyed after
    # the commit (personal data). Every other image stays — MEH-4224 below.
    old_owner_photo_url = producer.owner_photo_url
    # MEH-3034: customers' review photos are their personal data, not the
    # business's content (MEH-4224 keeps only the latter): freed below.
    from app.models import ProducerReview, ReviewPhoto

    review_photo_urls = [
        str(url)
        for (url,) in db.query(ReviewPhoto.url)
        .join(ProducerReview, ReviewPhoto.review_id == ProducerReview.id)
        .filter(ProducerReview.producer_id == producer.id)
        .all()
    ]
    # MEH-2852: the page goes with the row — its URL is read before the delete.
    removed_urls = (
        indexnow.producer_urls(producer) if indexnow.is_public_owner(producer) else []
    )

    billing_closing.hold_for_delete(db, producer.id)  # MEH-3180
    # MEH-2503: a live group buy's participants are told before the cascade
    # removes it — same delisted email as a suspension (MEH-2498). Runs before
    # the unlink below: it reads User.producer_id to skip the owner herself.
    delist_business(db, producer, background_tasks, "deleted")  # MEH-3227
    # MEH-3180: while an owner is linked.
    billing_closing.close_account(db, producer)

    # MEH-747: unlink any user pointing at this producer BEFORE db.delete.
    # User.producer_id has no ondelete (models.py), so deleting the producer
    # while a self-registered owner still references it violates
    # fk_users_producer_id_producers → 500. Mirrors the auth.py::delete_account fix.
    # is_producer is also cleared: the producer is permanently gone, so the
    # "durable flag" no longer reflects reality, and leaving it True would
    # lock the owner out of re-registering (409 at auth.py — MEH-669 family).
    # role is reset to "consumer" for the same consistency reason:
    # require_producer (auth.py:268-273) gates on role ALONE, so a leftover
    # role="producer" with producer_id=NULL is an orphan that passes the dep
    # then 404s on every /producers/me* handler (producer_me.py:75-76).
    # Resetting role keeps the (role, producer_id) pair consistent — mirrors
    # the atomic set in the register flow (auth.py:511-514).
    # Admin-created producers have no linked user → update is a no-op.
    # MEH-3258: her reviews on other businesses stop being in conflict once
    # she is unlinked — read which ones now, recompute them after the commit.
    owner_reviewed = reviewed_by_owners_of(db, producer.id)
    linked = db.query(User).filter(User.producer_id == producer.id)
    demoted = linked.filter(User.role != "admin").all()
    # Refs MEH-4467: an admin linked to the page (a legacy row) stays an admin.
    # Deleting a business is not a way to take admin rights from someone.
    linked.filter(User.role != "admin").update(
        {"role": "consumer"}, synchronize_session=False
    )
    linked.update(
        {"producer_id": None, "is_producer": False}, synchronize_session=False
    )
    # After the users rows, the order every other writer locks them in.
    for owner in demoted:
        admin_passkey.forget_all(db, owner)
    db.flush()

    # MEH-2528: the deleted business's URL stays reserved — hard delete frees
    # the UNIQUE slot, and without the tombstone the next business with this
    # name would inherit every link to this one.
    retired_slugs.retire_slug(db, producer, "deleted")
    billing_report.forget_words(db, cast(UUID, producer.id))
    forget_shop_answers(db, str(producer.name))  # MEH-4467
    billing_receipt_details.forget_unused(db, cast(UUID, producer.id))

    # MEH-816: phone_otp_tokens cascade via the DB FK (ondelete=CASCADE) plus
    # passive_deletes=True on the Producer.otp_tokens backref (MEH-773 Chunk B),
    # so no explicit pre-delete is needed. DO NOT re-add one — passive_deletes
    # already pre-empts the NotNullViolation the old MEH-755 bulk-delete guarded.
    db.delete(producer)
    db.commit()
    recompute_after_owner_unlinked(db, owner_reviewed)  # MEH-3258
    indexnow.schedule(background_tasks, removed_urls)  # MEH-2852

    # MEH-4224: the business's own images (gallery, products, story card,
    # logo) are KEPT here: at Cloudinary for good, new ones in our own bucket
    # until the nightly clean-up (30 unused days, then 30 more under deleted/,
    # MEH-4225), longer than the backups live. The rows come back from the daily R2
    # backup; the images have no backup, so destroying them made a mistaken
    # delete unrecoverable. The cost is a few orphans per (rare) delete.
    # The owner photo is personal data, not business content, and still goes.
    from app.cloudinary_utils import destroy_image

    destroy_image(
        old_owner_photo_url,  # type: ignore[arg-type]
        context="admin.admin_delete_producer owner_photo",
        db=db,  # MEH-3247
    )
    for url in review_photo_urls:
        destroy_image(url, context="admin.admin_delete_producer review_photo", db=db)

    return {"detail": "Producer deleted"}
