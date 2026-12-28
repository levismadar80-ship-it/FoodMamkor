"""Rows that wait for the team, so that every admin form has something to open.

Purpose:  The example data has no request that is still waiting: no kashrut
          certificate, new name, video, packaging stamp or planned post; no
          page the team may publish, and no business it may detach or delete.
          This adds them and prints «<route>\t<path>» lines, in the shape of
          scripts/example_links.py, for the pages that have an id.
Used by:  the nightly check of every form (frontend/e2e/flows/97-every-form).
Does NOT: run anywhere but on this computer's database (_refuse_remote), send
          an email, or upload a picture.
Related:  scripts/example_links.py (the pages behind a personal link) ·
          frontend/e2e/form-list.ts (the names and addresses used here) ·
          tests/test_example_admin_queue.py.
History:  MEH-4467 (creation).
"""

from __future__ import annotations

import os
import sys
from datetime import timedelta
from typing import Any

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.database import SessionLocal  # noqa: E402
from app.models import KashrutBadgeRequest, Producer, Product, User  # noqa: E402
from app.models.admin_ops import ProducerNameChangeRequest  # noqa: E402
from app.models.social_posts import SocialPost  # noqa: E402
from app.utils.clock import utc_now  # noqa: E402
from scripts.example_links import _biz, _draft, _refuse_remote  # noqa: E402

PHOTO = "https://res.cloudinary.com/demo/image/upload/sample.jpg"
VIDEO = "dQw4w9WgXcQ"
# Two of each: a form that is tried a second time takes the second one.
WAITING = ("golan-cheese", "galil-farm")
PUBLISH = "publish"
DETACH, INVITE, DELETE = "to-detach", "to-invite", "to-delete"
# Waits for approval with a Hebrew name and no Instagram, so the team is asked
# for its address in English before it goes live.
APPROVE = "מאפייה לאישור (דמו)"
DRAFT_PAGE = "/admin/producers/[id]/edit (draft)"
DETACH_PAGE = "/admin/producers/[id]/edit (to detach)"
INVITE_PAGE = "/admin/producers/[id]/edit (to invite)"
NAMES = {DETACH: "מאפייה לניתוק (דמו)", DELETE: "מאפייה למחיקה (דמו)"}


def _named(db: Any, use: str) -> Any:
    """A business of its own, hidden from the site: a draft gets a claim link
    in place of an invitation, and the list of businesses leaves drafts out."""
    biz = _draft(db, use)
    biz.status = "inactive"
    biz.name = NAMES.get(use, biz.name)
    biz.images = [PHOTO]
    return biz


def _requests(db: Any) -> None:
    now = utc_now()
    for days, slug in enumerate(WAITING):
        biz = _biz(db, slug)
        db.add(
            KashrutBadgeRequest(
                producer_id=biz.id, badge_code="organic", cert_url=PHOTO
            )
        )
        db.add(
            ProducerNameChangeRequest(
                producer_id=biz.id,
                current_name=biz.name,
                requested_name=f"{biz.name} והבנות",
            )
        )
        biz.video_pending_provider = "youtube"
        biz.video_pending_id = VIDEO
        biz.video_pending_at = now
        db.add(
            SocialPost(
                producer_id=biz.id,
                scheduled_for=now + timedelta(days=60 + days),
                image_url=PHOTO,
                caption=biz.name,
                consent_at=now,
            )
        )
        product = db.query(Product).filter(Product.producer_id == biz.id).first()
        product.packaging_stamp_url = PHOTO
        product.packaging_stamp_status = "pending"


def make_queue(db: Any) -> dict[str, str]:
    """Add the rows; the pages of the businesses made here, by route."""
    _requests(db)
    draft = _draft(db, PUBLISH)
    draft.images = [PHOTO]
    draft.has_physical_location = True
    draft.by_arrangement = True  # MEH-4467: a page goes live only with this answer
    db.add(Product(producer_id=draft.id, name="לחם כפרי"))
    detach = _named(db, DETACH)
    invite = _named(db, INVITE)
    _named(db, DELETE)
    owner = User(
        email="example-detach-owner@example.com",
        name=NAMES[DETACH],
        role="producer",
        producer_id=detach.id,
    )
    db.add(owner)
    db.add(
        Producer(
            name=APPROVE,
            status="pending",
            kind="producer",
            city="תל אביב",
            images=[PHOTO],
            phone_verified=True,
            has_physical_location=True,
            by_arrangement=True,
            offers_delivery=False,
        )
    )
    db.flush()
    page = "/admin/producers/{}/edit"
    return {
        DRAFT_PAGE: page.format(draft.id),
        DETACH_PAGE: page.format(detach.id),
        INVITE_PAGE: page.format(invite.id),
    }


def main() -> None:
    _refuse_remote()
    db = SessionLocal()
    try:
        if db.query(Producer).filter_by(name=NAMES[DELETE]).first():
            sys.exit("already there: the rows are added once to a fresh database")
        made = make_queue(db)
        db.commit()
    finally:
        db.close()
    for route, path in made.items():
        print(f"{route}\t{path}")


if __name__ == "__main__":
    main()
