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
          the owner paths read only grants with audience 'owner'.

A connection ends, with nothing for the owner to do, when: she revokes it, her
account is blocked or deleted, she changes her password or signs out of every
device (token_version), or she no longer owns the business. All of it is
checked on every call, so a stolen token dies with the cause, not an hour later.
"""

from __future__ import annotations

import base64
import hashlib
import re
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta, timezone
from typing import Any, cast
from urllib.parse import urlencode, urlsplit

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Producer, User
from app.models.oauth import OAuthGrant

# REUSES: backend/app/services/product_order_create.py:136 — sha256 hex of a token.
from app.services.product_order_create import token_hash
from app.services.oauth_clients import Client, ClientError, resolve_client
from app.utils.clock import utc_now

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


def resource_url() -> str:
    return issuer() + MCP_OWNER_PATH


def resource_metadata_url() -> str:
    # RFC 9728 §3.1: the well-known segment goes between host and path.
    return issuer() + "/.well-known/oauth-protected-resource" + MCP_OWNER_PATH


def protected_resource_metadata() -> dict[str, Any]:
    return {
        "resource": resource_url(),
        "authorization_servers": [issuer()],
        "scopes_supported": list(SCOPES),
        "bearer_methods_supported": ["header"],
        "resource_name": "Mehamakor — my business page",
    }


def authorization_server_metadata() -> dict[str, Any]:
    base = issuer()
    return {
        "issuer": base,
        "authorization_endpoint": base + "/oauth/authorize",
        "token_endpoint": base + "/api/oauth/token",
        "registration_endpoint": base + "/api/oauth/register",
        "revocation_endpoint": base + "/api/oauth/revoke",
        "scopes_supported": list(SCOPES),
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": ["none"],
        "revocation_endpoint_auth_methods_supported": ["none"],
        "code_challenge_methods_supported": ["S256"],
        "client_id_metadata_document_supported": True,
        "authorization_response_iss_parameter_supported": True,
    }


def _same_resource(value: Any) -> bool:
    """RFC 8707: a `resource` the client names must be this server."""
    if value in (None, ""):
        return True
    return isinstance(value, str) and value.rstrip("/") == resource_url()


# --- the authorize request ------------------------------------------------


@dataclass(frozen=True)
class AuthorizeRequest:
    client: Client
    redirect_uri: str
    state: str | None
    code_challenge: str
    scope: str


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


def _parse_scope(value: Any) -> str | None:
    if value in (None, ""):
        return " ".join(SCOPES)
    if not isinstance(value, str):
        return None
    asked = value.split()
    if not asked or any(s not in SCOPES for s in asked):
        return None
    return " ".join(s for s in SCOPES if s in asked)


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
    scope = _parse_scope(params.get("scope"))
    if scope is None:
        raise fail("invalid_scope", "supported scopes: " + " ".join(SCOPES))
    if not _same_resource(params.get("resource")):
        raise fail("invalid_target", "resource must be " + resource_url())
    return AuthorizeRequest(client, redirect_uri, state, challenge, scope)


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


def approve(db: Session, user: User, req: AuthorizeRequest) -> str:
    """The owner said yes: one connection per (owner, business, app) — a new
    approval replaces the old one. Returns the redirect URL with the code."""
    # Serialize approvals of one owner, so two tabs cannot leave two rows.
    db.query(User).filter(User.id == user.id).with_for_update().one()
    db.query(OAuthGrant).filter(
        OAuthGrant.user_id == user.id,
        OAuthGrant.audience == "owner",
        OAuthGrant.producer_id == user.producer_id,
        OAuthGrant.client_id == req.client.client_id,
    ).delete(synchronize_session=False)
    # The legacy Column-style User model types this as Column[UUID].
    _make_room(db, cast(uuid.UUID, user.producer_id))
    code = secrets.token_urlsafe(32)
    now = utc_now()
    db.add(
        OAuthGrant(
            user_id=user.id,
            audience="owner",
            producer_id=user.producer_id,
            client_id=req.client.client_id,
            client_name=req.client.name,
            scope=req.scope,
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


def deny_url(req: AuthorizeRequest) -> str:
    return _error_redirect(
        req.redirect_uri, req.state, "access_denied", "the business owner declined"
    )


# --- tokens ------------------------------------------------------------------


def _issue_tokens(grant: OAuthGrant) -> dict[str, Any]:
    access = ACCESS_PREFIX + secrets.token_urlsafe(32)
    refresh = REFRESH_PREFIX + secrets.token_urlsafe(32)
    now = utc_now()
    grant.access_token_hash = token_hash(access)
    grant.access_expires_at = now + ACCESS_TTL
    grant.previous_refresh_hash = grant.refresh_token_hash
    grant.refresh_token_hash = token_hash(refresh)
    grant.refresh_expires_at = now + REFRESH_TTL
    grant.refreshed_at = now
    return {
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": int(ACCESS_TTL.total_seconds()),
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
    if not _same_resource(form.get("resource")):
        raise OAuthError("invalid_target", "resource must be " + resource_url())
    if grant.code_used_at is not None:
        # RFC 6749 §4.1.2: a code used twice ends what it produced. Checked
        # only after the caller proved it holds the client and the verifier,
        # so an old callback URL alone cannot end a connection.
        db.delete(grant)
        db.commit()
        raise OAuthError("invalid_grant", "code already used")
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
    if _owner_problem(db, grant) is not None:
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


def _owner_problem(db: Session, grant: OAuthGrant) -> str | None:
    """Why this connection may no longer act for the owner, or None."""
    user = db.get(User, grant.user_id)
    if user is None or user.is_blocked:
        return "account"
    if (user.token_version or 0) != grant.token_version:
        return "signed_out"
    changed = user.password_changed_at
    if changed is not None:
        # password_changed_at is tz-aware, created_at naive UTC (utc_now).
        if (
            changed.timestamp()
            > grant.created_at.replace(tzinfo=timezone.utc).timestamp()
        ):
            return "password"
    if user.role != "producer" or user.producer_id != grant.producer_id:
        return "not_owner"
    return None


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


__all__ = [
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
