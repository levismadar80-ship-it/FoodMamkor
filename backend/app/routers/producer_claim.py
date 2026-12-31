"""
Module:   producer_claim
Purpose:  Owner-claim link — an admin prepares a DRAFT business with no owner,
          sends its owner a signed link, and she takes it over with her OWN
          account and her own declaration. Nobody at Mehamakor creates or
          transmits a password.
Touches:  producers (declared_at, declaration_version — read status, locked
          FOR UPDATE on claim; claim_link_sent_at — stamped, FOR UPDATE, on
          mint; name, city — read for the new-link request), users (producer_id, role, is_producer, terms_accepted_at,
          terms_version — the claimant's row locked FOR UPDATE first). Background: WhatsApp welcome to the business phone,
          producer welcome email, risk score. products (admin create / rename /
          delete on an ownerless draft, live or hidden page, MEH-4286)
          and the deleted product's Cloudinary image.
Does NOT: create accounts (the owner signs up via /auth/* first), publish
          anything (the draft stays "draft" until she presses «שליחה לבדיקה»
          — producer_me.submit_for_review — and the admin approves it), or
          claim a live / imported listing — the one exception is a page the
          admin published with the owner's consent while its /c/ link was out
          (MEH-3945, `_claim_link_usable`; it stays live) — or let the admin
          set a draft product's diet flags (those are the owner's to declare).
Related:  backend/app/auth.py create/decode_producer_claim_token ·
          backend/app/routers/auth.py register_producer upgrade_path (the same
          stamps, for a business the owner creates herself) ·
          backend/app/routers/admin.py admin_create_producer (`as_draft`).
History:  MEH-2322 (MEH-2321 chunk A, creation). MEH-2326 (chunk D): admin
          adds / deletes products on an ownerless draft. MEH-2496: the mint
          stamps producers.claim_link_sent_at (its only DB write). MEH-3122:
          POST /producer-claim/new-link-request — the owner of a lapsed link
          asks; the admin is told; nothing is minted or sent to the owner.
          MEH-3945: the link survives publish-with-consent and dies at the
          claim, at hide and at reject (`claim_link_sent_at` cleared).
          MEH-4106: claiming needs a verified email; a new mint expires every
          earlier /c/ code (share_links.revoke_share_codes), and so does a
          detach (producer_owner_detach).
          MEH-4370: a live short /v/ preview code claims an ownerless draft
          too (`_claim_target`), so outreach sends one link, not two, but
          only with a WhatsApp code sent to the draft's phone
          (/producer-claim/phone-code, services/claim_phone_code.py).
          MEH-4286: the admin's product create / delete (and a new rename)
          also work on an APPROVED or INACTIVE page with no owner yet (e.g. published with
          consent, «פרסום בהסכמה»); a page with an owner stays locked.
"""

import threading
from datetime import datetime, timedelta, timezone
from uuid import UUID

import structlog
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import (
    PRODUCER_CLAIM_RENEW_GRACE_DAYS,
    PRODUCER_CLAIM_TTL_DAYS,
    decode_lapsed_producer_claim_token,
    decode_producer_claim_token,
    get_current_user_optional,
    require_admin,
    require_verified_email,
)
from app.config import settings
from app.constants import DECLARATION_VERSION, TERMS_VERSION
from app.database import get_db
from app.limits import enforce_cap
from app.models import Producer, Product, User
from app.rate_limit import limiter

# REUSES: the admin's product lookup scoped to the business in the path (IDOR:
# another business's product is a 404). MEH-4286.
from app.routers.admin_product_organize import _scoped_product
from app.schemas.schemas import (
    AdminProductRenameIn,
    ProducerClaimLinkOut,
    ProducerClaimNewLinkOut,
    ProducerClaimOut,
    ProducerClaimPreviewOut,
    ProducerClaimPreviewRequest,
    ProducerClaimRequest,
    ProductCreate,
    ProductOut,
)
from app.services.admin_producer_emails import (
    _producer_approved_body,
    _producer_approved_html,
)
from app.services.auth_emails import send_welcome_email
from app.services.auth_notifications import (
    notify_admin_claim_link_requested,
    notify_admin_draft_claimed,  # MEH-3410
    notify_producer_registered,
)
from app.services.claim_phone_code import (  # MEH-4370
    CODES_PER_DAY,
    PHONE_CODE_DAILY_CAP,
    codes_sent_today,
    issue_claim_code,
    phone_hint,
    spend_claim_code,
)
from app.services.booking_still_true import cause_ref
from app.services.email import send_email
from app.services import billing_track  # MEH-3180
from app.services.farmer_declaration import farmer_declaration_stamp_for_existing
from app.services.owner_products import clear_featured, product_count
from app.services import request_inbox
from app.services.producer_images import first_image  # MEH-3894
from app.services.producer_risk import score_producer
from app.services.review_conflicts import recompute_after_owner_linked  # MEH-3258
from app.services.share_links import (
    link_producer_id,
    mint_share_code,
    resolve_share_code,  # MEH-4370
    revoke_share_codes,  # MEH-4106
)
from app.services.social_consent import consent_if_ticked
from app.services.staff_membership import end_staff_membership
from app.services.user_phone_verify import (
    account_phone_verified,
    keep_proved_phone,
)
from app.utils.phone import canonical_il_msisdn

logger = structlog.get_logger(__name__)

router = APIRouter(tags=["producer-claim"])

# One message for every way a link can be unusable (bad signature, expired,
# wrong scope, deleted draft). Telling them apart would let anyone probe which
# producer ids exist.
_LINK_INVALID = "הקישור לא תקין או שפג תוקפו. אפשר לבקש מאיתנו קישור חדש."
_ALREADY_CLAIMED = "החנות הזאת כבר שויכה לחשבון."

# MEH-2322 residual risks, accepted and written down rather than discovered:
# - The link is a bearer credential: ANY signed-in account with a verified
#   email (MEH-4106) that holds it and ticks the two boxes claims the draft,
#   first one wins. A new link and a detach expire every earlier /c/ code
#   (MEH-4106); a legacy /claim/<JWT> cannot be expired and lives to its exp.
#   What bounds that is draft-only claiming (or, MEH-3945, a page the admin
#   published after the owner's recorded consent; the link dies at the claim, hide and reject),
#   publication needing the owner's own submit AND a manual admin approval
#   (or that consent), the real owner seeing a 409 (so a hijack is loud),
#   the 14-day expiry, and the link dying once the draft has an owner.
#   MEH-4370: the /v/ preview code claims too (ownerless drafts only), but
#   it is NOT a bearer link for claiming: the claim also needs the WhatsApp
#   code sent to the phone on the draft (Sapir 06/12/2026, second card), so a
#   forwarded /v/ link alone takes nothing. Sends are capped per IP (route
#   limiter) and per draft (CODES_PER_DAY); each code has 5 tries. A detach
#   expires it with the /c/ codes. Accepted residual risk (Sapir 06/12/2026,
#   «Keep as is» on the MEH-4370 decision card): a new preview link does not expire the earlier
#   ones (producer_draft_preview), so unlike a /c/ code a /v/ code sent to the
#   wrong person cannot be taken back by sending another. It dies at the claim,
#   publish, delete or its 14 days, and the admin hears of every claim.
# - The link travels in one URL: the frontend /claim/<token> path. The page
#   must keep that path out of analytics (MEH-2324). The API never takes it in
#   a URL: the preview is a POST with the token in the body, so it stays out
#   of Railway access logs and the Sentry request context (middleware.py
#   request_info "url", a third-party processor). DO NOT turn the preview back
#   into a GET ?token= — that was the first version, and the review of record
#   on PR #3579 is why it changed.
# - users.producer_id has no unique index. The claim and register_producer's
#   upgrade path both lock the users row first, so those two are serialised.
#   delete_account does not lock: an account deleted in the same instant it
#   claims can leave the draft stamped and ownerless — inert (an ownerless
#   draft cannot be submitted) and only reachable by the account racing itself.
# - A live listing cannot be made claimable again: the only route that could
#   set an existing listing back to "draft", the admin PUT, refuses any
#   `status` in its payload since MEH-2502 (admin_update_producer). MEH-2870:
#   this line used to describe that as an open, accepted residual risk.


def _has_owner(db: Session, producer_id: UUID) -> bool:
    return db.query(User.id).filter(User.producer_id == producer_id).first() is not None


def _claimable(db: Session, producer: Producer) -> bool:
    # DO NOT widen to approved / imported listings without a decision — a
    # claim there would hand a stranger holding a leaked link control of a
    # page that is already live (MEH-2321 D2). The one decided exception, a
    # page published with the owner's consent, is `_claim_link_usable`
    # (MEH-3945). The admin's product editing has its own, wider rule:
    # `_admin_products_editable` (MEH-4286).
    return producer.status == "draft" and not _has_owner(db, producer.id)  # type: ignore[arg-type,return-value]


def _claim_link_usable(db: Session, producer: Producer) -> bool:
    """Whether a /c/ link (preview + claim) may still hand this page over.

    MEH-3945: an ownerless draft, as before, OR the same page after the admin
    published it with the owner's recorded consent («פרסום בהסכמה»). Every
    claim token was minted while the page was a draft (create_claim_link
    refuses anything else). `owner_invite_consent_note` is also written by
    create_owner_invite, which records the same kind of consent; what keeps
    the link from coming back on a page that went live and changed hands is
    `claim_link_sent_at`, cleared at the claim (_spend_hand_over_links), at
    hide (hide_business) and at reject. Everything else keeps the 409 of
    MEH-2321 D2. Before this, the
    consented publish killed the link the business had just been sent, and
    she saw «כבר שויך» on a page nobody owned (27/11/2026, three businesses).
    The admin's product editing does not depend on the link:
    `_admin_products_editable` (MEH-4286).
    """
    if _claimable(db, producer):
        return True
    return bool(
        producer.status == "approved"
        and producer.owner_invite_consent_note
        and producer.claim_link_sent_at is not None
        and not _has_owner(db, producer.id)  # type: ignore[arg-type]
    )


def _spend_hand_over_links(producer: Producer, now: datetime, *, live: bool) -> None:
    """MEH-3945: the page has its owner now, so every hand-over link for it
    dies in the claim's commit.

    - `claim_link_sent_at` is cleared: `_claim_link_usable` requires it on a
      live page, so a later detach-owner (or anything else that makes the page
      ownerless again) cannot bring this /c/ link back. Share codes are not
      single-use; this is what makes them so on a live page.
    - The owner invite: same columns as producer_owner_invite.cancel_owner_invite.
    - On a live page, `owner_invite_accepted_at` is stamped as an accepted
      invite stamps it: it starts the onboarding clock (onboarding_followup)
      and makes the row read «already handed over». detach_owner clears it.
    """
    # REUSES: backend/app/routers/producer_owner_invite.py cancel_owner_invite
    producer.claim_link_sent_at = None  # type: ignore[assignment]
    for col in (
        "owner_invite_token_hash",
        "owner_invite_expires_at",
        "owner_invite_sent_at",
        "owner_invite_email",
        "owner_invite_name",
        "owner_invite_code_hash",
        "owner_invite_code_expires_at",
        "owner_invite_code_attempts",
    ):
        setattr(producer, col, None)
    if live:
        producer.owner_invite_accepted_at = now  # type: ignore[assignment]


@router.post(
    "/admin/producers/{producer_id}/claim-link",
    response_model=ProducerClaimLinkOut,
)
@limiter.limit("30/hour")
def create_claim_link(
    request: Request,
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProducerClaimLinkOut:
    # MEH-2496: FOR UPDATE because this route now writes. It serialises the
    # stamp with a concurrent claim (claim_producer locks this row too), so a
    # mint cannot stamp a draft whose claim committed between our owner check
    # and our commit. Only this one row is locked — no lock-order cycle with
    # the claim, which takes the users row first and then this one.
    producer = (
        db.query(Producer).filter(Producer.id == producer_id).with_for_update().first()
    )
    if not producer:
        raise HTTPException(status_code=404, detail="בית העסק לא נמצא")
    if producer.status != "draft":
        raise HTTPException(
            status_code=409,
            detail="אפשר ליצור קישור הזמנה רק לטיוטה שעוד לא נשלחה לבדיקה",
        )
    if _has_owner(db, producer.id):  # type: ignore[arg-type]
        raise HTTPException(status_code=409, detail=_ALREADY_CLAIMED)
    # MEH-4106: the new link replaces every earlier one. Before, an earlier
    # link stayed valid until its own expiry, so a link sent to the wrong
    # number could not be taken back by sending the right one.
    revoke_share_codes(db, producer_id=producer.id, scope="producer_claim")  # type: ignore[arg-type]
    # MEH-3896: a short /c/<code> link backed by a share_links row, added in
    # the same commit as the stamp below.
    code, expires_at = mint_share_code(
        db,
        producer_id=producer.id,  # type: ignore[arg-type]
        scope="producer_claim",
        ttl_days=PRODUCER_CLAIM_TTL_DAYS,
        created_by=user.id,  # type: ignore[arg-type]
    )
    # MEH-2496: the stamp the drafts list reads («קישור נשלח ב-…»). Every 409
    # above raises before this line, so a refused mint stamps nothing. It
    # records the LATEST link, which since MEH-4106 is the only live /c/ code,
    # so «בתוקף עד» derived from it is the true horizon. A legacy /claim/<JWT>
    # (minted before MEH-3896, 14-day exp) cannot be revoked; the last one
    # dies at its own exp, 14 days after the release that shipped MEH-3896.
    # Read before the commit: it expires every instance in the session (the
    # admin `user` included), and an attribute read after it re-SELECTs.
    admin_id = str(user.id)
    producer.claim_link_sent_at = datetime.now(timezone.utc)  # type: ignore[assignment]
    db.commit()
    logger.info(
        "producer_claim.link_created",
        producer_id=str(producer_id),
        admin_id=admin_id,
        expires_at=expires_at.isoformat(),
    )
    return ProducerClaimLinkOut(
        url=f"{settings.frontend_url}/c/{code}", expires_at=expires_at
    )


def _readable_target(
    db: Session, token: str, *, preview_only: bool = False
) -> tuple[Producer, bool]:
    """The page a link may still hand over, and whether the link is a /v/
    preview code (MEH-4370). Unknown or dead → 404; claimed, not claimable,
    or (with `preview_only`) a /c/ link → 409. One wording for /preview and
    /phone-code."""
    producer_id, via_preview = _claim_target(db, token)
    producer = (
        db.query(Producer).filter(Producer.id == producer_id).first()
        if producer_id
        else None
    )
    if not producer:
        raise HTTPException(status_code=404, detail=_LINK_INVALID)
    usable = _link_can_claim(db, producer, via_preview=via_preview)
    if not usable or (preview_only and not via_preview):
        raise HTTPException(status_code=409, detail=_ALREADY_CLAIMED)
    return producer, via_preview


@router.post("/producer-claim/preview", response_model=ProducerClaimPreviewOut)
@limiter.limit("30/minute")
def preview_claim(
    request: Request,
    body: ProducerClaimPreviewRequest,
    viewer: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> ProducerClaimPreviewOut:
    producer, via_preview = _readable_target(db, body.token)
    asks_code = via_preview and not _holds_business_phone(viewer, producer)
    return ProducerClaimPreviewOut(
        name=producer.name,
        city=producer.city,
        short_description=producer.short_description,
        image=first_image(producer.images),  # MEH-3894
        # Public on the business page anyway. The claim page needs them for
        # the SAME rule registration applies: an agricultural category adds
        # the grower declaration (RegisterProducerClient FARMER_DECLARATION_*).
        category_names=[c.name for c in producer.categories],
        # MEH-3947: `_claim_link_usable` lets an approved page through only
        # after publish-with-consent; it stays live after the claim.
        is_live=producer.status == "approved",
        # MEH-4370: a preview code claims only with the WhatsApp code, or by
        # an account that already proved this number.
        phone_code_required=asks_code,
        phone_hint=phone_hint(str(producer.phone or "")) if asks_code else None,
    )


# MEH-4370: codes + the he.json words (error.api.<code>, MEH-1943).
_PHONE_CODE_WRONG = api_error_detail(
    "claim_phone_code_wrong", "קוד שגוי או שפג תוקפו. נסו שוב."
)
_PHONE_CODE_NEEDED = api_error_detail(
    "claim_phone_code_needed", "הזינו את הקוד שקיבלתם בוואטסאפ."
)
_NO_PHONE = api_error_detail(
    "claim_no_phone",
    "לעסק הזה עוד אין מספר טלפון, אז אי אפשר לשלוח קוד. כתבו לנו ונחבר אתכם.",
)


def _holds_business_phone(user: User | None, producer: Producer) -> bool:
    """The account's own verified phone is the draft's phone (MEH-4467, Sapir
    30/12/2026): the same proof the code gives, so no second code."""
    return account_phone_verified(user, canonical_il_msisdn(str(producer.phone)))


def _require_phone_code(
    db: Session, producer: Producer, user: User, code: str | None, *, via_preview: bool
) -> None:
    """MEH-4370: a /v/ preview code claims only with the WhatsApp code sent to
    the draft's phone, or by an account that already proved that number; a
    /c/ link needs none. On success the phone is marked
    verified, since the code proved it, on the business and on the account
    of the person who typed it (MEH-4467)."""
    if not via_preview:
        return
    if _holds_business_phone(user, producer):
        producer.phone_verified = True  # type: ignore[assignment]  # phone_verified is a Column() bool on producers; True is its value
        return
    if not code:
        raise HTTPException(status_code=422, detail=_PHONE_CODE_NEEDED)
    if not spend_claim_code(db, producer, code):
        raise HTTPException(status_code=422, detail=_PHONE_CODE_WRONG)
    producer.phone_verified = True  # type: ignore[assignment]
    keep_proved_phone(db, user, canonical_il_msisdn(str(producer.phone)))


@router.post("/producer-claim/phone-code", status_code=200, response_model=None)
@limiter.limit("3/10minute")
def send_claim_phone_code(
    request: Request,
    body: ProducerClaimPreviewRequest,
    # A signed-in, verified account only: nobody can make WhatsApp ring the
    # business from a bare link, and every send has an account behind it.
    user: User = Depends(require_verified_email),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """MEH-4370: send the WhatsApp code that a /v/ preview code needs before
    it claims (Sapir 06/12/2026). Only for a preview code on an ownerless
    draft; a /c/ link claims as before and gets 409 here."""
    producer, _ = _readable_target(db, body.token, preview_only=True)
    if not producer.phone:
        raise HTTPException(status_code=422, detail=_NO_PHONE)
    # Locked, so requests that land together are counted one after the other.
    # issue_claim_code commits, which frees the row, before it sends.
    db.query(Producer.id).filter(Producer.id == producer.id).with_for_update().one()
    if codes_sent_today(db, producer) >= CODES_PER_DAY:
        raise HTTPException(status_code=409, detail=PHONE_CODE_DAILY_CAP)
    if issue_claim_code(
        db, producer, test_cause=bool(producer.is_test or user.is_test)
    ):
        # Same bypass event the dashboard logs (producer_me_review, MEH-2231).
        logger.warning(
            "producer_claim.phone_code_test_mode", producer_id=str(producer.id)
        )
    logger.info("producer_claim.phone_code_sent", producer_id=str(producer.id))
    return {"sent": "true"}


# MEH-3122: one admin notice per page per day (a draft, or since MEH-3947 a
# consent-published page whose link was out), however many times the button
# is pressed or from how many addresses. Process-local on purpose (no table,
# no Alembic): a restart or a second replica can let one extra notice through,
# which costs one email. Bounded by the number of drafts.
_NEW_LINK_COOLDOWN_SECONDS = 24 * 60 * 60
_new_link_last_notice: dict[UUID, float] = {}
# Sync routes run on a thread pool: the check and the stamp are one step, so
# two presses that land together cannot both pass.
_new_link_lock = threading.Lock()


def _new_link_notice_due(producer_id: UUID) -> bool:
    now = datetime.now(timezone.utc).timestamp()
    with _new_link_lock:
        last = _new_link_last_notice.get(producer_id)
        if last is not None and now - last < _NEW_LINK_COOLDOWN_SECONDS:
            return False
        _new_link_last_notice[producer_id] = now
        return True


@router.post("/producer-claim/new-link-request", response_model=ProducerClaimNewLinkOut)
@limiter.limit("5/hour")
def request_new_claim_link(
    request: Request,
    body: ProducerClaimPreviewRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> ProducerClaimNewLinkOut:
    """The owner opened a claim link that no longer works and asks for a new
    one. Sapir's decision (14/11): the admin is told and sends the link
    herself — this route never mints a link and never returns one.

    DO NOT branch the response on the token. The answer is the same for a
    forged token, an unknown draft, a claimed draft and a real request, so it
    cannot be used to probe which producer ids exist (same reason as
    _LINK_INVALID above).
    """
    producer_id = link_producer_id(
        db,
        body.token,
        "producer_claim",
        decode_lapsed_producer_claim_token,
        grace=timedelta(days=PRODUCER_CLAIM_RENEW_GRACE_DAYS),
    )
    # MEH-4467: the preview link claims too (MEH-4370), so its owner gets here
    # once it lapses; before, she read «בדרך למייל» and nobody was told. Only
    # once it lapsed: a preview link that still works is passed around freely.
    via_preview = False
    if producer_id is None and not resolve_share_code(db, body.token, "draft_preview"):
        producer_id = resolve_share_code(
            db,
            body.token,
            "draft_preview",
            grace=timedelta(days=PRODUCER_CLAIM_RENEW_GRACE_DAYS),
        )
        via_preview = producer_id is not None
    producer = (
        db.query(Producer).filter(Producer.id == producer_id).first()
        if producer_id
        else None
    )
    # Only a page the link could still hand over: for a page that already has
    # an owner there is no link to send. MEH-3947: that includes a page the
    # admin published with consent while its link was out (`_claim_link_usable`,
    # MEH-3945) — before, a lapsed link there told nobody. The admin cannot
    # mint a /c/ link for a live page, so the notice points her at the owner
    # invite instead.
    # A link that has not expired yet is accepted too: the page only offers the
    # button after the server refused the link, and a notice for a live link
    # costs the admin one message.
    if (
        producer
        and _link_can_claim(db, producer, via_preview=via_preview)
        and _new_link_notice_due(producer.id)  # type: ignore[arg-type]
    ):
        # The cooldown is stamped when the notice is queued, not when it is
        # delivered; this line is the record if the delivery fails.
        logger.info("producer_claim.new_link_requested", producer_id=str(producer.id))
        background_tasks.add_task(
            notify_admin_claim_link_requested,
            producer.name,  # type: ignore[arg-type]
            producer.city,  # type: ignore[arg-type]
            test_cause=bool(producer.is_test),
            live=bool(producer.status == "approved"),
        )
        request_inbox.keep_request(db, "new_link", producer_id=producer.id)
    return ProducerClaimNewLinkOut(ok=True)


def _claim_target(db: Session, token: str) -> tuple[UUID | None, bool]:
    """The producer id behind a link that may claim, and whether it is a
    PREVIEW code. MEH-4370: the /v/ preview code claims too, so an outreach
    message no longer needs a second /c/ link (Sapir 06/12/2026). A /c/ code
    (or legacy JWT) is tried first; then a live short `draft_preview` code. A
    legacy preview JWT does not claim (resolve_share_code checks the shape)."""
    producer_id = link_producer_id(
        db, token, "producer_claim", decode_producer_claim_token
    )
    if producer_id:
        return producer_id, False
    producer_id = resolve_share_code(db, token, "draft_preview")
    return producer_id, producer_id is not None


def _link_can_claim(db: Session, producer: Producer, *, via_preview: bool) -> bool:
    """A preview code hands over an ownerless DRAFT only: never the
    consent-published exception of `_claim_link_usable`, which is bound to
    the /c/ link the admin sent (`claim_link_sent_at`). MEH-4370."""
    if via_preview:
        return _claimable(db, producer)
    return _claim_link_usable(db, producer)


def _lock_linked_producer(db: Session, token: str) -> tuple[Producer | None, bool]:
    """The producer behind a claim link, locked FOR UPDATE, or None; and
    whether the link is a preview code (MEH-4370).

    FOR UPDATE serialises two claims racing on one link: the second waits,
    then sees the owner the first one set and gets the 409 (MEH-2321 D3).
    test_two_accounts_one_link_in_flight_second_is_409 covers it.
    MEH-4106: the code is read again under the lock. A re-mint or a detach
    that held this row may have expired it while we waited, and the first
    read saw it live."""
    producer_id, via_preview = _claim_target(db, token)
    if not producer_id:
        return None, False
    producer = (
        db.query(Producer).filter(Producer.id == producer_id).with_for_update().first()
    )
    if producer is None:
        return None, False
    again_id, again_preview = _claim_target(db, token)
    if again_id != producer.id or again_preview != via_preview:
        return None, False
    return producer, via_preview


@router.post("/producer-claim", response_model=ProducerClaimOut)
@limiter.limit("10/hour")
def claim_producer(
    request: Request,
    body: ProducerClaimRequest,
    background_tasks: BackgroundTasks,
    # MEH-4106: a verified address only. The claim notices and the welcome
    # email go to this address, and the owner-invite path (accept-existing)
    # already required it. An email sign-up from the claim page is verified
    # before she is signed in (MEH-3087), and comes back here (MEH-3975).
    user: User = Depends(require_verified_email),
    db: Session = Depends(get_db),
) -> ProducerClaimOut:
    # MEH-2322: lock the claimant's row FIRST, and re-read it under the lock.
    # `user` was loaded by get_current_user before any lock, so a second claim
    # by the same account, started before the first one committed, would check
    # a stale producer_id, pass, and overwrite it — leaving the first page
    # stamped with her declaration and owned by nobody. Lock order is always
    # user → producer, so two claims cannot deadlock.
    # DO NOT drop populate_existing() — without it SQLAlchemy hands back the
    # identity-mapped `user` with its stale attributes, and the lock fixes
    # nothing. test_same_account_two_links_in_flight_second_is_409 covers it.
    user = (
        db.query(User)  # type: ignore[assignment]
        .filter(User.id == user.id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if user is None:  # deleted between authentication and the lock
        raise HTTPException(status_code=401, detail="משתמש לא נמצא")

    # Who may claim. Same two refusals, same wording family, as the register
    # upgrade path (routers/auth.py register_producer).
    if user.role == "admin":
        raise HTTPException(
            status_code=403,
            detail="חשבון ניהול לא יכול לקבל חנות של בית עסק. נכנסים עם חשבון אחר.",
        )
    if user.producer_id or user.is_producer:
        raise HTTPException(status_code=409, detail="לחשבון הזה כבר יש בית עסק רשום")

    # The declaration and the terms are HERS — stamped from her own clicks,
    # never prepared on her behalf (MEH-2321 D5, ADR-022 gate 2).
    if not body.declaration_accepted:
        raise HTTPException(
            status_code=422, detail="יש לאשר את הצהרת הרישוי כדי להמשיך"
        )
    if not body.terms_accepted:
        raise HTTPException(
            status_code=422, detail="יש לאשר את תנאי השימוש ומדיניות הפרטיות כדי להמשיך"
        )

    producer, via_preview = _lock_linked_producer(db, body.token)
    if not producer:
        raise HTTPException(status_code=404, detail=_LINK_INVALID)
    if not _link_can_claim(db, producer, via_preview=via_preview):
        raise HTTPException(status_code=409, detail=_ALREADY_CLAIMED)
    # MEH-4370: a preview code proves the business's phone first. Checked
    # before any write: a wrong code commits only its attempt count.
    # DO NOT write to the session above this call — spend_claim_code commits
    # on a wrong code, which would commit that write and release the locks.
    _require_phone_code(db, producer, user, body.phone_code, via_preview=via_preview)
    # MEH-3137: the grower line is recorded apart, like registration (MEH-2923).
    # Raised before any write, so a 422 leaves the link claimable.
    farmer_stamp = farmer_declaration_stamp_for_existing(
        db,
        producer,
        [c.id for c in producer.categories],
        body.farmer_declaration_accepted,
    )

    now = datetime.now(timezone.utc)
    producer.declared_at = now  # type: ignore[assignment]
    producer.declaration_version = DECLARATION_VERSION  # type: ignore[assignment]
    for field, value in farmer_stamp.items():
        setattr(producer, field, value)
    billing_track.owner_linked(producer)  # MEH-3180
    user.producer_id = producer.id
    user.role = "producer"  # type: ignore[assignment]
    user.is_producer = True  # type: ignore[assignment]
    # MEH-3526: an owner is no longer someone else's order staff.
    end_staff_membership(db, user.id, str(user.email))
    user.terms_accepted_at = now  # type: ignore[assignment]
    user.terms_version = TERMS_VERSION  # type: ignore[assignment]
    # MEH-3326: a ticked «אפשר לפרסם…» box turns consent on; an unticked one
    # leaves a consent the admin already recorded from WhatsApp as it is.
    consent_if_ticked(db, producer, ticked=body.social_consent, source="claim")
    live = bool(producer.status == "approved")
    _spend_hand_over_links(producer, now, live=live)
    db.commit()
    # MEH-3258: reviews she wrote (on this business, or on a competitor) leave
    # the rating now that she owns one.
    recompute_after_owner_linked(db, user.id)

    # Capture before the session closes — background tasks run after it.
    p_id, p_name, p_phone = producer.id, producer.name, producer.phone
    # MEH-2952: a test business or a test account claiming it → no sends.
    p_test = bool(producer.is_test or user.is_test)
    logger.info("producer_claim.claimed", producer_id=str(p_id), user_id=str(user.id))
    # A draft: same three side effects as a self-registered draft
    # (register_producer upgrade_path), plus MEH-3410: the admin hears about the claim now, not
    # only at submit — this is a draft SHE prepared and is waiting on.
    background_tasks.add_task(
        notify_admin_draft_claimed,
        p_name,  # type: ignore[arg-type]
        user.name,  # type: ignore[arg-type]
        user.email,  # type: ignore[arg-type]
        producer.city,  # type: ignore[arg-type]
        test_cause=p_test,
    )
    background_tasks.add_task(score_producer, p_id)  # type: ignore[arg-type]
    if live:
        # MEH-3945: the page is already on the site, so the welcome mail and
        # WhatsApp («ממתין לאישור», «שליחה לבדיקה») would be false. She gets
        # the approved email instead, as an accepted owner invite does
        # (producer_owner_invite.accept_owner_invite).
        background_tasks.add_task(
            send_email,
            user.email,  # type: ignore[arg-type]
            "ברוכים הבאים למהמקור",
            _producer_approved_body(p_name, producer.slug),  # type: ignore[arg-type]
            html=_producer_approved_html(p_name, producer.slug),  # type: ignore[arg-type]
            test_cause=p_test,
            kind="producer_approved",
            about=cause_ref("producer", p_id),
        )
        return ProducerClaimOut(producer_id=p_id, status=producer.status)
    background_tasks.add_task(
        notify_producer_registered,
        p_name,  # type: ignore[arg-type]
        p_phone,  # type: ignore[arg-type]
        test_cause=p_test,
    )
    background_tasks.add_task(
        send_welcome_email,
        user.email,  # type: ignore[arg-type]
        user.name,  # type: ignore[arg-type]
        "producer",
        test_cause=p_test,
    )
    return ProducerClaimOut(producer_id=p_id, status=producer.status)


# ---------------------------------------------------------------------------
# MEH-2326 (MEH-2321 chunk D): products on an ownerless draft
# MEH-4286: and on an ownerless live page; plus a rename
# ---------------------------------------------------------------------------
# «We build your page» includes the catalogue, and submit-for-review needs at
# least one product (MEH-2100). Until the page is claimed it has no owner, so
# producer_me's /products routes (keyed on user.producer_id) cannot reach it.
# These three can (create, rename, delete), and ONLY while no account owns the
# page and it is a draft, approved or inactive (`_admin_products_editable`): once she
# owns the page the products are hers, edited from her dashboard, never from
# the admin.

_OWNER_DECLARED_FLAGS = {
    "is_gluten_free",
    "is_vegan",
    "is_vegetarian",
    "is_lactose_free",
    "is_no_added_sugar",
    "is_low_carb",
    # MEH-2662: ingredients + allergens are the owner's declaration about her
    # food — same rule as the diet flags.
    "ingredients",
    "allergens",
    "may_contain",  # MEH-3439
    "storage_info",  # MEH-3444
    # MEH-3962: what a unit costs her is hers alone; an admin draft never sets it.
    "cost_materials_agorot",
    "cost_labour_agorot",
    "gluten_detail",  # MEH-3442
    "nuts_detail",  # MEH-3442
    # MEH-4254: the package stamp is the business's own submission, reviewed later.
    "packaging_supervisor",
    "packaging_stamp_url",
    "no_allergens",  # MEH-3445
}

_NOT_EDITABLE = "אפשר לערוך מוצרים מהאדמין רק בעמוד שעוד לא שויך לבעלת העסק"

# MEH-4286: where the admin may add, rename and delete products. A draft (the
# catalogue she receives with the claim link, MEH-2326), a live page
# (approved) and a hidden one (inactive: where the owner invite starts,
# OWNER_INVITABLE_STATUSES) — all only while NO account owns the page. Once a
# page has an owner, its products are hers (her dashboard). Not pending (she
# submitted it; the admin reviews, does not rewrite), not rejected.
_ADMIN_PRODUCT_STATUSES = frozenset({"draft", "approved", "inactive"})


def _admin_products_editable(db: Session, producer_id: UUID) -> Producer:
    # FOR UPDATE: a claim committing between the check and the write would
    # otherwise let the admin add a product to a page that is already hers.
    # claim_producer and the owner-invite accept (its conditional UPDATE on
    # this row) both wait on the same row lock, so they serialise with this.
    producer = (
        db.query(Producer).filter(Producer.id == producer_id).with_for_update().first()
    )
    if not producer:
        raise HTTPException(status_code=404, detail="בית העסק לא נמצא")
    if producer.status not in _ADMIN_PRODUCT_STATUSES or _has_owner(
        db,
        producer.id,  # type: ignore[arg-type]
    ):
        raise HTTPException(status_code=409, detail=_NOT_EDITABLE)
    return producer


def add_admin_product(
    db: Session, producer_id: UUID, data: ProductCreate, *, dry_run: bool = False
) -> Product:
    """Add one product to a page no account owns yet, and commit. The one
    insert for the admin's product: this route and the admin MCP tool
    (services/mcp_admin_draft_sections.py) both call it. `dry_run`: flushed and
    not committed; the caller rolls back (services/mcp_confirm_token.py)."""
    producer = _admin_products_editable(db, producer_id)
    enforce_cap(  # MEH-3022: the same cap the owner's create has
        product_count(db, producer.id),
        "products",
    )
    # The diet flags are a self-declared claim (.claude/rules/labels.md): the
    # owner asserts them, nobody at Mehamakor does. Dropped here, so a draft
    # product starts with none and she sets them herself once the page is hers.
    product = Product(
        producer_id=producer.id, **data.model_dump(exclude=_OWNER_DECLARED_FLAGS)
    )
    db.add(product)
    if dry_run:
        db.flush()
        return product
    db.commit()
    db.refresh(product)
    return product


@router.post(
    "/admin/producers/{producer_id}/products",
    response_model=ProductOut,
    status_code=201,
)
@limiter.limit("60/hour")
def admin_create_draft_product(
    request: Request,
    producer_id: UUID,
    data: ProductCreate,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProductOut | Product:
    # No new-product alert (producer_me.create_my_product fires one): a draft
    # is not public, and on a live page the admin is filling in a catalogue
    # on the business's behalf, not announcing a launch (MEH-4286).
    product = add_admin_product(db, producer_id, data)
    logger.info(
        "producer_claim.draft_product_created",
        producer_id=str(producer_id),
        product_id=str(product.id),
        admin_id=str(user.id),
    )
    return product


def remove_admin_product(db: Session, producer_id: UUID, product_id: UUID) -> None:
    """Delete one product of a page no account owns yet, and commit. The one
    delete for the admin's product: this route and the admin MCP tool
    (services/mcp_admin_draft_sections.py) both call it."""
    _admin_products_editable(db, producer_id)
    product = _scoped_product(db, producer_id, product_id)
    # Same external-cleanup order as producer_me.delete_my_product (MEH-375):
    # capture the image before the delete, destroy it after the commit.
    old_image_url = product.image_url
    clear_featured(product.producer, product)
    db.delete(product)
    db.commit()
    if old_image_url:
        from app.cloudinary_utils import destroy_image

        destroy_image(
            old_image_url,  # type: ignore[arg-type]
            context="producer_claim.admin_delete_draft_product image",
            db=db,  # MEH-3247
        )


@router.delete("/admin/producers/{producer_id}/products/{product_id}", status_code=204)
@limiter.limit("60/hour")
def admin_delete_draft_product(
    request: Request,
    producer_id: UUID,
    product_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    remove_admin_product(db, producer_id, product_id)
    logger.info(
        "producer_claim.draft_product_deleted",
        producer_id=str(producer_id),
        product_id=str(product_id),
        admin_id=str(user.id),
    )


# MEH-4286: rename (and optionally re-describe) a product without deleting it,
# so its photo, price and order stay. Same guard as create / delete.
@router.patch(
    "/admin/producers/{producer_id}/products/{product_id}", response_model=ProductOut
)
@limiter.limit("60/hour")
def admin_rename_product(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,
    producer_id: UUID,
    product_id: UUID,
    body: AdminProductRenameIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Product:
    _admin_products_editable(db, producer_id)
    product = _scoped_product(db, producer_id, product_id)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(product, field, value)
    db.commit()
    db.refresh(product)
    logger.info(
        "producer_claim.admin_product_renamed",
        producer_id=str(producer_id),
        product_id=str(product_id),
        admin_id=str(user.id),
    )
    return product
