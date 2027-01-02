# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   owner_invite_link
Purpose:  The owner's invitation link and its email code: making one, is the link live, is the code right, and taking the page once.
Does NOT: hold a route; routers/producer_owner_invite.py does.
Related:  backend/app/routers/producer_owner_invite.py.
History:  Moved out of routers/producer_owner_invite.py, unchanged, because other files use it too (MEH-4467).
"""

import secrets
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from app.config import settings
from app.constants import DECLARATION_VERSION
from app.models import Producer, User
from app.services import one_time_secret
from app.services.business_owner import has_owner
from app.services.invite_gate import content_gaps
from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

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


_NOT_APPROVED = "אפשר להזמין בעלים רק לעסק מאושר או מוסתר."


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
    _clear_code(producer)
    return token, producer.owner_invite_expires_at  # type: ignore[return-value]


def _clear_code(producer: Producer) -> None:
    """Drop the email code and its counter. Always all three together.

    Called on every event that ends the current verification round: a new
    code, a resend, a cancel, an acceptance. Clearing the hash alone would
    leave `owner_invite_code_attempts` to carry into the next code and expire
    it early.
    """
    producer.owner_invite_code_hash = None  # type: ignore[assignment]
    producer.owner_invite_code_expires_at = None  # type: ignore[assignment]
    producer.owner_invite_code_attempts = None  # type: ignore[assignment]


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
        still_live = (
            db.query(Producer.id)
            .filter(
                Producer.id == producer_id,
                Producer.owner_invite_token_hash.isnot(None),
                Producer.owner_invite_accepted_at.is_(None),
            )
            .first()
        )
        if still_live is None:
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
