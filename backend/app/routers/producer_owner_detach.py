"""
Module:   producer_owner_detach
Purpose:  Admin «ניתוק בעלים» — unlink a business from its current owner's
          account so the business can be handed to a new owner (a sale, a
          change of who runs it). v1 keeps one login per business; this is the
          transfer path, together with the ordinary owner invite.
Touches:  users (the owner row: role, producer_id, is_producer,
          token_version), producers (`owner_invite_accepted_at` cleared),
          share_links (every /c/ claim code for the page expired, MEH-4106),
          the staff, order destinations and push browsers of the business,
          catalog_connections and where the money goes
          (services/business_owner.forget_owner_access, MEH-4467).
          Background: services/owner_detach.send_owner_detached_email.
Does NOT: delete the account (she keeps her favourites and reviews), touch the
          business's content or status (it stays live), or invite the new
          owner (routers/producer_owner_invite.py — the row is invitable again
          once this returns).
Related:  routers/producer_owner_invite.py `_load_invitable` (the refusals this
          lifts: `_has_owner`, `owner_invite_accepted_at`) ·
          services/onboarding_followup.py (reads the owner by producer_id, so a
          detached owner gets no more onboarding mail).
History:  MEH-3256 (grill retro D9, creation). MEH-4106: old claim codes die.
"""

from typing import Any
from uuid import UUID

import structlog
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.database import get_db
from app.models import Producer, User
from app.models.events import Experience
from app.rate_limit import limiter
from app.schemas.owner_detach import OwnerDetachIn
from app.services import admin_passkey, billing_track
from app.services.account_guards import is_super_admin
from app.services.date_rules import is_over
from app.services.order_handover import forget_links  # MEH-4232
from app.services.business_owner import forget_owner_access  # MEH-4467
from app.services.owner_detach import send_owner_detached_email
from app.services.product_order_feed import forget_feed  # MEH-3962
from app.services.share_links import revoke_share_codes  # MEH-4106
from app.services.sanitization import first_name_of
from app.services.social_consent import set_consent  # MEH-3326
from app.services.submission_gate import LIVE_EXPERIENCE_STATUSES
from app.utils.clock import israel_today

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/admin/producers", tags=["admin"])

_NOT_FOUND = "בית העסק לא נמצא"
_NO_OWNER = "לבית העסק הזה אין בעלים מחוברים"
_STALE = "הבעלים של בית העסק השתנו מאז שהדף נטען. כדאי לרענן ולנסות שוב."
_NAME_MISMATCH = "השם שהוקלד לא תואם לשם בית העסק"
_ADMIN_TARGET = "אי אפשר לנתק חשבון של מנהלת מערכת"
_TWO_OWNERS = "לבית העסק הזה מחוברים כמה חשבונות. צריך לסדר את זה ידנית לפני הניתוק."
_LIVE_EXPERIENCES = (
    "לבעלים יש חוויות פעילות באתר, והן רשומות על החשבון שלהם. "
    "צריך לבטל אותן או לחכות שיסתיימו, ואז לנתק."
)


def _hosts_live_experiences(db: Session, owner_id: Any) -> bool:
    """MEH-3256 review: an experience belongs to its HOST USER
    (`experiences.host_user_id`), not to the business. Detaching would leave
    the former owner holding the business's upcoming experiences and their
    sign-ups, while the public pages (which join through users.producer_id)
    drop them. So a detach waits until none is live."""
    # MEH-4467: also a visit by arrangement, one sent back for changes, and a
    # course until its last meeting. Its own date is only the first one.
    hosted = db.query(Experience).filter(
        Experience.host_user_id == owner_id,
        Experience.is_active.is_(True),
        Experience.status.in_(LIVE_EXPERIENCE_STATUSES),
    )
    return any(
        ex.is_recurring
        or ex.by_arrangement
        or ex.event_date >= israel_today()
        or not is_over(ex)
        for ex in hosted
    )


@router.post("/{producer_id}/detach-owner", response_model=None)
@limiter.limit("10/hour")
def detach_owner(  # noqa: PLR0913 — six FastAPI-injected parameters, none droppable
    request: Request,
    producer_id: UUID,
    body: OwnerDetachIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    # Lock order users → producers, the claim route's order
    # (producer_claim.claim), so the two cannot deadlock.
    owners = (
        db.query(User)
        .filter(User.producer_id == producer_id)
        .with_for_update()
        .populate_existing()
        .all()
    )
    # users.producer_id is not UNIQUE: legacy rows could link two accounts.
    # Detaching one would answer ok and leave the business owned.
    if len(owners) > 1:
        raise HTTPException(status_code=409, detail=_TWO_OWNERS)
    owner = owners[0] if owners else None
    producer = (
        db.query(Producer).filter(Producer.id == producer_id).with_for_update().first()
    )
    if producer is None:
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    if owner is None:
        raise HTTPException(status_code=404, detail=_NO_OWNER)
    if owner.id != body.expected_owner_user_id:
        raise HTTPException(status_code=409, detail=_STALE)
    if body.confirm_name.strip() != (producer.name or "").strip():
        raise HTTPException(status_code=422, detail=_NAME_MISMATCH)
    # DO NOT detach an admin — demoting her to consumer would lock her out of
    # /admin. An admin linked to a business is fixed by hand, not by this.
    if owner.role == "admin" or is_super_admin(owner):
        raise HTTPException(status_code=403, detail=_ADMIN_TARGET)
    if _hosts_live_experiences(db, owner.id):
        raise HTTPException(status_code=409, detail=_LIVE_EXPERIENCES)

    billing_track.owner_unlinked(producer)  # MEH-3180
    owner.producer_id = None  # type: ignore[assignment]
    # MEH-4476: «בלי תעודת כשרות» was her word; nobody stands behind it now.
    producer.kashrut_none_declared_at = None  # type: ignore[assignment]
    owner.role = "consumer"  # type: ignore[assignment]
    owner.is_producer = False  # type: ignore[assignment]
    # Only a business owner signs in with a passkey alone (owner_passkey), and
    # a consumer has no screen to remove one from.
    admin_passkey.forget_all(db, owner)
    # Retires every access AND refresh token she holds (auth._check_token_version).
    owner.token_version = (owner.token_version or 0) + 1  # type: ignore[assignment]
    # The invite's "already handed over" stamp; cleared so the row is
    # invitable again and the next owner's onboarding clock starts on her day.
    producer.owner_invite_accepted_at = None  # type: ignore[assignment]
    # MEH-3326: the brand-post consent was the old owner's to give; it does
    # not pass to whoever takes the page next, and a queued post is cancelled.
    set_consent(db, producer, on=False, source="whatsapp_admin")
    # MEH-4106: the page is ownerless again. On a draft, `_claimable` does not
    # read `claim_link_sent_at`, so an old /c/ code would hand it to whoever
    # still holds the link. A new owner gets a new link (or an invite). A
    # legacy /claim/<JWT> link cannot be expired here; it lives to its exp.
    revoke_share_codes(db, producer_id=producer.id, scope="producer_claim")  # type: ignore[arg-type]
    # MEH-4370: a /v/ preview code claims an ownerless draft too, so it dies
    # here for the same reason.
    revoke_share_codes(db, producer_id=producer.id, scope="draft_preview")  # type: ignore[arg-type]
    # MEH-3962: her private orders-calendar link would keep showing the next
    # owner's orders (first names, items) in her phone. It dies with her access.
    forget_feed(db, producer.id)
    # MEH-4232: the same for the list links she sent to a host or a driver.
    forget_links(db, producer.id)
    # Her staff, the inboxes and phones that got a copy of every order (both came
    # back to life with the next owner), the sheet or shop her products were read
    # from, and her payment link. Ordering goes off until the next owner switches
    # it on.
    forget_owner_access(db, producer.id)

    email, name, business = owner.email, owner.name, producer.name
    test_cause = bool(producer.is_test or owner.is_test)
    owner_id = owner.id
    db.commit()

    # Ids only — never the address (same rule as owner_invite.created).
    logger.info(
        "owner.detached",
        producer_id=str(producer_id),
        former_owner_id=str(owner_id),
        admin_id=str(user.id),
    )
    if email:
        background_tasks.add_task(
            send_owner_detached_email,
            email,  # type: ignore[arg-type]
            first_name_of(name),  # type: ignore[arg-type]
            business,  # type: ignore[arg-type]
            test_cause=test_cause,
        )
    return {"ok": True}
