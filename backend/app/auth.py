import base64
import hashlib
import math
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

import bcrypt
import structlog
from fastapi import BackgroundTasks, Depends, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordBearer
from joserfc import jwt as jose_jwt
from joserfc.errors import JoseError
from joserfc.jwk import OctKey
from joserfc.jwt import JWTClaimsRegistry
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.config import settings
from app.constants import SIGN_IN_OVER_DETAIL
from app.database import get_db, rollback_or_log
from app.models import User
from app.models.oauth import EndedSession
from app.sentry import capture_background_exception
from app.services import admin_audit
from app.utils.clock import utc_now

# MEH-648: rounds=12 pinned explicitly. Matches the passlib default at time
# of pinning AND all existing user.password_hash rows — see MEH-626 A7.
BCRYPT_ROUNDS = 12
# MEH-2220: bcrypt reads only the first 72 bytes. passlib + bcrypt 4 dropped
# the rest silently; bcrypt 5 raises ValueError instead. Truncating in BOTH
# hash and verify keeps every existing hash (long passwords included)
# verifying, exactly as before.
# DO NOT drop the [:72] or reject >72 bytes — breaks existing long-password
# logins (MEH-2220 ruling, option א).
BCRYPT_MAX_BYTES = 72
# MEH-4467 (ASVS 5.0 V6.2.8): a NEW hash of a password over 72 bytes (37 Hebrew
# letters) covers all of it. It is bcrypt over a digest, stored with this
# prefix; a stored hash without the prefix keeps the 72-byte rule above.
# DO NOT rehash an old row at login: only its first 72 bytes were checked, so a
# mistyped ending would become the password.
LONG_PASSWORD_PREFIX = "long-v1:"
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)

logger = structlog.get_logger(__name__)


def _invalid_token() -> HTTPException:
    """The one 401 for a token that is broken, expired, replaced or ended."""
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=SIGN_IN_OVER_DETAIL,
        headers=_INVALID_TOKEN_HEADERS,
    )


def account_gone() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="משתמש לא נמצא",
        headers=_INVALID_TOKEN_HEADERS,
    )


def _bcrypt_secret(password: str) -> bytes:
    secret = password.encode("utf-8")
    if b"\x00" in secret:
        # passlib refused NUL bytes anywhere (PasswordValueError, a ValueError).
        # Keep refusing rather than let bcrypt see a NUL.
        raise ValueError("bcrypt does not allow NULL bytes in password")
    return secret[:BCRYPT_MAX_BYTES]


def _long_secret(password: str) -> bytes:
    """44 ASCII bytes that depend on every byte of the password. Base64, since
    a raw digest can hold a NUL. Our own prefix is inside the digest, so a list
    of plain SHA-256 password digests leaked elsewhere cannot be tried."""
    # guard-ok: the quoted text is a fixed public label, not a credential
    digest = hashlib.sha256(b"mehamakor-long-password:" + password.encode("utf-8"))
    return base64.b64encode(digest.digest())


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt(rounds=BCRYPT_ROUNDS)
    secret = _bcrypt_secret(password)  # refuses a NUL byte, long or short
    if len(password.encode("utf-8")) > BCRYPT_MAX_BYTES:
        hashed = bcrypt.hashpw(_long_secret(password), salt)
        return LONG_PASSWORD_PREFIX + hashed.decode("ascii")
    return bcrypt.hashpw(secret, salt).decode("ascii")


def verify_password(plain: str, hashed: str) -> bool:
    # MEH-3271: hash_password refuses a NUL byte, so no stored hash can match a
    # candidate that has one. Answer "no match" instead of letting the
    # ValueError reach the caller as a 500 (login, password change, deletion).
    # No account-specific timing: the answer is the same for every account.
    if "\x00" in plain:
        return False
    if hashed.startswith(LONG_PASSWORD_PREFIX):
        stored = hashed.removeprefix(LONG_PASSWORD_PREFIX)
        return bcrypt.checkpw(_long_secret(plain), stored.encode("ascii"))
    return bcrypt.checkpw(_bcrypt_secret(plain), hashed.encode("ascii"))


def _jwt_key() -> OctKey:
    return OctKey.import_key(settings.secret_key.encode())


def create_access_token(
    user_id: UUID,
    token_version: int = 1,
    fingerprint_hash: str | None = None,
    session_id: UUID | None = None,
    auth_time: int | None = None,
) -> str:
    expire = datetime.now(timezone.utc) + timedelta(
        minutes=settings.access_token_expire_minutes
    )
    # MEH-326: scope="access" disambiguates from refresh tokens. Old tokens
    # issued before this change have no scope claim — get_current_user treats
    # absence as access (backward compat) so existing sessions don't break.
    payload = {
        "sub": str(user_id),
        "exp": expire,
        "iat": int(datetime.now(timezone.utc).timestamp()),
        "tv": token_version,
        "scope": "access",
    }
    # MEH-327: bind token to fingerprint cookie via SHA-256 hash claim.
    # Callers that don't pass fingerprint_hash → claim absent → fail-open
    # in get_current_user (15-min TTL window for pre-MEH-327 tokens).
    if fingerprint_hash is not None:
        payload["userFingerprint"] = fingerprint_hash
    # MEH-4467: which sign-in session this token belongs to; a logout ends it.
    if session_id is not None:
        payload["sid"] = str(session_id)
    # MEH-4865: when the person signed in, for `signed_in_at`.
    if auth_time is not None:
        payload["auth_time"] = auth_time
        payload["exp"] = min(expire, _session_end(auth_time))
    return jose_jwt.encode({"alg": settings.algorithm}, payload, _jwt_key())


# MEH-4865: a sign-in ends this long after it began, however often it is used.
SESSION_MAX_AGE = timedelta(days=180)


def _session_end(auth_time: int) -> datetime:
    return datetime.fromtimestamp(auth_time, timezone.utc) + SESSION_MAX_AGE


def create_refresh_token(
    user_id: UUID,
    token_version: int,
    session_id: UUID | None = None,
    auth_time: int | None = None,
) -> str:
    """MEH-326: issue a 14-day refresh token. Same HS256 + JWT_SECRET_KEY
    as access tokens (one secret to rotate). Carried in an HttpOnly cookie
    set by every login/register endpoint and by /auth/refresh on rotation.

    MEH-4865: `auth_time` (the OpenID Connect claim) is when the person signed
    in. A refresh hands on the one it was given, and no token expires later
    than SESSION_MAX_AGE after it, so the expiry itself ends the session.
    """
    now = datetime.now(timezone.utc)
    if auth_time is None:
        auth_time = int(now.timestamp())
    expire = min(
        now + timedelta(days=settings.refresh_token_expire_days),
        _session_end(auth_time),
    )
    payload = {
        "sub": str(user_id),
        "exp": expire,
        "iat": int(now.timestamp()),
        "auth_time": auth_time,
        "tv": token_version,
        "scope": "refresh",
    }
    if session_id is not None:  # MEH-4467: see create_access_token
        payload["sid"] = str(session_id)
    return jose_jwt.encode({"alg": settings.algorithm}, payload, _jwt_key())


def decode_refresh_token(token: str) -> dict[str, Any] | None:
    """MEH-326: validate a refresh token. Returns claims on success, None
    on any failure (invalid signature, expired, wrong scope). Never raises
    — callers branch on None.
    """
    try:
        token_obj = jose_jwt.decode(token, _jwt_key(), algorithms=[settings.algorithm])
        JWTClaimsRegistry().validate(token_obj.claims)
    except JoseError:
        return None
    if token_obj.claims.get("scope") != "refresh":
        return None
    return token_obj.claims


# MEH-1428 chunk 1: "request a review" signed link. A producer owner hands a
# customer a URL carrying this token; presenting it on POST /producers/{id}/
# reviews satisfies the contact-click gate (reviews.py guard 3) as an
# alternative to a click row. Same HS256 + secret as access/refresh (one
# secret to rotate); its own `scope` so it can never be replayed as either.
# NOT single-use — the owner shares one link with many customers (31/08
# ruling). Bound to a producer, never to a user.
REVIEW_INVITE_SCOPE = "review_invite"
REVIEW_INVITE_TTL_DAYS = 30


def create_review_invite_token(
    producer_id: UUID, issued_at: datetime | None = None
) -> str:
    """`issued_at`: a queued email passes its row's time, so every retry
    carries the same link and Resend sees one email, not two."""
    issued = issued_at or datetime.now(timezone.utc)
    expire = issued + timedelta(days=REVIEW_INVITE_TTL_DAYS)
    payload = {
        "producer_id": str(producer_id),
        "exp": expire,
        "iat": int(issued.timestamp()),
        "scope": REVIEW_INVITE_SCOPE,
    }
    return jose_jwt.encode({"alg": settings.algorithm}, payload, _jwt_key())


def decode_review_invite_token(token: str) -> dict[str, Any] | None:
    """MEH-1428: validate a review-invite token. Returns claims on success,
    None on any failure (invalid signature, expired, wrong scope, missing
    producer_id). Never raises — callers branch on None. The caller still
    has to compare `producer_id` against the producer being reviewed.
    """
    try:
        token_obj = jose_jwt.decode(token, _jwt_key(), algorithms=[settings.algorithm])
        # `exp` is essential: the registry only checks expiry when the claim
        # is present, and this token travels as an opaque string in a shared
        # link — one minted without `exp` must not become a permanent key.
        JWTClaimsRegistry(exp={"essential": True}).validate(token_obj.claims)
    except JoseError:
        return None
    claims = token_obj.claims
    if claims.get("scope") != REVIEW_INVITE_SCOPE:
        return None
    if not claims.get("producer_id"):
        return None
    return claims


# MEH-2322 (MEH-2321 chunk A): owner-claim link. An admin prepares a DRAFT
# business with no owner and sends its owner this link; she signs in with her
# OWN account and the draft becomes hers. Same HS256 + secret + scope-per-use
# shape as the review invite above.
# REUSES: backend/app/auth.py create/decode_review_invite_token — same pattern.
#
# Stateless on purpose — no table, no Alembic. Single-use is not tracked here:
# it is a property of the claim endpoint, which refuses any producer that
# already has an owner (routers/producer_claim.py). The cost of statelessness
# is that a link cannot be revoked before `exp`; deleting the draft kills it,
# and a claim never publishes anything — the business still goes through the
# manual approval gate before it is live.
PRODUCER_CLAIM_SCOPE = "producer_claim"
PRODUCER_CLAIM_TTL_DAYS = 14


# MEH-3896: no app caller since the short links; kept because the tests
# mint old-style links with it to prove those still open until `exp`.
def create_producer_claim_token(producer_id: UUID) -> tuple[str, datetime]:
    """Return (token, expires_at). expires_at is returned so the admin UI can
    show it without decoding the token."""
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=PRODUCER_CLAIM_TTL_DAYS)
    payload = {
        "producer_id": str(producer_id),
        "exp": expire,
        "iat": int(now.timestamp()),
        "scope": PRODUCER_CLAIM_SCOPE,
    }
    token = jose_jwt.encode({"alg": settings.algorithm}, payload, _jwt_key())
    return token, expire


def decode_producer_claim_token(token: str) -> UUID | None:
    """Validate a claim token and return its producer id, or None on ANY
    failure (bad signature, expired, missing exp, wrong scope, malformed id).
    Never raises — callers branch on None.
    """
    try:
        token_obj = jose_jwt.decode(token, _jwt_key(), algorithms=[settings.algorithm])
        # `exp` is essential for the same reason as the review invite: this
        # travels as a shareable link, and one minted without `exp` must not
        # become a permanent key to someone's business.
        JWTClaimsRegistry(exp={"essential": True}).validate(token_obj.claims)
    except (JoseError, ValueError):
        return None
    claims = token_obj.claims
    if claims.get("scope") != PRODUCER_CLAIM_SCOPE:
        return None
    try:
        return UUID(str(claims.get("producer_id")))
    except (TypeError, ValueError):
        return None


# MEH-3122: how long after `exp` an owner can still ASK for a new link.
PRODUCER_CLAIM_RENEW_GRACE_DAYS = 90


def decode_lapsed_producer_claim_token(token: str) -> UUID | None:
    """Return the producer id of a claim token that is correctly signed and
    scoped, whether or not it has expired — up to
    PRODUCER_CLAIM_RENEW_GRACE_DAYS past `exp`. None on anything else.

    DO NOT use this to grant anything. It exists for ONE caller: the «send me
    a new link» request (routers/producer_claim.py), which only tells the
    admin that the owner of that draft asked. The claim and its preview keep
    decode_producer_claim_token, where an expired link is dead.

    The signature, the scope and the presence of `exp` are checked exactly as
    there; only the "not yet expired" test is replaced by a bounded window.
    """
    try:
        token_obj = jose_jwt.decode(token, _jwt_key(), algorithms=[settings.algorithm])
    except (JoseError, ValueError):
        return None
    claims = token_obj.claims
    if claims.get("scope") != PRODUCER_CLAIM_SCOPE:
        return None
    exp = claims.get("exp")
    if (
        isinstance(exp, bool)
        or not isinstance(exp, (int, float))
        or not math.isfinite(exp)
    ):
        return None
    oldest = datetime.now(timezone.utc) - timedelta(
        days=PRODUCER_CLAIM_RENEW_GRACE_DAYS
    )
    if exp < oldest.timestamp():
        return None
    try:
        return UUID(str(claims.get("producer_id")))
    except (TypeError, ValueError):
        return None


def generate_fingerprint() -> str:
    """MEH-327: 50 random bytes (100 hex chars) per OWASP JWT Cheat
    Sheet "Token Sidejacking". Sent to the browser as an HttpOnly
    __Secure-Fgp cookie; the SHA-256 hash is embedded in the access
    token as the `userFingerprint` claim and validated on every
    authenticated request, so a stolen access token alone cannot be
    replayed without also stealing the cookie.
    """
    return secrets.token_hex(50)


def hash_fingerprint(fp: str) -> str:
    """MEH-327: SHA-256 hex digest of the raw fingerprint. The hash —
    not the raw value — goes into the JWT, so an attacker who reads
    the token (e.g. via XSS) cannot recover the cookie value needed
    to forge requests.
    """
    return hashlib.sha256(fp.encode()).hexdigest()


# feature/producer-analytics: throttle last_active_at writes to at most
# once per 5 minutes per user, so we don't hammer the DB on chatty clients
# (e.g. polling dashboards or auto-refreshing lists).
_LAST_ACTIVE_THROTTLE = timedelta(minutes=5)


def _maybe_bump_last_active(db: Session, user: User) -> None:
    """Update users.last_active_at if the throttle window has elapsed."""
    now = utc_now()
    last = user.last_active_at
    if last is not None and (now - last) < _LAST_ACTIVE_THROTTLE:
        return
    try:
        # Legacy Column[] typing (no Mapped[]); same idiom as auto_reply_watchdog.py:170.
        user.last_active_at = now  # type: ignore[assignment]
        db.commit()
    except Exception:
        logger.warning(
            "[auth] last_active_at update failed", user_id=str(user.id), exc_info=True
        )
        rollback_or_log(db, "last_active_at")


# MEH-1627: RFC 6750 §3 challenge on every access-token rejection. The
# frontend interceptor (frontend/lib/api.js:56) keys its silent refresh off
# the 401 status alone, so this header is protocol correctness rather than
# behaviour — but it is what makes "the token you sent is invalid"
# machine-distinguishable from "you sent no token at all" (which returns
# None, not 401 — see get_current_user_optional).
# DO NOT attach to a 403 — 403 means the identity resolved and was refused
# (blocked account / wrong role); re-authenticating cannot help, and a
# WWW-Authenticate there would tell the client to retry a hopeless refresh.
_INVALID_TOKEN_HEADERS = {"WWW-Authenticate": 'Bearer error="invalid_token"'}
# MEH-3683: one Hebrew line for both the access check here and the refresh
# check in routers/auth.py. Nothing in the frontend matches on this text: a
# 401 refreshes or logs out by status alone (frontend/lib/api.js).
SESSION_INVALIDATED_BY_PASSWORD_CHANGE = "הסיסמה שונתה, צריך להיכנס מחדש."

# MEH-1627: the *missing* credential carries a bare challenge, no error code.
# RFC 6750 §3 is explicit: "If the request lacks any authentication
# information … the resource server SHOULD NOT include an error code or other
# error information", because `invalid_token` means a credential was presented
# and rejected. Emitting it for a request that presented nothing would collapse
# "you sent no token" into "your token is bad" — the exact conflation this
# ticket exists to remove, reproduced in the header while the body gets it
# right. A client that reads the challenge would suppress its "please
# authenticate" flow and try to refresh a token it never had.
_NO_CREDENTIAL_HEADERS = {"WWW-Authenticate": 'Bearer realm="mehamakor"'}


def _validate_access_scope(claims: dict[str, Any]) -> None:
    # MEH-326: only access-scope tokens are valid here. Refresh tokens go
    # to /auth/refresh; presenting one as a Bearer access token is rejected.
    # Fail-open on missing scope claim — pre-MEH-326 tokens (no scope) are
    # treated as access so existing 24h sessions don't get invalidated by
    # the deploy. This mirrors the MEH-206 fail-open pattern below.
    scope = claims.get("scope")
    if scope is not None and scope != "access":
        raise _invalid_token()


def _check_password_change_invalidation(user: User, claims: dict[str, Any]) -> None:
    # MEH-305: invalidate sessions issued before the most-recent password
    # change. Fail-open when iat is absent (legacy tokens issued before
    # MEH-305 deployed) or when password_changed_at is NULL (user has
    # never rotated their password). Mirrors the MEH-206 / MEH-327
    # fail-open pattern below.
    iat_claim = claims.get("iat")
    if iat_claim is None or user.password_changed_at is None:
        return
    # int() coercion: iat is issued as int seconds; password_changed_at
    # is a real datetime with microseconds. Without int(), `iat (int)
    # < pwd.timestamp() (float-with-microseconds)` is True for ~1
    # second after a password change → false 401 on the first
    # post-change request from a token issued in the same second.
    if iat_claim < int(user.password_changed_at.timestamp()):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=SESSION_INVALIDATED_BY_PASSWORD_CHANGE,
            headers=_INVALID_TOKEN_HEADERS,
        )


def _check_token_version(user: User, claims: dict[str, Any]) -> None:
    # MEH-206: token_version check — fail-open so tokens issued before
    # this column was added (no `tv` claim) are still accepted.
    tv = claims.get("tv")
    if tv is not None and tv != user.token_version:
        raise _invalid_token()


def _check_fingerprint(request: Request, claims: dict[str, Any]) -> None:
    # MEH-327: fingerprint check — fail-open for tokens without the claim
    # (pre-MEH-327, max 15-min window). Mirrors MEH-206/MEH-326 fail-open
    # patterns. Gate runs before _maybe_bump_last_active so invalid tokens
    # never write to the DB.
    fp_claim = claims.get("userFingerprint")
    if fp_claim is None:
        logger.debug("[auth] fingerprint absent — fail-open (pre-MEH-327 token)")
        return
    cookie_fp = request.cookies.get("__Secure-Fgp")
    if cookie_fp is None or hash_fingerprint(cookie_fp) != fp_claim:
        logger.warning(
            "[auth] fingerprint mismatch — possible token sidejacking",
            extra={"user_id": claims.get("sub"), "has_cookie": cookie_fp is not None},
        )
        raise _invalid_token()


def get_current_user(
    request: Request,
    token: str | None = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
    # MEH-3306: injected by FastAPI on a route; None when this function is
    # called directly (the lenient variant below, and unit tests), and then
    # nothing is scheduled.
    background_tasks: BackgroundTasks = None,  # type: ignore[assignment]
) -> User:
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers=_NO_CREDENTIAL_HEADERS,
        )
    try:
        token_obj = jose_jwt.decode(token, _jwt_key(), algorithms=[settings.algorithm])
        JWTClaimsRegistry().validate(token_obj.claims)
        user_id = token_obj.claims.get("sub")
        if user_id is None:
            raise _invalid_token()
    except JoseError:
        raise _invalid_token()

    _validate_access_scope(token_obj.claims)

    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise account_gone()
    if user.is_blocked:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="חשבון חסום")

    _check_password_change_invalidation(user, token_obj.claims)
    _check_token_version(user, token_obj.claims)
    _check_fingerprint(request, token_obj.claims)
    if is_ended(db, token_obj.claims):  # MEH-4467: she signed out
        raise _invalid_token()
    request.state.auth_time = token_obj.claims.get("auth_time")

    # Feed the admin DAU chart — throttled to at most 1 write per 5 min.
    _maybe_bump_last_active(db, user)
    # MEH-3306: the admin audit row is scheduled HERE — the one place every
    # signed-in request passes — so it covers a route gated by require_admin
    # and equally an owner route an admin enters through an inline role check
    # (delete an event, a review...). No route carries logging code.
    # DO NOT move this into require_admin or into routes: the inline-check
    # routes would fall out of the log again.
    if background_tasks is not None and user.role == "admin":
        admin_audit.schedule(request, background_tasks, user)
    return user


def signed_in_at(request: Request) -> int | None:
    """When the person behind this request signed in (MEH-4865). A route that
    opens a new session on the strength of the present one alone hands this to
    `issue_session`, so «sign out everywhere» does not give a lost phone
    another 180 days. None: signed out, or a token from before the claim."""
    return getattr(request.state, "auth_time", None)


def get_current_user_optional(
    request: Request,
    token: str | None = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
    background_tasks: BackgroundTasks = None,  # type: ignore[assignment]  # MEH-3306
) -> User | None:
    """Optional auth with RFC 6750 semantics — three states, not two.

    MEH-1627. "Optional" means the *credential* is optional, never that a
    bad token is acceptable:

    - no Bearer credential      → ``None`` (a genuine anonymous visitor)
    - Bearer present, valid     → the ``User``
    - Bearer present, invalid   → **401 propagated**, never swallowed

    "No Bearer credential" is what ``oauth2_scheme`` (auto_error=False)
    reports, and it covers a missing Authorization header *and* a header
    carrying a different scheme (``Basic …``) — both yield ``None`` here.
    That is not a hole: a non-Bearer credential grants exactly the
    anonymous access the caller would have had with no header at all, so
    nothing is escalated. Verified against the running backend: no header
    → 200, ``Basic`` → 200, ``Bearer <expired|garbage|empty>`` → 401.

    The swallow this replaces collapsed states 1 and 3, so an expired
    token downgraded a logged-in user to anonymous *silently*. On
    ``POST /auth/register/producer`` that flipped ``upgrade_path`` to
    False (routers/auth.py:392) and the request fell into the
    new-registration branch, which 422s on the absent email
    (routers/auth.py:575-580) — a dead end, because 422 does not trigger
    the frontend's refresh interceptor. Propagating the 401 lets the
    interceptor refresh and retry, and the user never sees the failure.

    Endpoints that genuinely cannot retry use get_current_user_lenient.
    """
    if token is None:
        return None
    # No try/except: a token that was sent but does not verify is an
    # error, and the caller must hear about it.
    return get_current_user(
        request=request, token=token, db=db, background_tasks=background_tasks
    )


def get_current_user_lenient(
    request: Request,
    token: str | None = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    """Optional auth that degrades an invalid token to anonymous.

    MEH-1627. This is the pre-MEH-1627 behaviour of
    get_current_user_optional, preserved for the narrow case where a 401
    would destroy the request instead of deferring it: fire-and-forget
    telemetry sent via ``navigator.sendBeacon`` / ``fetch(keepalive)``.
    Those calls are dispatched as the page unloads, have no response
    handler, and therefore cannot be retried after a refresh — a 401
    would drop the click entirely. Losing the *attribution* of a click
    is strictly better than losing the *click*.

    Blocked users still raise 403: a blocked account must never be
    quietly recorded as an anonymous visitor.

    DO NOT reach for this to silence a 401 on a normal endpoint — use
    get_current_user_optional there and let the client refresh.
    """
    if token is None:
        return None
    try:
        return get_current_user(request=request, token=token, db=db)
    except HTTPException as exc:
        # Blocked users must never be treated as anonymous — re-raise 403.
        if exc.status_code == status.HTTP_403_FORBIDDEN:
            raise
        return None


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required"
        )
    return user


def require_producer(user: User = Depends(get_current_user)) -> User:
    if user.role != "producer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Producer access required"
        )
    return user


# Shared so require_verified_email + require_verified_producer can't drift.
_EMAIL_UNVERIFIED_MESSAGE = "יש לאמת את כתובת המייל תחילה"
# MEH-1164 sub-chunk B: the 403 detail is a structured object so the frontend
# matches on a stable `code` (locale-independent) rather than the Hebrew
# string. `message` stays the existing constant for transition safety — clients
# that still read a bare string fall back to it. Shape:
#   {"code": "email_unverified", "message": <Hebrew>}
_EMAIL_UNVERIFIED_CODE = "email_unverified"
_EMAIL_UNVERIFIED_DETAIL = {
    "code": _EMAIL_UNVERIFIED_CODE,
    "message": _EMAIL_UNVERIFIED_MESSAGE,
}


def require_verified_email(user: User = Depends(get_current_user)) -> User:
    if not user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_EMAIL_UNVERIFIED_DETAIL,
        )
    return user


def require_verified_producer(user: User = Depends(require_producer)) -> User:
    # MEH-1164 F5: role check first (require_producer → "Producer access
    # required"), then the email-verified gate. MEH-2246: events.py AND
    # experiences.py both submit through this gate — the MEH-1164 decision to
    # leave experiences on require_verified_email predated MEH-1749, after
    # which only a business's experience is ever publicly visible.
    if not user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_EMAIL_UNVERIFIED_DETAIL,
        )
    return user


# ---------------------------------------------------------------------------
# The refresh cookie (MEH-4467): the one place that names, writes, reads and
# deletes it. The `__Secure-` prefix (ASVS 5.0 V3.3.1) makes a browser refuse
# a cookie of this name from a plain-http page.
# ---------------------------------------------------------------------------
REFRESH_COOKIE = "__Secure-Refresh"
# LEGACY(2027-02-28, MEH-4467): people signed in before the rename hold the
# cookie under this name for up to 14 days after the release. Then the read
# below, both deletes and this constant go.
LEGACY_REFRESH_COOKIE = "refresh_token"

# Path is part of a cookie's identity: a delete with another path is a no-op.
_REFRESH_PATH = "/api/auth"


def account_under_lock(db: Session, user: User) -> User:
    """The signed-in account's row, locked until the commit and read again.

    `user` was loaded before any lock, so a second request of the same account
    would decide on what it was. populate_existing() is what re-reads it:
    without it SQLAlchemy hands back the same stale attributes. A caller that
    stores token_version must compare it with the one from before the lock."""
    locked = (
        db.query(User)
        .filter(User.id == user.id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if locked is None:  # deleted between sign-in and the lock
        raise account_gone()
    return locked


def _delete_refresh(response: Response, name: str) -> None:
    response.delete_cookie(
        name, path=_REFRESH_PATH, httponly=True, secure=True, samesite="lax"
    )


def set_refresh_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE,
        value=token,
        max_age=settings.refresh_token_expire_days * 24 * 3600,
        httponly=True,
        secure=True,
        samesite="lax",
        path=_REFRESH_PATH,
    )
    # A browser that still holds the old name must not keep a second, older
    # session next to the new one.
    _delete_refresh(response, LEGACY_REFRESH_COOKIE)


def read_refresh_cookie(request: Request) -> str | None:
    """The new name wins; the old one is read only when the new is absent."""
    return request.cookies.get(REFRESH_COOKIE) or request.cookies.get(
        LEGACY_REFRESH_COOKIE
    )


def delete_refresh_cookie(response: Response) -> None:
    _delete_refresh(response, REFRESH_COOKIE)
    _delete_refresh(response, LEGACY_REFRESH_COOKIE)


# ---------------------------------------------------------------------------
# Ending one sign-in session on the server (MEH-4467, ASVS 5.0 V7.4.1). Every
# use of a token asks `is_ended`: get_current_user above and the refresh route.
# Table: models/oauth.py EndedSession; services/retention_purge.py deletes the
# expired rows. A person's other devices are users.token_version's job.
# ---------------------------------------------------------------------------
def session_id_of(claims: dict[str, Any]) -> UUID | None:
    """The token's `sid`. LEGACY(2027-02-28, MEH-4467): None is a token from
    before sessions had an id; after this date a refresh token without one can
    be refused (the last of them expired 14 days after the release)."""
    sid = claims.get("sid")
    return UUID(sid) if sid else None


def is_ended(db: Session, claims: dict[str, Any]) -> bool:
    sid = session_id_of(claims)
    return (
        sid is not None
        and db.query(EndedSession.id).filter(EndedSession.id == sid).first() is not None
    )


def end_presented_session(request: Request, db: Session) -> None:
    """End the session whose refresh cookie this request carries, if any.

    The row outlives every token of the session: a copy may have been rotated
    after the presented one, so the count starts now, not at its own `exp`, and
    a day is added for a refresh that is running at this moment.

    A failure is reported and swallowed: she still gets signed out of her
    browser (logout), or signed in (login). Call it when the request's own
    writes are committed: it commits, and rolls back on failure.
    """
    cookie = read_refresh_cookie(request)
    claims = decode_refresh_token(cookie) if cookie else None
    sid = session_id_of(claims) if claims else None
    if sid is None:
        return
    now = utc_now()
    try:
        db.execute(
            insert(EndedSession)
            .values(
                id=sid,
                expires_at=now + timedelta(days=settings.refresh_token_expire_days + 1),
                created_at=now,
                updated_at=now,
            )
            .on_conflict_do_nothing(index_elements=["id"])
        )
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        capture_background_exception(exc, task="end_presented_session")
