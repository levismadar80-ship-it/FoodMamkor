"""
Module:   producer_owner_invite
Purpose:  Owner invite — an admin builds a business's page end to end, after
          written consent from its owner, then hands it over: a one-time link
          on which the owner sets a password and signs the terms and the
          licensing declaration herself. She never fills in the registration
          form.
Touches:  producers (the eleven `owner_invite_*` columns; `declared_at` /
          `declaration_version` stamped at acceptance), users (ONE row, INSERTed
          at acceptance and never before). Background: the existing
          business-approved email, to the new owner.
Does NOT: create a `users` row at invite time (closed decision 2 — that is what
          keeps forgot-password from becoming a way around the declaration
          step), link an EXISTING account to a business (that is
          producer_owner_invite_existing.py since MEH-3256 — she signs in and
          accepts there; this module's `/accept` still 409s a taken address), publish anything (the business is already
          approved — that is the precondition, not the effect), verify a phone
          (`phone_verified` stays false; she can verify from the dashboard), or
          mint the link of a DRAFT (routers/producer_claim.py create_claim_link);
          since MEH-4821 the routes here accept it, see below.
Related:  backend/app/routers/producer_claim.py (the DRAFT sibling) ·
          backend/app/routers/auth.py `issue_session` / `reset_password` (the session and the
          password policy this reuses) ·
          backend/app/services/auth_emails.py `send_owner_invite_email` ·
          backend/app/services/onboarding_followup.py (reads
          `owner_invite_accepted_at` as the sequence clock).
History:  MEH-2974 (creation); MEH-4821 (the /c/ link of a draft opens here too).

ONE PAGE, TWO LINKS (Sapir 01/01/2027, MEH-4821). The owner sees one page
with the same steps whichever link she got: the routes below resolve an invite
token or the /c/ code of a draft (`_linked_page`), and the email code is bound
to the business, not to the link. What stays apart is the MINTING and what each
link may hand over, as follows.

TWO MECHANISMS, ONE SHAPE — and why that is a decision rather than a
duplication the next session should "clean up".

`producer_claim.py` mints the link of a draft. It is NOT this, and the
differences are each load-bearing:

  * Its precondition is `status == "draft"` and its own comment forbids
    widening it ("DO NOT widen to approved / imported listings without a
    decision — a claim there would hand a stranger holding a leaked link
    control of a page that is already live"). THIS flow's precondition is
    `status == "approved"` or `"inactive"`: handing over a page the admin has
    finished is the entire point, which is why its token is single-use, 7
    days, and revocable — none of which the claim token is.

    What it is NOT, said here because the sentence this replaced claimed it
    was: **bound to one recorded address**. In v3 it is a bearer link. Whoever
    holds it names the address and proves it with a code, which means the
    account is created for whoever holds the LINK, not for whoever the admin
    typed. That is the card's own decision (v3 §13/§14 — most of these
    businesses reach us on Instagram, where we have no address to bind to) and
    its mitigations are listed there: single-use, 7 days, a code to a mailbox
    the holder must actually read, and an admin notification naming the
    address at the moment the account is created. A comment that promised
    binding was worse than the risk, because it is what a later session would
    cite while deciding the code step is optional.
  * Its own accept route (`POST /producer-claim`, still used by /v/ links)
    requires the owner to ALREADY HAVE an account and sign in. Here the link is
    what creates one.
  * Its link is a stored share code that its mint and a detach expire. This one
    is a random secret whose sha256 lives on the row, so a resend or a cancel
    kills the outstanding link — the control that a live page demands.

Reported as an architectural smell in the PR body (workflow.md Smell #1) rather
than merged at the token: a draft's link is minted, re-sent and expired in the
places that already handle share codes, and a live page keeps its own.
"""

from typing import Any
import asyncio
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

import structlog
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Request,
    Response,
)
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import (
    end_presented_session,
    hash_password,
    require_admin,
)
from app.config import settings
from app.constants import (
    DECLARATION_VERSION,
    TERMS_VERSION,
)
from app.database import get_db
from app.models import Producer, User
from app.rate_limit import limiter
from app.services.admin_producer_emails import (
    _producer_approved_body,
    _producer_approved_html,
)
from app.routers.auth import issue_session
from app.schemas.owner_invite_existing import OwnerInviteExistingCodeRequest
from app.schemas.schemas import (
    OwnerInviteAccept,
    OwnerInviteEmailCodeRequest,
    OwnerInviteCreate,
    OwnerInviteCreatedOut,
    OwnerInvitePublicOut,
    Token,
)
from app.services.invite_gate import (  # MEH-3246
    assert_invitable_content,
    content_gaps,
)
from app.services import billing_track, indexnow  # MEH-3180, MEH-2852
from app.services.social_post_queue import queue_social_post_after_commit  # MEH-3327
from app.services import one_time_secret
from app.services.booking_still_true import cause_ref
from app.services.email import send_email
from app.services.staff_membership import end_staff_membership  # MEH-4138
from app.services.farmer_declaration import farmer_declaration_stamp_for_existing
from app.services.auth_notifications import (
    notify_admin_owner_invite_accepted,
    notify_admin_shop_connected,
)
from app.services.auth_emails import (
    send_owner_invite_code_email,
    send_owner_invite_email,
)
from app.services.password_policy import validate_password
from app.services.sanitization import first_name_of
from app.utils.db_worker import run_db_worker_for_session
from app.services.business_owner import has_owner
from app.services.draft_claimed_sends import queue_draft_claimed
from app.services.owner_link import (  # MEH-4821
    claim_by_link,
    claim_link_page,
    claim_link_usable,
    clear_email_code,
    page_preview,
    page_state,
    farmer_line_needed,
)
from app.services.share_links import revoke_share_codes
from app.services.social_consent import consent_if_ticked

logger = structlog.get_logger(__name__)

# Closed decision 5: seven days. The token grants full control of a LIVE page,
# so this sits at the short end of the accepted range (Auth0 organization
# invitations default to 604800s and cap at 30 days; Slack's 30-day team invite
# grants far less). Resending is one click, which is what makes the short end
# affordable.
INVITE_TTL_DAYS = 7

# Which businesses may be handed over. An invite is a HANDOVER, not an approval
# path — a draft's owner goes through `producer_claim.py` instead.
#
# v3 added `inactive` (hidden), and it is the more interesting of the two: the
# admin builds the page, HIDES it, and it goes live at the moment its owner
# approves it. That matches what the businesses were actually promised —
# «נכנסים, בודקים, מאשרים והדף עולה» — and it is the same shape Google
# Business Profile and DoorDash use (a profile the platform prepared is not
# shown until its owner confirms).
_INVITABLE_STATUSES = frozenset({"approved", "inactive"})
# The status an acceptance PUBLISHES from. One value, not a set: `approved`
# accepts and stays as it is, and nothing else is invitable.
_HIDDEN_STATUS = "inactive"
_LIVE_STATUS = "approved"

# v3: the email code. Ten minutes is long enough to switch to a mail app and
# back and short enough that a code read over someone's shoulder is stale by
# the time it is useful; five attempts makes a 6-digit secret unwalkable while
# still forgiving a typo or two. `secrets.randbelow` over `random` because this
# is a credential.
OWNER_INVITE_CODE_TTL_MINUTES = 10
OWNER_INVITE_CODE_MAX_ATTEMPTS = 5

# ONE message for every way a link can be unusable: never minted, mistyped,
# expired, already accepted, replaced by a resend, cancelled. Telling them apart
# would let anyone holding one link probe the state of others, and the 404 is
# also what an unknown token must answer — so they have to be the same string,
# in the same shape, with the same status.
# tests/test_producer_owner_invite.py::TestNoEnumeration asserts the response
# BYTES are identical across all five live causes, not just the status code.
_LINK_INVALID = "הקישור כבר לא בתוקף. אפשר להשיב למייל ההזמנה ונשלח קישור חדש."

_ALREADY_OWNED = "לעסק הזה כבר יש בעלים."
_BAD_CODE = "הקוד לא תואם. אפשר לנסות שוב או לבקש קוד חדש."
_NO_CODE = "צריך לבקש קוד אימות ולהזין אותו."
_EMAIL_TAKEN = "המייל הזה כבר רשום במהמקור, ואי אפשר להזמין אותו."
_NOT_APPROVED = "אפשר להזמין בעלים רק לעסק מאושר או מוסתר."
_NO_INVITE = "אין הזמנה פתוחה לעסק הזה."
_ALREADY_ACCEPTED = "ההזמנה כבר התקבלה."
_NOT_FOUND = "בית העסק לא נמצא"


def _hash_token(token: str) -> str:
    """sha256 hex of the raw token — the ONLY form that reaches the database.

    Plain sha256, not bcrypt/argon2: this is a 256-bit random secret, not a
    human-chosen password, so there is nothing to brute-force and no reason to
    pay a work factor on the hot lookup path. The same reasoning the repo
    already applies to `users.reset_token`, with the hash added.
    """
    # REUSES: services/one_time_secret.token_hash — one hash for every token.
    return one_time_secret.token_hash(token)


def _invite_url(token: str) -> str:
    return f"{settings.frontend_url}/owner-invite/{token}"


def _email_taken(db: Session, email: str) -> bool:
    """Case-insensitive, because `users.email` is stored as typed.

    v1 refuses rather than linking: an owner who already has an account is an
    owner who already started something, and the right answer is to finish THAT
    (edit and approve her draft), not to mint her a second business.
    """
    return (
        db.query(User.id)
        .filter(func.lower(User.email) == email.strip().lower())
        .first()
        is not None
    )


def _load_invitable(
    db: Session, producer_id: UUID, *, require_approved: bool = True
) -> Producer:
    """The refusals the admin endpoints here share, in one place.

    FOR UPDATE, for the same reason `producer_claim.create_claim_link` takes it:
    these routes WRITE, and an acceptance committing between the owner check
    and our commit would otherwise let a mint overwrite the token of an invite
    that has just been used. Lock order is producers-only here — this module
    never locks `users`, so it cannot form a cycle with the claim route (which
    takes users then producers).

    `require_approved=False` is for CANCEL only, and it is not a loosening.
    The status gate exists so an invite is never SENT for a page that is not
    live; applying it to cancel too meant that suspending a business locked its
    outstanding invite in place — the admin could not revoke the link, and
    re-approving the business silently revived it. Withdrawing a credential is
    the one action that must never be gated on the state of the thing it
    protects. Found in review, not in production.
    """
    # populate_existing: access_request.py read the row before the lock (MEH-4590).
    producer = db.get(
        Producer, producer_id, populate_existing=True, with_for_update=True
    )
    if not producer:
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    if require_approved and producer.status not in _INVITABLE_STATUSES:
        raise HTTPException(status_code=409, detail=_NOT_APPROVED)
    if has_owner(db, producer.id):
        raise HTTPException(status_code=409, detail=_ALREADY_OWNED)
    if producer.owner_invite_accepted_at is not None:
        # Belt and braces with the check above: an accepted invite normally
        # implies an owner, but the two are separate columns and an admin who
        # deleted the account would otherwise be able to mint a second invite
        # on a row that still reads as handed over.
        raise HTTPException(status_code=409, detail=_ALREADY_ACCEPTED)
    return producer


def _mint(producer: Producer, admin_id: UUID | None) -> tuple[str, datetime]:
    """Replace whatever token the row held with a fresh one.

    Replacement IS revocation — the previous link's hash is gone, so it can
    never match again. That is why resend needs no separate "revoke" step and
    why there is no invite history: one business, one live link.
    `admin_id` is None when the shop's own contact asked (start_handover, MEH-4590).
    """
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    producer.owner_invite_token_hash = _hash_token(token)  # type: ignore[assignment]
    producer.owner_invite_sent_at = now  # type: ignore[assignment]
    producer.owner_invite_expires_at = now + timedelta(days=INVITE_TTL_DAYS)  # type: ignore[assignment]
    producer.owner_invite_created_by = admin_id  # type: ignore[assignment]
    # A new link means a new verification round. Leaving a live code behind
    # would let one sent to the PREVIOUS link's holder be used against this
    # one, which is the whole thing minting a fresh token is meant to stop.
    clear_email_code(producer)
    return token, producer.owner_invite_expires_at  # type: ignore[return-value]


# ---------------------------------------------------------------------------
# admin
# ---------------------------------------------------------------------------

router = APIRouter(prefix="/admin/producers", tags=["admin"])


@router.post("/{producer_id}/owner-invite", response_model=OwnerInviteCreatedOut)
# 10/hour: the real flow is a handful of invites a week, by one person, by
# hand. The cap is here because this endpoint SENDS MAIL to an address chosen
# in the request body — an admin account doing that in a loop is either a
# mistake or a compromised session, and either way Resend's reputation is the
# thing being spent.
@limiter.limit("10/hour")
def create_owner_invite(  # noqa: PLR0913 — six FastAPI-injected parameters, none droppable
    # `request` is slowapi's (read by introspection), `producer_id` is the
    # path, `body` the payload, `background_tasks` sends the invite off the
    # response path, `user` is the admin whose id becomes the audit record,
    # `db` the session. The repo's alternative to a noqa here is a per-file
    # ignore in pyproject.toml, which is a denied file and would also silence
    # the rule for every future handler in this module. Same local-noqa shape
    # as `services/email.py::send_email`.
    request: Request,
    producer_id: UUID,
    body: OwnerInviteCreate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OwnerInviteCreatedOut:
    """Invite (or re-invite) the owner of an approved business.

    A second call REPLACES the first invite, token and all — that is how an
    admin corrects a typo in the address without a separate revoke step.
    """
    producer = _load_invitable(db, producer_id)
    assert_invitable_content(db, producer)  # MEH-3246
    # Only when she gave one: v3 lets the admin mint a link with no address at
    # all, and the owner then types her own on the page, where it is proven
    # with a code. An absent address cannot collide with anything.
    if body.email and _email_taken(db, body.email):
        raise HTTPException(status_code=409, detail=_EMAIL_TAKEN)

    # MEH-4821: one link at a time. A /c/ link sent before the page was
    # published could still take it, whoever holds it. Expired, not forgotten:
    # its page still offers «שלחו לי קישור חדש».
    revoke_share_codes(db, producer_id=producer.id, scope="producer_claim")  # type: ignore[arg-type]
    producer.owner_invite_email = body.email  # type: ignore[assignment]
    producer.owner_invite_name = body.name  # type: ignore[assignment]
    producer.owner_invite_consent_note = body.consent_note  # type: ignore[assignment]
    token, expires_at = _mint(producer, user.id)  # type: ignore[arg-type]
    # Read every value the response and the email need BEFORE the commit: it
    # expires every instance in the session, and an attribute read afterwards
    # costs a re-SELECT (the same note `producer_claim.create_claim_link`
    # carries for `admin_id`).
    sent_at = producer.owner_invite_sent_at
    email, name, business = body.email, body.name, producer.name
    test_cause = bool(producer.is_test)
    db.commit()

    # producer_id and admin_id ONLY. Never the token, never the full address —
    # structlog ships these to the platform's log stream, which is not a place
    # a credential or an invitee's email belongs (card <constraints>).
    logger.info(
        "owner_invite.created",
        producer_id=str(producer_id),
        admin_id=str(user.id),
        expires_at=expires_at.isoformat(),
    )
    # No address, no mail — and that is the normal case now, not a failure.
    # The admin copies the link and sends it on Instagram or WhatsApp; the
    # response carries it for exactly that.
    if email:
        background_tasks.add_task(
            send_owner_invite_email,
            email,
            first_name_of(name),
            business,  # type: ignore[arg-type]
            _invite_url(token),
            test_cause=test_cause,
        )
    return OwnerInviteCreatedOut(
        invite_url=_invite_url(token),
        email=email,
        name=name,
        sent_at=sent_at,
        expires_at=expires_at,
    )


@router.post("/{producer_id}/owner-invite/resend", response_model=OwnerInviteCreatedOut)
@limiter.limit("10/hour")
def resend_owner_invite(
    request: Request,
    producer_id: UUID,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OwnerInviteCreatedOut:
    """Mint a new token for the invite already on the row and send it again.

    Takes no body on purpose: resending to a DIFFERENT address is a different
    act with a different consent, and it goes through create — which records a
    fresh `consent_note` for it.
    """
    producer = _load_invitable(db, producer_id)
    # What makes an invite exist is its TOKEN, not an address — since v3 an
    # invite may legitimately have none. Keying this on the email would make
    # «resend» 404 for exactly the link the admin is most likely to re-copy.
    if not producer.owner_invite_token_hash:
        raise HTTPException(status_code=404, detail=_NO_INVITE)
    assert_invitable_content(db, producer)  # MEH-3246
    # NOT a 409 any more, and the reason is a v3 consequence the first version
    # missed: since the code endpoint, `owner_invite_email` may have been
    # written by WHOEVER HOLDS THE LINK, not by the admin. Refusing to resend
    # on a taken address therefore handed a link holder a way to strand the
    # admin's «שליחה מחדש» button for good — post one registered address and
    # every later resend is a 409 the admin cannot clear from this panel.
    #
    # What happens instead is what v3 already supports: the address is dropped
    # and the new link carries none. The invite stays usable, the owner types
    # her address on the page, and the acceptance meets the same 409 it always
    # would have. A constraint is added (the poisoned address stops being
    # anyone's), not removed. Found by the fresh reviewer on this PR.
    if producer.owner_invite_email and _email_taken(db, producer.owner_invite_email):  # type: ignore[arg-type]
        logger.info(
            "owner_invite.resend_dropped_taken_email", producer_id=str(producer.id)
        )
        producer.owner_invite_email = None  # type: ignore[assignment]

    # MEH-4821: an invite the site sent by itself (access_request) leaves a
    # /c/ link alive, and its holder may have typed the address on the row. The
    # new link must not be mailed there, and the /c/ link ends here.
    if revoke_share_codes(db, producer_id=producer.id, scope="producer_claim"):  # type: ignore[arg-type]
        producer.owner_invite_email = None  # type: ignore[assignment]

    token, expires_at = _mint(producer, user.id)  # type: ignore[arg-type]
    sent_at = producer.owner_invite_sent_at
    email, name, business = (
        producer.owner_invite_email,
        producer.owner_invite_name,
        producer.name,
    )
    test_cause = bool(producer.is_test)
    db.commit()

    logger.info(
        "owner_invite.resent",
        producer_id=str(producer_id),
        admin_id=str(user.id),
        expires_at=expires_at.isoformat(),
    )
    if email:
        background_tasks.add_task(
            send_owner_invite_email,
            email,  # type: ignore[arg-type]
            first_name_of(name),  # type: ignore[arg-type]
            business,  # type: ignore[arg-type]
            _invite_url(token),
            test_cause=test_cause,
        )
    return OwnerInviteCreatedOut(
        invite_url=_invite_url(token),
        email=email,
        name=name or "",
        sent_at=sent_at,
        expires_at=expires_at,
    )


@router.delete("/{producer_id}/owner-invite", response_model=None)
@limiter.limit("30/hour")
def cancel_owner_invite(
    request: Request,
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Withdraw an invite that has not been accepted.

    Clears the PII too, not only the token. The address and the name belong to
    someone who is not a user of the site and now never will be through this
    link, so the row should stop holding them (MEH-2208's תיקון 13 class).
    `owner_invite_created_by` and the consent note are kept: they are the audit
    record of an invite that WAS sent, and deleting that is the one thing a
    cancel must not do.

    Deliberately NOT gated on `status == "approved"` — see `_load_invitable`.
    """
    producer = _load_invitable(db, producer_id, require_approved=False)
    if not producer.owner_invite_token_hash:
        raise HTTPException(status_code=404, detail=_NO_INVITE)

    producer.owner_invite_token_hash = None  # type: ignore[assignment]
    producer.owner_invite_expires_at = None  # type: ignore[assignment]
    producer.owner_invite_sent_at = None  # type: ignore[assignment]
    producer.owner_invite_email = None  # type: ignore[assignment]
    producer.owner_invite_name = None  # type: ignore[assignment]
    # Including any live verification code: a cancelled invite that left one
    # behind would hand the next invite a code its holder never asked for.
    clear_email_code(producer)
    db.commit()
    logger.info(
        "owner_invite.cancelled",
        producer_id=str(producer_id),
        admin_id=str(user.id),
    )
    return {"detail": "ההזמנה בוטלה"}


# ---------------------------------------------------------------------------
# public — the token IS the auth
# ---------------------------------------------------------------------------
# A separate router so these two can live under /auth without dragging
# `require_admin` in. Same split, same reason, as admin_outreach's
# `prefill_router`.

public_router = APIRouter(prefix="/auth/owner-invite", tags=["auth"])


def _live_invite(db: Session, token: str) -> Producer | None:
    """The row this token is currently the live link for, or None.

    Matching is on the HASH — the raw token is never compared to a stored
    string, because no raw token is stored. Every condition that can make a
    link dead is in the one WHERE clause, so the caller has a single 404 to
    raise and cannot accidentally grow a second, distinguishable refusal.
    """
    if not token or len(token) < 16:
        return None
    return (
        db.query(Producer)
        .filter(
            Producer.owner_invite_token_hash == _hash_token(token),
            Producer.owner_invite_accepted_at.is_(None),
            Producer.owner_invite_expires_at > datetime.now(timezone.utc),
            Producer.status.in_(_INVITABLE_STATUSES),
        )
        .first()
    )


def _linked_page(db: Session, token: str) -> Producer | None:
    """The page this link may hand over now: an invite, or the /c/ link of a
    draft (MEH-4821). Every route an owner uses reads the link here, so both
    kinds get the same steps and the same single 404."""
    return _live_invite(db, token) or claim_link_page(db, token)


def _mint_code(producer: Producer) -> str:
    """A fresh 6-digit code. Only its sha256 reaches the row.

    `secrets.randbelow`, not `random`: this is a credential, and `random` is
    seeded predictably. Zero-padded so every code is six characters — a code
    rendered as "42" would be a different, shorter secret, and the page shows
    it in a fixed-width field.

    An HMAC keyed by the server secret and bound to the business
    (services/one_time_secret.code_hash), like the phone codes: a plain
    sha256 of six digits is read back from a database dump in a second
    (MEH-4258). Its own 5-attempt cap and 10-minute expiry stay.
    """
    code = one_time_secret.new_otp_code()
    producer.owner_invite_code_hash = one_time_secret.code_hash(  # type: ignore[assignment]
        str(producer.id), code
    )
    producer.owner_invite_code_expires_at = datetime.now(timezone.utc) + timedelta(  # type: ignore[assignment]
        minutes=OWNER_INVITE_CODE_TTL_MINUTES
    )
    producer.owner_invite_code_attempts = 0  # type: ignore[assignment]
    return code


@public_router.post("/email-code", response_model=None)
# 5/hour, **per IP and only per IP** — `rate_limit.limiter` is keyed on
# `get_real_client_ip` and this route does not override `key_func`.
#
# Said plainly because the first version of this comment claimed a per-token
# cap that does not exist (fresh-reviewer finding on this PR), and a wrong
# comment about a limit is worse than none: it is the sentence someone cites
# when deciding the abuse is already bounded. It is not. One link can cause
# more than five mails to addresses of the holder's choosing by rotating
# source IPs. A real per-token cap needs a counter on the row — the column is
# not in this card's schema, so it is a follow-up, named in the PR body.
@limiter.limit("5/hour")
def send_owner_invite_email_code(
    request: Request,
    body: OwnerInviteEmailCodeRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Send a verification code to the address she typed.

    THE RESPONSE IS THE SAME WHATEVER HAPPENS — same status, same bytes —
    for an address that is free, one that already belongs to an account, and
    one whose send fails. The reason is specific: this endpoint takes an
    arbitrary address from anyone holding the link, so a different answer for
    "already registered" would turn it into an account-existence oracle for
    any address an attacker cares to try.

    What DOES differ is invisible from here: a registered address is not
    mailed and no code is stored, so the acceptance it would lead to fails at
    the 409 it was always going to fail at.

    An invalid link still 404s — that is a fact about the LINK, which the
    caller already holds, not about any address.
    """
    producer = _linked_page(db, body.token)
    if producer is None:
        raise HTTPException(status_code=404, detail=_LINK_INVALID)

    ack = {"detail": "אם הכתובת תקינה, הקוד בדרך"}
    # The address is recorded either way: the page shows it back, and an
    # acceptance must match what was recorded.
    producer.owner_invite_email = body.email  # type: ignore[assignment]

    # A CODE IS MINTED EITHER WAY, and for a taken address it is simply never
    # sent. That looks like waste and is the opposite — it is what keeps the
    # uniform answer uniform PAST THIS ENDPOINT.
    #
    # The first version cleared the code for a taken address, which made this
    # response identical and the NEXT one different: `/accept` answers
    # `_BAD_CODE` when a code exists and the guess is wrong, and `_NO_CODE`
    # when none exists at all. So anyone holding one link could ask about any
    # address here, then read the answer off `/accept` — exactly the
    # account-existence oracle this endpoint's shape exists to deny, moved one
    # request to the right. Found by the fresh reviewer on this PR.
    #
    # With a code stored, a taken address and a free one both answer
    # `_BAD_CODE` to a wrong guess and `_NO_CODE` once the attempts run out.
    # The stored hash is unusable by anyone: it is never mailed, and a
    # correct-by-chance guess still meets the 409 at the email check.
    code = _mint_code(producer)
    if _email_taken(db, body.email):
        db.commit()
        logger.info(
            "owner_invite.code_skipped_taken_email", producer_id=str(producer.id)
        )
        return ack

    # Read before the commit expires the instance — the same note every other
    # writer in this module carries.
    business, test_cause = producer.name, bool(producer.is_test)
    p_id = producer.id
    db.commit()

    # producer_id only. Never the code, never the address.
    logger.info("owner_invite.code_sent", producer_id=str(p_id))
    background_tasks.add_task(
        send_owner_invite_code_email,
        body.email,
        business,  # type: ignore[arg-type]
        code,
        test_cause=test_cause,
    )
    return ack


def _verify_email_code(
    db: Session, producer: Producer, email: str, code: str, now: datetime
) -> None:
    """v3: the address is proven to be READABLE, not proven to be hers.

    What this does establish: whoever is accepting controls the mailbox she
    named, because the code only exists there. What it does NOT establish, and
    an earlier version of this docstring implied it did: that she is the
    person the admin recorded at create time. The link is a bearer credential
    and the address on the row is whatever its holder last asked a code for
    (card v3 §13/§14). Comparing the body against the ROW is still the right
    comparison — it is what stops a code obtained for one address being spent
    on another within one session — but it binds the code to the address, not
    the invite to a person.

    The attempts counter is the only write a failed accept makes — the card's
    «בלי קוד תקף: אפס כתיבות מלבד המונה». Nothing here touches the token, the
    status, or `users`.
    """
    stored_hash = producer.owner_invite_code_hash
    expires = producer.owner_invite_code_expires_at
    attempts = producer.owner_invite_code_attempts or 0
    if (
        not stored_hash
        or expires is None
        or expires <= now
        or attempts >= OWNER_INVITE_CODE_MAX_ATTEMPTS
    ):
        # No code, expired, or walked to the cap — all one answer on purpose.
        # Distinguishing them tells a guesser which of the three states it is
        # in, and she needs the same next step in every case: ask for a code.
        raise HTTPException(status_code=422, detail=_NO_CODE)

    # The attempt is SPENT IN THE DATABASE BEFORE the comparison, by one
    # conditional UPDATE. The checks above read an unlocked row, so N parallel
    # requests would all see `attempts < MAX` and all get a comparison — the
    # cap would bound rounds, not guesses. Here the row decides: the UPDATE
    # only matches while the counter is under the cap and the code is live,
    # so at most MAX requests ever reach `compare_digest`, however many arrive
    # together. A correct guess spends an attempt too; the accept that follows
    # clears the code and the counter with it. Found by the fresh reviewer on
    # this PR (round 2).
    spent = (
        db.query(Producer)
        .filter(
            Producer.id == producer.id,
            Producer.owner_invite_code_hash.isnot(None),
            Producer.owner_invite_code_expires_at > now,
            func.coalesce(Producer.owner_invite_code_attempts, 0)
            < OWNER_INVITE_CODE_MAX_ATTEMPTS,
        )
        .update(
            {
                Producer.owner_invite_code_attempts: func.coalesce(
                    Producer.owner_invite_code_attempts, 0
                )
                + 1
            },
            synchronize_session=False,
        )
    )
    if spent == 0:
        producer_id = producer.id
        db.rollback()
        # Two reasons the row refused: the code ran out, or a concurrent
        # accept finished while this request waited on its row lock — and
        # then the link itself is spent. The second keeps the answer a used
        # link always gets (404), not "ask for a code" on a link that can no
        # longer take one.
        page = db.query(Producer).filter(Producer.id == producer_id).first()
        open_invite = page is not None and (
            page.owner_invite_token_hash is not None
            and page.owner_invite_accepted_at is None
        )
        if page is None or not (open_invite or claim_link_usable(db, page)):
            raise HTTPException(status_code=404, detail=_LINK_INVALID)
        raise HTTPException(status_code=422, detail=_NO_CODE)

    # Counted as an attempt either way, deliberately: trying addresses against
    # a live code is the same guessing this counter exists to bound.
    #
    # `compare_digest`, not `==`: both sides are hex digests of the same
    # length, so a byte-by-byte comparison is a timing oracle on a six-digit
    # secret — small enough for that to matter.
    if email != (producer.owner_invite_email or "").strip().lower() or (
        not one_time_secret.code_matches(stored_hash, str(producer.id), code)  # type: ignore[arg-type]
    ):
        # The spent attempt is the only write a failed accept makes.
        db.commit()
        raise HTTPException(status_code=422, detail=_BAD_CODE)


def _accept_plan(db: Session, producer: Producer) -> tuple[bool, list[str]]:
    """MEH-3268: does this acceptance publish the page, and if it does not,
    what is missing. Returns `(publishes, held_gaps)`.

    The invite was only SENT for a complete page (MEH-3246), but an admin edit
    can remove the photo before the owner clicks. She
    cannot fix that from the accept page, so a 422 would strand her: she is
    linked as the owner and the page stays hidden, and the admin is told what
    is missing. `held_gaps` is empty unless a HIDDEN page is being held — an
    already-approved page is not taken down by its owner accepting.
    """
    hidden = bool(producer.status == _HIDDEN_STATUS)
    gaps = content_gaps(db, producer) if hidden else []
    return hidden and not gaps, gaps


def _claim_invite(
    db: Session,
    producer_id: UUID,
    token: str,
    now: datetime,
    stamp: dict[str, Any],
) -> int:
    """The one conditional UPDATE that spends an invite (MEH-1820). Shared by
    `/accept` (new account) and `/accept-existing` (MEH-3256, signed-in
    account) so the claim — and every column it clears — has ONE owner.
    Returns the affected-row count; 0 means another request won or the link
    died. The comments inside are the original `/accept` ones.

    `stamp` is the extra columns this claim writes, by attribute name: the
    grower line (MEH-3137) and, when the acceptance publishes, `status`
    (MEH-3268, `_accept_plan`)."""
    affected: int = (
        db.query(Producer)
        .filter(
            Producer.id == producer_id,
            Producer.owner_invite_token_hash == _hash_token(token),
            Producer.owner_invite_accepted_at.is_(None),
            Producer.owner_invite_expires_at > now,
            Producer.status.in_(_INVITABLE_STATUSES),
        )
        .update(
            {
                # The token dies here, in the same statement that claims it.
                Producer.owner_invite_token_hash: None,
                Producer.owner_invite_accepted_at: now,
                # MEH-759 (ADR-022 gate 2): the licensing declaration is HERS,
                # stamped from her own click. An admin created this page and
                # deliberately did NOT sign this (admin_create_producer leaves
                # both NULL) — this is the moment it becomes signed.
                Producer.declared_at: now,
                Producer.declaration_version: DECLARATION_VERSION,
                # MEH-3137: the grower line, when a category needed it.
                # v3 / MEH-3268: `status` rides here when the acceptance
                # publishes, so the page goes live in the SAME statement that
                # claims the token. A page held for a missing photo or licence
                # gets no status write and stays `inactive`; an approved page
                # needs none.
                **{getattr(Producer, k): v for k, v in stamp.items()},
                # The code is spent with the token. Nothing may be accepted
                # twice, and a code left behind would outlive the invite it
                # belonged to.
                Producer.owner_invite_code_hash: None,
                Producer.owner_invite_code_expires_at: None,
                Producer.owner_invite_code_attempts: None,
            },
            synchronize_session=False,
        )
    )
    return affected


@public_router.post("/accept", response_model=Token)
# 10 per 15 minutes, matching `reset_password` — the other unauthenticated
# endpoint that consumes a single-use token and sets a password. The token
# carries 256 bits, so this is defence in depth against automated probing of
# the surface, not the primary control.
@limiter.limit("10/15 minutes")
async def accept_owner_invite(
    request: Request,
    response: Response,
    body: OwnerInviteAccept,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> Token:
    """Set a password, sign both consents, and walk into the dashboard.

    ORDER MATTERS, and each step is placed where it is for a reason:

      1. The two consent booleans are schema-level 422s (OwnerInviteAccept).
         They are statements about the BODY and say nothing about which
         business the token names, so they leak nothing and they run before any
         read — the same classification register_producer gives its own
         body-shape guards.
      2. The password policy, also 422, also before any write.
      3. The EMAIL CODE (v3), 422. She proves the address before anything
         else is spent on it, and a wrong guess costs one of five attempts —
         the counter is the only write a failed accept makes.
      4. The email-taken and has-owner checks, 409, BEFORE the claim — so the
         common race answers without having touched anything.
      5. The claim: ONE conditional UPDATE (MEH-1820), never SELECT-then-set.
      6. The INSERT, the publish if the business was hidden, then one commit.

    Steps 4 and 6 still race each other, and the backstop is NARROWER than it
    looks: the unique index on `users.email` is case-SENSITIVE, while
    `_email_taken` compares lowercased. So it catches an exact-case collision —
    rolling the whole transaction back, claim included, which is what keeps the
    409 free of writes and the link usable — and does NOT catch one that
    differs only in case. That gap is `users.email` having no case-insensitive
    index, which is repo-wide (`auth.py` looks accounts up with a raw `==`
    everywhere) and belongs to its own card; it is recorded here rather than
    half-fixed in one endpoint. Its blast radius is bounded: the racer's
    account does not own the business, only the invitee's does.

    The window itself is as small as it can be made — bcrypt moved above the
    check, so the only thing left between them is the UPDATE.
    """
    # MEH-4715: every DB step runs in a thread, off the event loop. The route
    # is async only for HIBP and bcrypt, awaited between the two halves.
    producer, farmer_stamp, invited_name = await run_db_worker_for_session(
        db, _checks_before_password, db, body
    )

    # MEH-306 / MEH-457: the full policy (deny-list + HIBP) is async and bcrypt
    # blocks, so both are awaited off the event loop exactly as reset_password
    # and register do.
    result = await validate_password(body.password)
    if not result.ok:
        raise HTTPException(status_code=422, detail={"failures": result.failures})

    # bcrypt BEFORE the uniqueness check, not after. It costs 200-400 ms, and
    # anything between the check and the INSERT is window — the first version
    # had the whole hash sitting in it. `register_producer` computes its hash
    # before its own existence lookup too (auth.py), for the neighbouring
    # reason that the two branches must take the same time.
    pwd_hash = await asyncio.to_thread(hash_password, body.password)
    token = await run_db_worker_for_session(
        db,
        _claim_and_create,
        db,
        body,
        (producer, farmer_stamp, invited_name, pwd_hash),
        (response, background_tasks),
    )
    # MEH-4467: the reply carries a new session; the one she came with ends.
    await run_db_worker_for_session(db, end_presented_session, request, db)
    return token


def _checks_before_password(
    db: Session, body: OwnerInviteAccept
) -> tuple[Producer, dict[str, Any], Any]:
    """Steps 1-3 of accept_owner_invite: the live link, the grower consent and
    the email code (MEH-4715: runs in a thread)."""
    # Read before the claim so the failure modes above cost nothing, and so a
    # dead token's 404 is reached by the same path whatever the body contained.
    producer = _linked_page(db, body.token)
    if producer is None:
        raise HTTPException(status_code=404, detail=_LINK_INVALID)
    # MEH-3137: the grower line is a consent, checked with the other consents —
    # before the code is spent, so a 422 leaves both the link and the code live.
    farmer_stamp = farmer_declaration_stamp_for_existing(
        db,
        producer,
        [c.id for c in producer.categories],
        body.farmer_declaration_accepted,
    )

    invited_name = producer.owner_invite_name

    now = datetime.now(timezone.utc)
    _verify_email_code(db, producer, body.email, body.code, now)
    return producer, farmer_stamp, invited_name


def _claim_and_create(
    db: Session,
    body: OwnerInviteAccept,
    claim: tuple[Producer, dict[str, Any], Any, str],
    reply: tuple[Response, BackgroundTasks],
) -> Token:
    """Steps 4-6 of accept_owner_invite (MEH-4715: runs in a thread)."""
    producer, farmer_stamp, invited_name, pwd_hash = claim
    response, background_tasks = reply
    invited_email = body.email

    if _email_taken(db, invited_email):
        raise HTTPException(status_code=409, detail=_EMAIL_TAKEN)

    # The invite is for a business with no owner, and `_load_invitable` refuses
    # one that has an owner at create / resend / cancel time. This is the same
    # check at ACCEPT time, which is what `owner_link.claimable` does and
    # what this endpoint was missing. It is not exploitable today — no route
    # attaches an owner to an APPROVED row — but `users.producer_id` has no
    # unique index (producer_claim.py records that), so the invariant has no
    # backstop in the database. The day an ownership-transfer or merge tool
    # exists, this is the line that stops it minting a second owner.
    if has_owner(db, producer.id):
        raise HTTPException(status_code=409, detail=_ALREADY_OWNED)

    now = datetime.now(timezone.utc)

    # MEH-1820: the claim is a CONDITIONAL UPDATE and the affected-row count IS
    # the lock. Under READ COMMITTED a second request that started before this
    # one committed blocks on the row lock, re-evaluates the WHERE against the
    # committed row, finds `owner_invite_accepted_at` already set, and matches
    # zero rows. Exactly one caller can win, per token.
    #
    # Chosen over SELECT … FOR UPDATE for the two reasons MEH-1820 records: it
    # is one statement rather than a lock-then-mutate pair, so there is no
    # window between them to reason about; and `with_for_update()` is a silent
    # no-op on backends that ignore it, which would make the guard disappear
    # with no test going red.
    #
    # The WHERE repeats every condition `_live_invite` tested. That is not
    # belt-and-braces — the read above is NOT under a lock, so its answer is
    # already stale by the time we get here, and this clause is the only one
    # whose verdict counts.
    # Whether this acceptance PUBLISHES the page, read before the claim so its
    # answer decides the claim's `status` write. Only a real transition
    # announces: an already-approved business's URL did not change, and pinging
    # it would claim a change that did not happen. MEH-3268: a hidden page
    # that lost its photo or licence is held, not published.
    # The code check left the row locked; read it again, so an admin edit that
    # landed just before it counts (MEH-4821).
    db.refresh(producer)
    published, held_gaps = _accept_plan(db, producer)
    claimed = _claim_invite(
        db,
        producer.id,  # type: ignore[arg-type]
        body.token,
        now,
        farmer_stamp | ({"status": _LIVE_STATUS} if published else {}),
    )
    # MEH-4821: not an invite, so the /c/ link of a draft.
    by_claim_link = not claimed and claim_by_link(
        db, producer.id, body.token, now, farmer_stamp
    )
    if not claimed and not by_claim_link:
        db.rollback()
        raise HTTPException(status_code=404, detail=_LINK_INVALID)

    billing_track.owner_linked(producer)  # MEH-3180
    consent_if_ticked(db, producer, ticked=body.social_consent, source="claim")
    user = User(
        email=invited_email,
        # Nobody typed a name on a draft's link; its mail greets the business.
        name=invited_name or (producer.name if by_claim_link else invited_email),
        password_hash=pwd_hash,
        # MEH-457: the iat anchor, so tokens issued before a future password
        # change can be invalidated.
        password_changed_at=now,
        role="producer",
        producer_id=producer.id,
        is_producer=True,
        # v3: this rests on THE CODE, and on nothing else. It used to rest on
        # «she opened a link only this address received», which stopped being
        # true the moment an invite could travel on WhatsApp with no address
        # on it at all. The sentence is replaced rather than softened,
        # because the old one reads as an independent reason to trust the
        # address — i.e. as a reason the code step could be dropped as
        # friction. It cannot: remove the gate above and this flag is a lie.
        email_verified=True,
        # MEH-1995 / MEH-2080: the ToS consent, a DIFFERENT record from the
        # licensing declaration stamped on the producer row above. Two
        # consents, two records, deliberately.
        terms_accepted_at=now,
        terms_version=TERMS_VERSION,
    )
    # Read every value the background task and the log line need BEFORE the
    # commit. `db.commit()` expires every instance in the session, so a read
    # afterwards re-SELECTs — which costs a query, and raises
    # ObjectDeletedError (a 500, after the account has already been created) if
    # the row went away in between. Same note `create_owner_invite` carries,
    # and the same one `producer_claim.create_claim_link` carries for its
    # `admin_id`.
    p_id, p_name, p_slug = producer.id, producer.name, producer.slug
    p_is_test = bool(producer.is_test)
    # MEH-4590: minted by no admin. A /c/ link always is, by one.
    p_by_itself = producer.owner_invite_created_by is None and not by_claim_link
    # Computed here for the same reason the three lines above are: after the
    # commit this row is expired, and `producer_urls` reads slug, kind and
    # is_test. It returns [] by itself for a test row (MEH-2952).
    p_urls = indexnow.producer_urls(producer)

    db.add(user)
    # MEH-4138: the code proved the address; staff invites sent to it end
    # (the account is new, so it has no active membership). Same transaction:
    # the rollback below restores them with the claim.
    end_staff_membership(db, None, invited_email)
    try:
        db.commit()
    except IntegrityError:
        # The narrow race step 3 cannot close: `users.email` is unique, and the
        # rollback undoes the claim too, so the link survives for a retry.
        db.rollback()
        logger.info("owner_invite.email_race", producer_id=str(p_id))
        raise HTTPException(status_code=409, detail=_EMAIL_TAKEN) from None

    db.refresh(user)
    p_test = bool(p_is_test or user.is_test)
    logger.info(
        "owner_invite.accepted",
        producer_id=str(p_id),
        user_id=str(user.id),
        published=published,
    )

    if page_state(producer) == "draft":
        # Still waits for the admin's approval, so no «approved» email.
        queue_draft_claimed(background_tasks, producer, user)
        return Token(access_token=issue_session(response, user))

    # MEH-2852: the page became public in this request, so the search engines
    # are told. After the commit, never before — a ping for a transaction that
    # then rolled back announces a page that is still hidden.
    if published:
        indexnow.schedule(background_tasks, p_urls)
        # MEH-3327: the page went live in this request, like an approval.
        queue_social_post_after_commit(db, p_id)

    # The admin started this loop and nothing else closes it for her.
    background_tasks.add_task(
        notify_admin_owner_invite_accepted,
        p_name,  # type: ignore[arg-type]
        user.email,  # type: ignore[arg-type]
        published,
        test_cause=p_test,
        missing=held_gaps,
    )
    if p_by_itself:
        background_tasks.add_task(
            notify_admin_shop_connected,
            p_name,  # type: ignore[arg-type]
            user.email,  # type: ignore[arg-type]
            test_cause=p_test,
        )

    # The business is already approved, so the one email that is TRUE for her
    # is the one every other approved business's owner got — the same builders
    # admin_decisions.approve_producer uses, byte for byte, reached by import
    # rather than by a copy (no cycle: services/admin_producer_emails.py imports no router).
    # Deliberately NOT sent: the welcome mail (it tells a new business to go
    # finish its profile — hers is finished and live) and the WhatsApp
    # template (one parameter, no buttons, and nothing here to say).
    # MEH-3268: and not for a held page — that email says the page is visible.
    if not held_gaps:
        background_tasks.add_task(
            send_email,
            user.email,  # type: ignore[arg-type]
            "ברוכים הבאים למהמקור",
            _producer_approved_body(p_name, p_slug),  # type: ignore[arg-type]
            html=_producer_approved_html(p_name, p_slug),  # type: ignore[arg-type]
            test_cause=p_test,
            kind="producer_approved",
            about=cause_ref("producer", p_id),
        )

    # The same session login issues, so she lands in the dashboard signed in
    # rather than at a login form she has no muscle memory for.
    return Token(access_token=issue_session(response, user))


def _page_or_404(page: Producer | None) -> Producer:
    if page is None:
        raise HTTPException(status_code=404, detail=_LINK_INVALID)
    return page


@public_router.get("/{token}", response_model=OwnerInvitePublicOut)
# 30/hour, the same cap `admin_outreach.get_prefill` carries for the same
# shape: an unauthenticated endpoint that returns a little PII to whoever holds
# a long random token. Generous for the real flow (opening the link and
# refreshing a few times), tight enough to cap automated probing.
@limiter.limit("30/hour")
def get_owner_invite(
    request: Request, token: str, db: Session = Depends(get_db)
) -> OwnerInvitePublicOut:
    """What the acceptance page renders before she has typed anything.

    `request` is required by slowapi, which reads it by introspection.
    """
    producer = _page_or_404(_live_invite(db, token))
    # Since v3 a live invite may carry no address, and `email=None` is what
    # tells the page to render an empty, editable field.
    return _public_out(db, producer, email=producer.owner_invite_email)  # type: ignore[arg-type]


def _public_out(
    db: Session, producer: Producer, *, email: str | None
) -> OwnerInvitePublicOut:
    return OwnerInvitePublicOut(
        producer_name=producer.name,
        email=email,
        requires_farmer_declaration=farmer_line_needed(producer),
        # Accepting PUBLISHES a complete hidden business, and the page's button
        # says so. One that waits for a missing detail does not (MEH-4467).
        will_publish=_accept_plan(db, producer)[0],
        preview=page_preview(producer),
        state=page_state(producer),
    )


@public_router.post("/open", response_model=OwnerInvitePublicOut)
# The cap of the GET above, for the same read.
@limiter.limit("30/hour")
def open_owner_link(
    request: Request,
    body: OwnerInviteExistingCodeRequest,
    db: Session = Depends(get_db),
) -> OwnerInvitePublicOut:
    """The page behind either kind of link (MEH-4821).

    DO NOT turn this into a GET with the token in the address: a /c/ code is
    the credential itself, and an address reaches access logs and Sentry
    (producer_claim.py «The link travels in one URL»). The GET above stays for
    tabs opened before this route existed.
    """
    invite = _live_invite(db, body.token)
    producer = _page_or_404(invite or claim_link_page(db, body.token))
    # On a draft the address is whatever an earlier visitor typed, not one the
    # admin recorded, so it is not shown to the next holder of the link.
    email = producer.owner_invite_email if invite else None
    return _public_out(db, producer, email=email)  # type: ignore[arg-type]
