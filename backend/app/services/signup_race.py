"""
Module:   signup_race
Purpose:  Commit a brand-new account (email signup or first Google / Apple
          login) and, when a parallel request with the same email committed
          first, answer from the account that won instead of a 500.
Touches:  The caller's DB session: commit, or rollback on the lost race.
Does NOT: decide what to answer — routers/auth.py `register` and
          routers/auth_register_producer.py `register_producer` return
          their own RegisterAck. Does not send the duplicate-attempt email:
          the rival signup already mailed the address it registered.
Related:  backend/app/models/models.py `User.email` (unique=True), the
          constraint that a lost race hits.
History:  MEH-4104 (creation). MEH-4227 (MEH-3883 audit): commit_new_oauth_user,
          the same race at the three OAuth first-login sites. Refs MEH-4259:
          user_by_email, canonical_email (one address, any letter case).
"""

import logging
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models import User

logger = logging.getLogger(__name__)


def commit_new_signup(db: Session, email: str) -> bool:
    """Commit the pending signup rows. False = another signup took the email.

    On a lost race everything the route added in this transaction (the user,
    and on the business route the flushed producer, its categories and the
    lead status) is rolled back, so no ownerless business is left behind.
    An IntegrityError that is NOT about this email is re-raised: the route
    must not tell someone "check your inbox" for an account that was never
    created.
    """
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        # MEH-4104: re-read after the rollback. Only a row that now owns the
        # email proves the failure was the race and not another constraint.
        if user_by_email(db, email) is None:  # Refs MEH-4259: stored lowercased
            raise
        logger.info("signup lost a same-email race; answering with the ack")
        return False
    return True


def commit_new_oauth_user(
    db: Session, email: str, provider_col: Any, provider_id: str
) -> User | None:
    """Commit a first Google / Apple login. None = this request created the
    account; otherwise the account a parallel request committed first.

    The race (MEH-3883 audit, comment on the card 01/12): a password signup,
    or a second tab of the same OAuth login, inserts the same email (or the
    same provider id) between this request's lookup and its insert, and the
    commit hits the unique constraint → 500. An OAuth answer is a session, not
    an ack, so the caller re-runs its «already registered» branch on the row
    returned here: the same provider id signs in, anything else is the usual
    409. An IntegrityError with no such row is re-raised (as commit_new_signup).
    """
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        # The same identity first: a second tab of this login signs in.
        winner = db.query(User).filter(provider_col == provider_id).first()
        if winner is None:
            winner = user_by_email(db, email)
        if winner is None:
            raise
        logger.info("oauth first login lost a race; using the committed account")
        return winner
    return None


def email_taken_error(user: User, tried: str) -> HTTPException:
    """The 409 of a Google / Apple sign-in whose address belongs to an account
    that identity does not open (MEH-4467). `tried` is "google" or "apple".

    It names the way that does open the account: until 26/12 it always said
    «sign in with a password», which an account made with Apple or Google does
    not have. The provider has just proved the address is hers, so naming the
    method tells no stranger anything. An account of another identity at the
    same provider (a Google account closed and opened again) is reached by a
    new password, which /auth/forgot-password sends to the address."""
    if user.password_hash:
        detail = api_error_detail(
            "oauth_email_has_password",
            "מייל זה כבר רשום עם סיסמה. התחברו עם סיסמה במקום.",
        )
    elif tried != "google" and user.google_id:
        detail = api_error_detail(
            "oauth_email_has_google",
            "המייל הזה כבר רשום דרך Google. התחברו עם Google.",
        )
    elif tried != "apple" and user.apple_id:
        detail = api_error_detail(
            "oauth_email_has_apple",
            "המייל הזה כבר רשום דרך Apple. התחברו עם Apple.",
        )
    else:
        detail = api_error_detail(
            "oauth_email_other_identity",
            'המייל הזה כבר רשום בדרך אחרת. קבעו סיסמה דרך "שכחתם סיסמה?" בעמוד ההתחברות.',
        )
    return HTTPException(status_code=409, detail=detail)


def drop_orphan_avatar(url: str | None, db: Session) -> None:
    """The Google avatar uploaded for an account that lost the race above is
    nobody's: destroy it (fail-open, as every destroy_image call)."""
    if url:
        from app.cloudinary_utils import destroy_image

        destroy_image(url, context="signup_race.drop_orphan_avatar", db=db)


# --- One address, whatever its letter case (Refs MEH-4259, 09/12/2026) ---
# The owner of «דבש הרמה» had two accounts, golan… and Golan…: signup and the
# Google / Apple fallback matched the address case-sensitively, so a capital
# letter opened a second account. Gmail, Outlook and every big site treat the
# address as one; Django and Devise store it lowercased. New addresses are
# stored lowercased by User's @validates("email"); old rows keep their case,
# so every lookup by address goes through user_by_email.
# DO NOT match the super admin this way: is_super_admin stays exact (MEH-2890).


def canonical_email(email: str) -> str:
    """The stored form of an address: trimmed and lowercased."""
    return email.strip().lower()


def user_by_email(db: Session, email: str | None) -> User | None:
    """The account on this address. An exact match first (so an account whose
    stored address has capitals behaves as before), then any letter case,
    preferring a business account, then the oldest. None for no address."""
    if not email:
        return None
    # One query whether the address exists or not: login, signup and password
    # reset must take the same time for a known and an unknown address
    # (MEH-626, MEH-328). No index on lower(email) yet (needs the old case
    # pairs merged first); the users table is small.
    return (
        db.query(User)
        .filter(func.lower(User.email) == canonical_email(email))
        .order_by(
            (User.email == email.strip()).desc(),
            User.producer_id.is_(None),
            User.created_at,
            User.id,
        )
        .first()
    )
