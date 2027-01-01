"""
Module:   oauth_server
Purpose:  The OAuth 2.1 authorization server behind the owner MCP server, as
          the MCP authorization spec (2025-11-25) asks: the two metadata
          documents (RFC 9728, RFC 8414), the authorize request check and the
          owner's approval, the code exchange with PKCE (S256 only), refresh
          with rotation, revocation (RFC 7009), and the check of an access
          token on every MCP call.
Touches:  DB table oauth_grants (the only writer); reads users and producers.
Does NOT: register clients or fetch client metadata (services/oauth_clients.py),
          parse HTTP (routers/oauth.py, routers/mcp_owner.py), or run any tool
          (services/mcp_owner_tools.py).
Related:  app/models/oauth.py · app/services/share_links.py:52 (the same
          stored-hash pattern) · app/auth.py:353-384 (the password-change and
          token_version checks this mirrors for a connection) · docs/MCP.md.
History:  owner MCP chunk A (03/12/2026, refs MEH-2109); step 2a (04/12/2026):
          the owner paths read only grants with audience 'owner'; customer
          audience (step 2b, 04/12/2026): one server, two resources. The
          `resource` a client names decides who the connection is for.

A connection ends, with nothing for the owner to do, when: she revokes it, her
account is blocked or deleted, she changes her password or signs out of every
device (token_version), or she no longer owns the business. All of it is
checked on every call, so a stolen token dies with the cause, not an hour later.
"""

from __future__ import annotations

import base64
import os
import hashlib
import re
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, cast
from urllib.parse import urlencode, urlsplit

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Producer, User
from app.models.oauth import OAuthGrant

# REUSES: backend/app/services/product_order_create.py:136 — sha256 hex of a token.
from app.services.one_time_secret import token_hash
from app.services.oauth_clients import Client, ClientError, resolve_client
from app.utils.clock import utc_now
from app.models.utc_datetime import as_utc

SCOPES = ("business:read", "business:write")
ACCESS_TTL = timedelta(hours=1)
REFRESH_TTL = timedelta(days=30)
CODE_TTL = timedelta(minutes=5)
# Two refreshes racing with the same token: the loser gets invalid_grant, and
# only a replay after this window is treated as theft (ends the connection).
REFRESH_REPLAY_GRACE = timedelta(seconds=60)
LAST_USED_THROTTLE = timedelta(minutes=5)
# Connected apps per business; the least recently used goes past it.
MAX_CONNECTIONS = 10
ACCESS_PREFIX = "mhk_at_"
REFRESH_PREFIX = "mhk_rt_"
_VERIFIER_RE = re.compile(r"^[A-Za-z0-9\-._~]{43,128}$")
_CHALLENGE_RE = re.compile(r"^[A-Za-z0-9\-_]{43}$")
MCP_OWNER_PATH = "/api/mcp/owner"

# MEH-2109 step 2b: the customer server (/api/mcp/customer). A customer grant
# names no business and opens only her own orders.
OWNER = "owner"
CUSTOMER = "customer"
CUSTOMER_SCOPES = ("orders:read", "orders:write", "signups:write")
MCP_CUSTOMER_PATH = "/api/mcp/customer"
MAX_CUSTOMER_CONNECTIONS = 10
# Admin server (10/12/2026): Sapir's admin account. Shorter tokens than the
# owner's: an admin connection is worth more to a thief.
ADMIN = "admin"
# admin:write joins in chunk 3, with the confirm-on-the-site step; until then
# an admin connection can only read (Fable review 10/12, finding 6).
ADMIN_SCOPES = ("admin:read", "admin:write")  # write: chunk 3a, drafts and leads only
MCP_ADMIN_PATH = "/api/mcp/admin"
MAX_ADMIN_CONNECTIONS = 2
ADMIN_ACCESS_TTL = timedelta(minutes=15)
ADMIN_REFRESH_TTL = timedelta(days=7)
_PATHS = {OWNER: MCP_OWNER_PATH, CUSTOMER: MCP_CUSTOMER_PATH, ADMIN: MCP_ADMIN_PATH}
_RESOURCE_NAMES = {
    OWNER: "Mehamakor: my business page",
    CUSTOMER: "Mehamakor: my orders",
    ADMIN: "Mehamakor: admin",
}
_TRUTHY = {"1", "true", "yes", "on"}


def customer_enabled() -> bool:
    """The customer server's own switch (env MCP_CUSTOMER_ENABLED, off unless
    set). Off: no customer connection can start, and existing customer tokens
    answer 401. Separate from PRODUCT_ORDERS_ENABLED on purpose (review.md)."""
    return os.getenv("MCP_CUSTOMER_ENABLED", "").strip().lower() in _TRUTHY


def admin_enabled() -> bool:
    """The admin server's own switch (env MCP_ADMIN_ENABLED, off unless set).
    Off: no admin connection can start, existing admin tokens answer 401 and
    refresh fails, so turning it off ends every admin connection at once."""
    return os.getenv("MCP_ADMIN_ENABLED", "").strip().lower() in _TRUTHY


def end_admin_connections_if_off(db: Session) -> int:
    """While the switch is off, delete every admin grant, so turning it on
    again never brings an old connection back (Fable review 10/12, finding
    1). Called at boot (startup.py: a change of MCP_ADMIN_ENABLED redeploys)
    and by every refused admin request. Returns how many it ended."""
    if admin_enabled():
        return 0
    ended = (
        db.query(OAuthGrant)
        .filter(OAuthGrant.audience == ADMIN)
        .delete(synchronize_session=False)
    )
    if ended:
        db.commit()
    return int(ended)


def scopes_for(audience: str) -> tuple[str, ...]:
    if audience == ADMIN:
        return ADMIN_SCOPES
    return CUSTOMER_SCOPES if audience == CUSTOMER else SCOPES


class OAuthError(Exception):
    """An RFC 6749 §5.2 error answer: {"error", "error_description"}."""

    def __init__(self, error: str, description: str, status: int = 400) -> None:
        super().__init__(description)
        self.error = error
        self.description = description
        self.status = status

    def body(self) -> dict[str, str]:
        return {"error": self.error, "error_description": self.description}


# --- addresses and metadata -------------------------------------------------


def issuer() -> str:
    """The public site origin; /api is the Next.js rewrite to this backend."""
    return settings.frontend_url.rstrip("/")


def resource_url(audience: str = OWNER) -> str:
    return issuer() + _PATHS[audience]


def resource_metadata_url(audience: str = OWNER) -> str:
    # RFC 9728 §3.1: the well-known segment goes between host and path.
    return issuer() + "/.well-known/oauth-protected-resource" + _PATHS[audience]


def protected_resource_metadata(audience: str = OWNER) -> dict[str, Any]:
    return {
        "resource": resource_url(audience),
        "authorization_servers": [issuer()],
        "scopes_supported": list(scopes_for(audience)),
        "bearer_methods_supported": ["header"],
        "resource_name": _RESOURCE_NAMES[audience],
    }


def authorization_server_metadata() -> dict[str, Any]:
    base = issuer()
    return {
        "issuer": base,
        "authorization_endpoint": base + "/oauth/authorize",
        "token_endpoint": base + "/api/oauth/token",
        "registration_endpoint": base + "/api/oauth/register",
        "revocation_endpoint": base + "/api/oauth/revoke",
        "scopes_supported": list(SCOPES)
        + (list(CUSTOMER_SCOPES) if customer_enabled() else [])
        + (list(ADMIN_SCOPES) if admin_enabled() else []),
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": ["none"],
        "revocation_endpoint_auth_methods_supported": ["none"],
        "code_challenge_methods_supported": ["S256"],
        "client_id_metadata_document_supported": True,
        "authorization_response_iss_parameter_supported": True,
    }


def _same_resource(value: Any, audience: str = OWNER) -> bool:
    """RFC 8707: a `resource` the client names must be this server. No
    resource at all is read as the owner server, as before step 2b."""
    if value in (None, ""):
        return audience == OWNER
    return isinstance(value, str) and value.rstrip("/") == resource_url(audience)


def _audience_of(value: Any) -> str | None:
    """Which server an authorize request is for, from its `resource`."""
    if _same_resource(value, OWNER):
        return OWNER
    if customer_enabled() and _same_resource(value, CUSTOMER):
        return CUSTOMER
    if admin_enabled() and _same_resource(value, ADMIN):
        return ADMIN
    return None


# --- the authorize request ------------------------------------------------


@dataclass(frozen=True)
class AuthorizeRequest:
    client: Client
    redirect_uri: str
    state: str | None
    code_challenge: str
    scope: str
    audience: str = OWNER


def _error_redirect(redirect_uri: str, state: str | None, error: str, desc: str) -> str:
    query = {"error": error, "error_description": desc, "iss": issuer()}
    if state:
        query["state"] = state
    return _append_query(redirect_uri, query)


def _append_query(uri: str, query: dict[str, str]) -> str:
    sep = "&" if urlsplit(uri).query else "?"
    return uri + sep + urlencode(query)


class RedirectableError(Exception):
    """An authorize error that goes back to the client's (verified) redirect
    URI — RFC 6749 §4.1.2.1. Anything earlier is shown on our page instead,
    never redirected (an unverified redirect_uri is an open redirect)."""

    def __init__(self, url: str) -> None:
        super().__init__(url)
        self.url = url


def _parse_scope(value: Any, audience: str = OWNER) -> str | None:
    allowed = scopes_for(audience)
    if value in (None, ""):
        return " ".join(allowed)
    if not isinstance(value, str):
        return None
    asked = value.split()
    if not asked or any(s not in allowed for s in asked):
        return None
    return " ".join(s for s in allowed if s in asked)


def check_authorize(params: dict[str, Any]) -> AuthorizeRequest:
    """Validate an authorize request. ClientError: show it on our page.
    RedirectableError: send the browser back to the client with an error."""
    client = resolve_client(params.get("client_id"))
    redirect_uri = params.get("redirect_uri")
    if redirect_uri not in client.redirect_uris:
        raise ClientError(
            "invalid_request", "redirect_uri is not registered for this client"
        )
    state = params.get("state") if isinstance(params.get("state"), str) else None

    def fail(error: str, desc: str) -> RedirectableError:
        return RedirectableError(_error_redirect(redirect_uri, state, error, desc))

    if params.get("response_type") != "code":
        raise fail("unsupported_response_type", "only response_type=code")
    challenge = params.get("code_challenge")
    if params.get("code_challenge_method") != "S256" or not isinstance(challenge, str):
        raise fail(
            "invalid_request", "PKCE with code_challenge_method=S256 is required"
        )
    if not _CHALLENGE_RE.match(challenge):
        raise fail("invalid_request", "code_challenge is not a S256 challenge")
    audience = _audience_of(params.get("resource"))
    if audience is None:
        raise fail("invalid_target", "resource must be " + resource_url())
    scope = _parse_scope(params.get("scope"), audience)
    if scope is None:
        raise fail(
            "invalid_scope", "supported scopes: " + " ".join(scopes_for(audience))
        )
    return AuthorizeRequest(client, redirect_uri, state, challenge, scope, audience)


def _make_room(db: Session, producer_id: uuid.UUID) -> None:
    """At most MAX_CONNECTIONS per business: the least recently used goes.
    A DCR client_id is self-minted, so the number of apps is not bounded by
    the allowlist alone (rule-5a review)."""
    grants = (
        db.query(OAuthGrant)
        .filter(OAuthGrant.producer_id == producer_id, OAuthGrant.audience == "owner")
        .order_by(func.coalesce(OAuthGrant.last_used_at, OAuthGrant.created_at).desc())
        .all()
    )
    for grant in grants[MAX_CONNECTIONS - 1 :]:
        db.delete(grant)


def _make_customer_room(db: Session, user_id: uuid.UUID) -> None:
    """At most MAX_CUSTOMER_CONNECTIONS per customer, least recently used out."""
    grants = (
        db.query(OAuthGrant)
        .filter(OAuthGrant.user_id == user_id, OAuthGrant.audience == CUSTOMER)
        .order_by(func.coalesce(OAuthGrant.last_used_at, OAuthGrant.created_at).desc())
        .all()
    )
    for grant in grants[MAX_CUSTOMER_CONNECTIONS - 1 :]:
        db.delete(grant)


def _approve_customer(db: Session, user: User, req: AuthorizeRequest) -> str:
    """A customer said yes: one connection per (customer, app)."""
    db.query(OAuthGrant).filter(
        OAuthGrant.user_id == user.id,
        OAuthGrant.audience == CUSTOMER,
        OAuthGrant.client_id == req.client.client_id,
    ).delete(synchronize_session=False)
    _make_customer_room(db, cast(uuid.UUID, user.id))
    return _add_grant(db, user, req, producer_id=None)


def _approve_admin(db: Session, user: User, req: AuthorizeRequest) -> str:
    """The admin said yes: one connection per (admin, app), and at most
    MAX_ADMIN_CONNECTIONS in all, least recently used out. The caller
    (routers/oauth.py) already checked the role and the passkey."""
    db.query(OAuthGrant).filter(
        OAuthGrant.user_id == user.id,
        OAuthGrant.audience == ADMIN,
        OAuthGrant.client_id == req.client.client_id,
    ).delete(synchronize_session=False)
    grants = (
        db.query(OAuthGrant)
        .filter(OAuthGrant.user_id == user.id, OAuthGrant.audience == ADMIN)
        .order_by(func.coalesce(OAuthGrant.last_used_at, OAuthGrant.created_at).desc())
        .all()
    )
    for grant in grants[MAX_ADMIN_CONNECTIONS - 1 :]:
        db.delete(grant)
    return _add_grant(db, user, req, producer_id=None)


def _add_grant(
    db: Session,
    user: User,
    req: AuthorizeRequest,
    producer_id: Any,
    customer_details: bool = False,
) -> str:
    code = secrets.token_urlsafe(32)
    now = utc_now()
    db.add(
        OAuthGrant(
            user_id=user.id,
            audience=req.audience,
            producer_id=producer_id,
            client_id=req.client.client_id,
            client_name=req.client.name,
            scope=req.scope,
            customer_details_since=now if customer_details else None,
            token_version=user.token_version or 0,
            created_at=now,
            code_hash=token_hash(code),
            code_expires_at=now + CODE_TTL,
            code_challenge=req.code_challenge,
            redirect_uri=req.redirect_uri,
        )
    )
    db.commit()
    query = {"code": code, "iss": issuer()}
    if req.state:
        query["state"] = req.state
    return _append_query(req.redirect_uri, query)


def approve(
    db: Session, user: User, req: AuthorizeRequest, customer_details: bool = False
) -> str:
    """The user said yes: one connection per (owner, business, app), or per
    (customer, app) — a new approval replaces the old one. Returns the
    redirect URL with the code. customer_details: the owner ticked «customer
    details» on the consent page; nothing for the other audiences."""
    # Imported here: like admin_passkey below, app.auth is not
    # pulled in at import time.
    from app.auth import account_gone

    # Serialize approvals of one user, so two tabs cannot leave two rows. Only
    # the lock: reading the account again here would stamp the connection with
    # a token_version this session never had, and a session revoked while it
    # waited for the lock would leave a connection that outlives it.
    if not db.query(User.id).filter(User.id == user.id).with_for_update().first():
        raise account_gone()
    if req.audience == CUSTOMER:
        return _approve_customer(db, user, req)
    if req.audience == ADMIN:
        return _approve_admin(db, user, req)
    db.query(OAuthGrant).filter(
        OAuthGrant.user_id == user.id,
        OAuthGrant.audience == "owner",
        OAuthGrant.producer_id == user.producer_id,
        OAuthGrant.client_id == req.client.client_id,
    ).delete(synchronize_session=False)
    # The legacy Column-style User model types this as Column[UUID].
    _make_room(db, cast(uuid.UUID, user.producer_id))
    return _add_grant(
        db,
        user,
        req,
        producer_id=user.producer_id,
        customer_details=customer_details,
    )


def deny_url(req: AuthorizeRequest) -> str:
    return _error_redirect(
        req.redirect_uri, req.state, "access_denied", "the business owner declined"
    )


# --- tokens ------------------------------------------------------------------


def _issue_tokens(grant: OAuthGrant) -> dict[str, Any]:
    access = ACCESS_PREFIX + secrets.token_urlsafe(32)
    refresh = REFRESH_PREFIX + secrets.token_urlsafe(32)
    now = utc_now()
    admin = grant.audience == ADMIN
    access_ttl = ADMIN_ACCESS_TTL if admin else ACCESS_TTL
    grant.access_token_hash = token_hash(access)
    grant.access_expires_at = now + access_ttl
    grant.previous_refresh_hash = grant.refresh_token_hash
    grant.refresh_token_hash = token_hash(refresh)
    # An admin refresh token never outlives the first approval by more than
    # ADMIN_REFRESH_TTL: rotation does not stretch it, so she approves again
    # (with her passkey) at least once a week.
    if admin and grant.refresh_expires_at is not None:
        grant.refresh_expires_at = min(
            grant.refresh_expires_at, now + ADMIN_REFRESH_TTL
        )
    else:
        grant.refresh_expires_at = now + (ADMIN_REFRESH_TTL if admin else REFRESH_TTL)
    grant.refreshed_at = now
    return {
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": int(access_ttl.total_seconds()),
        "refresh_token": refresh,
        "scope": grant.scope,
    }


def _verify_pkce(verifier: Any, challenge: str | None) -> bool:
    if (
        not isinstance(verifier, str)
        or not _VERIFIER_RE.match(verifier)
        or not challenge
    ):
        return False
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    computed = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return secrets.compare_digest(computed, challenge)


def exchange_code(db: Session, form: dict[str, str]) -> dict[str, Any]:
    code = form.get("code") or ""
    grant = (
        db.query(OAuthGrant)
        .filter(OAuthGrant.code_hash == token_hash(code))
        .with_for_update()  # two exchanges of one code run one after the other
        .first()
        if code
        else None
    )
    if grant is None:
        raise OAuthError("invalid_grant", "unknown or expired code")
    if grant.code_expires_at is None or grant.code_expires_at < utc_now():
        raise OAuthError("invalid_grant", "unknown or expired code")
    if form.get("client_id") != grant.client_id:
        raise OAuthError("invalid_grant", "code was issued to another client")
    if form.get("redirect_uri") != grant.redirect_uri:
        raise OAuthError("invalid_grant", "redirect_uri does not match")
    if not _verify_pkce(form.get("code_verifier"), grant.code_challenge):
        raise OAuthError("invalid_grant", "PKCE verification failed")
    # The grant already knows its server; a client that omits `resource`
    # at this step is not refused, one that names another server is.
    resource = form.get("resource")
    if resource not in (None, "") and not _same_resource(resource, grant.audience):
        raise OAuthError(
            "invalid_target", "resource must be " + resource_url(grant.audience)
        )
    if grant.code_used_at is not None:
        # RFC 6749 §4.1.2: a code used twice ends what it produced. Checked
        # only after the caller proved it holds the client and the verifier,
        # so an old callback URL alone cannot end a connection.
        db.delete(grant)
        db.commit()
        raise OAuthError("invalid_grant", "code already used")
    if _grant_problem(db, grant) is not None:
        # MEH-2109 step 2b review: what ends a connection also ends one that
        # was approved but not yet exchanged (blocked, signed out, the
        # customer switch turned off in between).
        db.delete(grant)
        db.commit()
        raise OAuthError("invalid_grant", "the connection has ended")
    grant.code_used_at = utc_now()
    tokens = _issue_tokens(grant)
    db.commit()
    return tokens


def refresh_tokens(db: Session, form: dict[str, str]) -> dict[str, Any]:
    token = form.get("refresh_token") or ""
    if not token.startswith(REFRESH_PREFIX):
        raise OAuthError("invalid_grant", "unknown refresh token")
    hashed = token_hash(token)
    grant = (
        db.query(OAuthGrant)
        .filter(OAuthGrant.refresh_token_hash == hashed)
        .with_for_update()
        .first()
    )
    if grant is None:
        replayed = (
            db.query(OAuthGrant)
            .filter(OAuthGrant.previous_refresh_hash == hashed)
            .first()
        )
        if replayed is not None and (
            replayed.refreshed_at is None
            or utc_now() - replayed.refreshed_at > REFRESH_REPLAY_GRACE
        ):
            # OAuth 2.1 §4.3.1: a rotated refresh token used again = stolen.
            db.delete(replayed)
            db.commit()
        raise OAuthError("invalid_grant", "unknown refresh token")
    if form.get("client_id") != grant.client_id:
        raise OAuthError("invalid_grant", "refresh token was issued to another client")
    if grant.refresh_expires_at is None or grant.refresh_expires_at < utc_now():
        raise OAuthError("invalid_grant", "refresh token expired")
    if _grant_problem(db, grant) is not None:
        db.delete(grant)
        db.commit()
        raise OAuthError("invalid_grant", "the connection has ended")
    tokens = _issue_tokens(grant)
    db.commit()
    return tokens


def revoke(db: Session, token: str) -> None:
    """RFC 7009: revoking either token ends the connection. Unknown tokens
    are not an error (§2.2)."""
    if not token:
        return
    hashed = token_hash(token)
    grant = (
        db.query(OAuthGrant)
        .filter(
            (OAuthGrant.access_token_hash == hashed)
            | (OAuthGrant.refresh_token_hash == hashed)
        )
        .first()
    )
    if grant is not None:
        db.delete(grant)
        db.commit()


# --- the check on every MCP call ---------------------------------------------


@dataclass(frozen=True)
class OwnerSession:
    grant: OAuthGrant
    user: User
    producer: Producer

    def has_scope(self, scope: str) -> bool:
        return scope in (self.grant.scope or "").split()

    @property
    def customer_details_hidden(self) -> str | None:
        """What stands in place of a customer's name and words, or None when
        the owner lets this app see them. Read from the row on every call, so
        switching it off works at once."""
        # Imported here: mcp_customer_details reaches the tool modules.
        from app.services.mcp_customer_details import switched_off_text

        if self.grant.customer_details_since is not None:
            return None
        return switched_off_text()


def _user_problem(db: Session, grant: OAuthGrant) -> str | None:
    """Why this connection may no longer act for its user, or None: what
    ends any connection, owner or customer."""
    user = db.get(User, grant.user_id)
    if user is None or user.is_blocked:
        return "account"
    if (user.token_version or 0) != grant.token_version:
        return "signed_out"
    changed = user.password_changed_at
    if changed is not None:
        # password_changed_at is tz-aware, created_at naive UTC (utc_now).
        if changed.timestamp() > as_utc(grant.created_at).timestamp():
            return "password"
    return None


def _owner_problem(db: Session, grant: OAuthGrant) -> str | None:
    """Why this connection may no longer act for the owner, or None."""
    problem = _user_problem(db, grant)
    if problem is not None:
        return problem
    user = db.get(User, grant.user_id)
    if user is None or user.role != "producer" or user.producer_id != grant.producer_id:
        return "not_owner"
    return None


def _admin_problem(db: Session, grant: OAuthGrant) -> str | None:
    """Why this connection may no longer act as the admin, or None: the
    switch is off, the account is no longer an admin, or it has no passkey
    any more (removing her passkeys ends every admin connection)."""
    if not admin_enabled():
        return "switched_off"
    problem = _user_problem(db, grant)
    if problem is not None:
        return problem
    user = db.get(User, grant.user_id)
    if user is None or user.role != "admin":
        return "not_admin"
    # Imported here: admin_passkey imports app.auth, which this module must
    # not pull in at import time.
    from app.services.admin_passkey import requires_passkey

    if not requires_passkey(db, user):
        return "no_passkey"
    return None


def _grant_problem(db: Session, grant: OAuthGrant) -> str | None:
    if grant.audience == ADMIN:
        return _admin_problem(db, grant)
    if grant.audience == CUSTOMER:
        if not customer_enabled():
            return "switched_off"
        return _user_problem(db, grant)
    return _owner_problem(db, grant)


def owner_session_for_token(db: Session, token: str | None) -> OwnerSession | None:
    """The owner session behind a bearer token, or None (→ 401)."""
    if not token or not token.startswith(ACCESS_PREFIX):
        return None
    grant = (
        db.query(OAuthGrant)
        .filter(
            OAuthGrant.access_token_hash == token_hash(token),
            # MEH-2109: a customer's token never opens the owner server, even
            # when she owns a business too (test_meh2109_customer_grant_schema).
            OAuthGrant.audience == "owner",
        )
        .first()
    )
    now = utc_now()
    if (
        grant is None
        or grant.access_expires_at is None
        or grant.access_expires_at < now
    ):
        return None
    if _owner_problem(db, grant) is not None:
        db.delete(grant)
        db.commit()
        return None
    producer = db.get(Producer, grant.producer_id)
    user = db.get(User, grant.user_id)
    if producer is None or user is None:
        return None
    if grant.last_used_at is None or now - grant.last_used_at > LAST_USED_THROTTLE:
        grant.last_used_at = now
        db.commit()
    return OwnerSession(grant, user, producer)


@dataclass(frozen=True)
class CustomerSession:
    grant: OAuthGrant
    user: User

    def has_scope(self, scope: str) -> bool:
        return scope in (self.grant.scope or "").split()


def customer_session_for_token(
    db: Session, token: str | None
) -> CustomerSession | None:
    """The customer session behind a bearer token, or None (→ 401). Only a
    customer grant: an owner's token never opens her orders as a buyer."""
    if not customer_enabled() or not token or not token.startswith(ACCESS_PREFIX):
        return None
    grant = (
        db.query(OAuthGrant)
        .filter(
            OAuthGrant.access_token_hash == token_hash(token),
            OAuthGrant.audience == CUSTOMER,
        )
        .first()
    )
    now = utc_now()
    if (
        grant is None
        or grant.access_expires_at is None
        or grant.access_expires_at < now
    ):
        return None
    if _user_problem(db, grant) is not None:
        db.delete(grant)
        db.commit()
        return None
    user = db.get(User, grant.user_id)
    if user is None:
        return None
    if grant.last_used_at is None or now - grant.last_used_at > LAST_USED_THROTTLE:
        grant.last_used_at = now
        db.commit()
    return CustomerSession(grant, user)


@dataclass(frozen=True)
class AdminSession:
    grant: OAuthGrant
    user: User

    def has_scope(self, scope: str) -> bool:
        return scope in (self.grant.scope or "").split()


def admin_session_for_token(db: Session, token: str | None) -> AdminSession | None:
    """The admin session behind a bearer token, or None (→ 401). Only an
    admin grant: an owner's or a customer's token never opens it, even on an
    admin's own account."""
    if not admin_enabled():
        end_admin_connections_if_off(db)
        return None
    if not token or not token.startswith(ACCESS_PREFIX):
        return None
    grant = (
        db.query(OAuthGrant)
        .filter(
            OAuthGrant.access_token_hash == token_hash(token),
            OAuthGrant.audience == ADMIN,
        )
        .first()
    )
    now = utc_now()
    if (
        grant is None
        or grant.access_expires_at is None
        or grant.access_expires_at < now
    ):
        return None
    if _admin_problem(db, grant) is not None:
        db.delete(grant)
        db.commit()
        return None
    user = db.get(User, grant.user_id)
    if user is None:
        return None
    if grant.last_used_at is None or now - grant.last_used_at > LAST_USED_THROTTLE:
        grant.last_used_at = now
        db.commit()
    return AdminSession(grant, user)


__all__ = [
    "ADMIN",
    "ADMIN_SCOPES",
    "end_admin_connections_if_off",
    "AdminSession",
    "admin_enabled",
    "admin_session_for_token",
    "CUSTOMER",
    "CUSTOMER_SCOPES",
    "CustomerSession",
    "OWNER",
    "customer_enabled",
    "customer_session_for_token",
    "scopes_for",
    "SCOPES",
    "AuthorizeRequest",
    "ClientError",
    "OAuthError",
    "OwnerSession",
    "RedirectableError",
    "approve",
    "owner_session_for_token",
    "authorization_server_metadata",
    "check_authorize",
    "deny_url",
    "exchange_code",
    "protected_resource_metadata",
    "refresh_tokens",
    "resource_metadata_url",
    "revoke",
]
