# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   owner_link
Purpose:  The rules of the one link that hands a page to its owner (Sapir
          01/01/2027: one link, one page, the same steps). The admin still
          mints two kinds, by the page's status: /c/<code> for a draft
          (share_links) and /owner-invite/<token> for a page that was already
          approved. Both are accepted by the same routes, with a code sent to
          the owner's email. This module answers for the /c/ kind: which page
          it may hand over, and the writes that hand it over.
Touches:  producers (row lock; the declaration stamps and the hand-over
          columns). Never commits: the routers do, with their own writes.
Does NOT: accept a /v/ preview code. That one is passed around freely, so it
          claims only through /producer-claim with a WhatsApp code to the
          phone on the draft (MEH-4370). Does not mint or expire a link
          (share_links.py), and sends nothing.
Related:  routers/producer_owner_invite.py and producer_owner_invite_existing.py
          (the accept routes) · routers/producer_claim.py (the mint, and the
          signed-in claim older tabs and /v/ links still use).
History:  MEH-4821 (creation; `claimable`, `claim_link_usable` and
          `spend_hand_over_links` moved here from routers/producer_claim.py).
"""

from datetime import datetime
from typing import Any, Literal

from sqlalchemy.orm import Session

from app.auth import decode_producer_claim_token
from app.constants import DECLARATION_VERSION, FARMER_DECLARATION_CATEGORIES
from app.models import Producer
from app.schemas.schemas import ProducerClaimPreviewOut
from app.services import one_time_secret
from app.services.business_owner import has_owner
from app.services.producer_images import first_image  # MEH-3894
from app.services.share_links import link_producer_id, revoke_share_codes

_CLAIM_SCOPE = "producer_claim"
_INVITE_TOKEN_MIN = 16

PageState = Literal["draft", "hidden", "live"]


def page_state(producer: Producer) -> PageState:
    """What accepting means for this page: a draft still goes to the admin's
    approval, a hidden one goes live, a live one only changes hands."""
    if producer.status == "draft":
        return "draft"
    return "hidden" if producer.status == "inactive" else "live"


def page_preview(producer: Producer) -> ProducerClaimPreviewOut:
    """What the page will look like, so she approves something she has seen.

    The same public fields `ProducerClaimPreviewOut` carries for the claim
    page, and every one of them is already on the business's own page — so a
    holder of the link learns nothing they could not read there, once the page
    is live.

    Deliberately built HERE rather than by pointing the page at `/producers/*`:
    a HIDDEN business must not become reachable through a public endpoint
    before its owner accepts, and holding the invite link is the only way to
    see it. `producer_listing` filters on `status == "approved"`, so the public
    route would answer 404 for exactly the case v3 is about.
    """
    return ProducerClaimPreviewOut(
        name=producer.name,
        city=producer.city,
        short_description=producer.short_description,
        image=first_image(producer.images),  # MEH-3894
        category_names=[c.name for c in producer.categories],
        is_live=producer.status == "approved",  # MEH-3947
    )


def farmer_line_needed(producer: Producer) -> bool:
    """Reads the categories already loaded on the row — no extra query, the
    same membership-by-name test `license_pending` makes over
    LICENSE_REQUIRED_CATEGORIES. MEH-3137: a business whose grower line is
    already recorded is not asked again (the accept route ignores it then)."""
    if producer.farmer_declared_at is not None:
        return False
    return any(
        c.name in FARMER_DECLARATION_CATEGORIES for c in (producer.categories or [])
    )


def claimable(db: Session, producer: Producer) -> bool:
    # DO NOT widen to approved / imported listings without a decision — a
    # claim there would hand a stranger holding a leaked link control of a
    # page that is already live (MEH-2321 D2). The one decided exception, a
    # page published with the owner's consent, is `claim_link_usable`
    # (MEH-3945). The admin's product editing has its own, wider rule:
    # producer_claim._admin_products_editable (MEH-4286).
    return producer.status == "draft" and not has_owner(db, producer.id)  # type: ignore[return-value]  # Column typed, a plain value at run time


def claim_link_usable(db: Session, producer: Producer) -> bool:
    """Whether a /c/ link may still hand this page over.

    MEH-3945: an ownerless draft, as before, OR the same page after the admin
    published it with the owner's recorded consent («פרסום בהסכמה»). Every
    claim token was minted while the page was a draft (create_claim_link
    refuses anything else). `owner_invite_consent_note` is also written by
    create_owner_invite, which records the same kind of consent; what keeps
    the link from coming back on a page that went live and changed hands is
    `claim_link_sent_at`, cleared at the claim (spend_hand_over_links), at
    hide (hide_business) and at reject. Everything else keeps the 409 of
    MEH-2321 D2. Before this, the
    consented publish killed the link the business had just been sent, and
    she saw «כבר שויך» on a page nobody owned (27/11/2026, three businesses).
    """
    if claimable(db, producer):
        return True
    return bool(
        producer.status == "approved"
        and producer.owner_invite_consent_note
        and producer.claim_link_sent_at is not None
        and not has_owner(db, producer.id)
    )


def hand_over_open(db: Session, producer_id: Any) -> bool:
    """Whether the page still waits for its owner, through either link."""
    page = db.query(Producer).filter(Producer.id == producer_id).first()
    if page is None:
        return False
    open_invite = (
        page.owner_invite_token_hash is not None
        and page.owner_invite_accepted_at is None
    )
    return open_invite or claim_link_usable(db, page)


def clear_email_code(producer: Producer) -> None:
    """Drop the email code and its counter. Always all three together.

    Called on every event that ends the current verification round: a new
    code, a resend, a cancel, an acceptance. Clearing the hash alone would
    leave `owner_invite_code_attempts` to carry into the next code and expire
    it early.
    """
    producer.owner_invite_code_hash = None  # type: ignore[assignment]  # Column typed, a plain value at run time
    producer.owner_invite_code_expires_at = None  # type: ignore[assignment]  # Column typed, a plain value at run time
    producer.owner_invite_code_attempts = None  # type: ignore[assignment]  # Column typed, a plain value at run time


def spend_hand_over_links(producer: Producer, now: datetime, *, live: bool) -> None:
    """MEH-3945: the page has its owner now, so every hand-over link for it
    dies in the claim's commit.

    - `claim_link_sent_at` is cleared: `claim_link_usable` requires it on a
      live page, so a later detach-owner (or anything else that makes the page
      ownerless again) cannot bring this /c/ link back. Share codes are not
      single-use; this is what makes them so on a live page.
    - The owner invite: same columns as producer_owner_invite.cancel_owner_invite.
    - On a live page, `owner_invite_accepted_at` is stamped as an accepted
      invite stamps it: it starts the onboarding clock (onboarding_followup)
      and makes the row read «already handed over». detach_owner clears it.
    """
    # REUSES: backend/app/routers/producer_owner_invite.py cancel_owner_invite
    producer.claim_link_sent_at = None  # type: ignore[assignment]  # Column typed, a plain value at run time
    for col in (
        "owner_invite_token_hash",
        "owner_invite_expires_at",
        "owner_invite_sent_at",
        "owner_invite_email",
        "owner_invite_name",
    ):
        setattr(producer, col, None)
    clear_email_code(producer)
    if live:
        producer.owner_invite_accepted_at = now  # type: ignore[assignment]  # Column typed, a plain value at run time


def end_claim_link(db: Session, producer: Producer) -> int:
    """One link at a time: an invite the admin sends ends the /c/ link sent
    before, which could still take a page published meanwhile, whoever holds
    it. Returns how many were alive: an invite the site sent by itself
    (access_request) leaves one, and a resend meets it. Expired, not forgotten:
    its page still offers «שלחו לי קישור חדש»."""
    return revoke_share_codes(db, producer_id=producer.id, scope=_CLAIM_SCOPE)  # type: ignore[arg-type]  # Column typed, a plain value at run time


def lapsed_invite_page(db: Session, token: str) -> Producer | None:
    """The ownerless page behind an owner invite that ran out, for «שלחו לי
    קישור חדש» (MEH-4821: one dead-link page, one button for both kinds). A
    cancelled or used invite leaves no hash, so it finds nothing."""
    if not token or len(token) < _INVITE_TOKEN_MIN:
        return None
    producer = (
        db.query(Producer)
        .filter(
            Producer.owner_invite_token_hash == one_time_secret.token_hash(token),
            Producer.owner_invite_accepted_at.is_(None),
        )
        .first()
    )
    return producer if producer and not has_owner(db, producer.id) else None


def claim_link_page(db: Session, token: str) -> Producer | None:
    """The page a /c/ link (or a /claim/<JWT> sent before MEH-3896) may hand
    over now, or None for every reason it may not. One None, so the caller
    has one 404 and a link's holder learns nothing about why."""
    producer_id = link_producer_id(db, token, _CLAIM_SCOPE, decode_producer_claim_token)
    if producer_id is None:
        return None
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    if producer is None or not claim_link_usable(db, producer):
        return None
    return producer


def claim_by_link(
    db: Session, producer_id: Any, token: str, now: datetime, stamp: dict[str, Any]
) -> bool:
    """Spend a /c/ link for the caller, who links the account and commits.
    False when the link died since it was read.

    The row is locked and read again FIRST, and the link only after it: a
    re-mint, a hide, a publish and a claim all write this row, so whatever they
    committed while we waited is what the checks below see.
    DO NOT fold the owner check into one conditional UPDATE: after a lock wait
    Postgres re-reads the updated row but not a subquery on `users`."""
    producer = (
        db.query(Producer)
        .filter(Producer.id == producer_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    page = claim_link_page(db, token) if producer is not None else None
    if producer is None or page is None or page.id != producer.id:
        return False
    for column, value in stamp.items():
        setattr(producer, column, value)
    producer.declared_at = now  # type: ignore[assignment]  # Column typed, a plain value at run time
    producer.declaration_version = DECLARATION_VERSION  # type: ignore[assignment]  # Column typed, a plain value at run time
    spend_hand_over_links(producer, now, live=page_state(producer) == "live")
    return True
