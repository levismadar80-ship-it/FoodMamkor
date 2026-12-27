"""
Module:   oauth (router)
Purpose:  The HTTP face of the OAuth 2.1 server that lets a business owner
          connect Claude or ChatGPT to her page (owner MCP):
            GET  /.well-known/oauth-protected-resource[/api/mcp/owner]  RFC 9728
            GET  /.well-known/oauth-authorization-server                RFC 8414
            POST /oauth/register      dynamic client registration (RFC 7591)
            POST /oauth/authorize/check · /approve · /deny   (our consent page)
            POST /oauth/token         code + PKCE, refresh with rotation
            POST /oauth/revoke        RFC 7009
          The site serves /.well-known/oauth-* and /api/* from here through
          the Next.js rewrites (frontend/next.config.js).
Touches:  oauth_grants through services/oauth_server.py.
Does NOT: hold any OAuth logic (services/oauth_server.py,
          services/oauth_clients.py) or answer MCP calls
          (routers/mcp_owner.py).
Related:  docs/MCP.md «The owner server» ·
          frontend/app/[locale]/oauth/authorize/ (the consent page).
History:  owner MCP chunk A (03/12/2026, refs MEH-2109).
"""

import json
import uuid
from typing import Any
from urllib.parse import parse_qsl

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import get_current_user, require_producer
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.schemas.admin_passkey import CeremonyOptions
from app.schemas.oauth import (
    AuthorizeApproveIn,
    AuthorizeCheckOut,
    AuthorizeDecisionOut,
    AuthorizeParams,
    PasskeyProof,
    ConnectionOut,
    ConnectionUpdateIn,
)
from app.services import admin_passkey, oauth_connections, oauth_refusals, oauth_server
from app.services.auth_emails import send_admin_connection_notice
from app.services.oauth_clients import ClientError, register_client, return_host
from app.services.oauth_server import OAuthError, RedirectableError
from app.utils.db_worker import run_db_worker_anyio

router = APIRouter(tags=["oauth"])

MAX_FORM_BYTES = 16 * 1024
# RFC 6749 §5.1: token answers are never cached.
_NO_STORE = {"Cache-Control": "no-store", "Pragma": "no-cache"}


def _oauth_json(body: dict[str, Any], status: int = 200) -> JSONResponse:
    return JSONResponse(body, status_code=status, headers=_NO_STORE)


async def _read_form(request: Request) -> dict[str, str]:
    raw = await request.body()
    if len(raw) > MAX_FORM_BYTES:
        raise OAuthError("invalid_request", "body too large")
    ctype = request.headers.get("content-type", "")
    if not ctype.startswith("application/x-www-form-urlencoded"):
        raise OAuthError(
            "invalid_request", "expected application/x-www-form-urlencoded"
        )
    try:
        pairs = parse_qsl(
            raw.decode("utf-8"), keep_blank_values=True, strict_parsing=False
        )
    except UnicodeDecodeError:
        raise OAuthError("invalid_request", "body is not UTF-8")
    form: dict[str, str] = {}
    for key, value in pairs:
        if key in form:
            # RFC 6749 §3.1: a parameter sent twice is an error.
            raise OAuthError("invalid_request", f"{key} sent more than once")
        form[key] = value
    return form


# --- metadata -----------------------------------------------------------------


@router.get("/.well-known/oauth-protected-resource", response_model=None)
@router.get("/.well-known/oauth-protected-resource/api/mcp/owner", response_model=None)
@limiter.limit("120/minute")
def protected_resource(request: Request) -> JSONResponse:
    return JSONResponse(oauth_server.protected_resource_metadata())


@router.get(
    "/.well-known/oauth-protected-resource/api/mcp/customer", response_model=None
)
@limiter.limit("120/minute")
def protected_resource_customer(request: Request) -> Response:
    """MEH-2109 step 2b: the customer server's metadata; 404 while it is off."""
    if not oauth_server.customer_enabled():
        return Response(status_code=404)
    return JSONResponse(oauth_server.protected_resource_metadata(oauth_server.CUSTOMER))


@router.get("/.well-known/oauth-protected-resource/api/mcp/admin", response_model=None)
@limiter.limit("120/minute")
def protected_resource_admin(request: Request) -> Response:
    """Admin MCP (10/12/2026): the admin server's metadata; 404 while it is off."""
    if not oauth_server.admin_enabled():
        return Response(status_code=404)
    return JSONResponse(oauth_server.protected_resource_metadata(oauth_server.ADMIN))


@router.get("/.well-known/oauth-authorization-server", response_model=None)
@limiter.limit("120/minute")
def authorization_server(request: Request) -> JSONResponse:
    return JSONResponse(oauth_server.authorization_server_metadata())


# --- registration -------------------------------------------------------------


@router.post("/oauth/register", response_model=None)
# Stateless (nothing is stored), so the limit guards CPU only. Generous:
# every owner's app registers from the same few vendor IPs.
@limiter.limit("300/hour")
async def oauth_register(
    request: Request, db: Session = Depends(get_db)
) -> JSONResponse:
    raw = await request.body()
    try:
        if len(raw) > MAX_FORM_BYTES:
            raise ValueError("too large")
        body = json.loads(raw)
        return _oauth_json(register_client(body), 201)
    except (ValueError, RecursionError):
        return _oauth_json(
            {"error": "invalid_client_metadata", "error_description": "invalid JSON"},
            400,
        )
    except ClientError as exc:
        if exc.error == "invalid_redirect_uri":
            # MEH-2109: an assistant we have not allowed yet — tell Sapir.
            # Sync DB work off the event loop (public route, rule-5a review).
            await run_db_worker_anyio(oauth_refusals.note_refused, db, body)
        return _oauth_json(
            {"error": exc.error, "error_description": exc.description}, 400
        )


# --- the consent page -----------------------------------------------------------


def _checked(params: AuthorizeParams) -> oauth_server.AuthorizeRequest:
    # Only the authorize request itself; the approve body's passkey proof is
    # not an OAuth parameter.
    return oauth_server.check_authorize(
        params.model_dump(include=set(AuthorizeParams.model_fields))
    )


@router.post("/oauth/authorize/check", response_model=AuthorizeCheckOut)
@limiter.limit("60/minute")
def authorize_check(request: Request, body: AuthorizeParams) -> AuthorizeCheckOut:
    """Public: the page shows the app's name before asking anyone to sign in."""
    try:
        req = _checked(body)
    except ClientError:
        return AuthorizeCheckOut(ok=False)
    except RedirectableError as exc:
        return AuthorizeCheckOut(ok=False, redirect_to=exc.url)
    return AuthorizeCheckOut(
        ok=True,
        client_name=req.client.name,
        client_host=return_host(req.redirect_uri),
        scopes=req.scope.split(),
        audience=req.audience,
    )


def _bad_request() -> HTTPException:
    return HTTPException(
        status_code=400,
        detail=api_error_detail(
            "oauth_request_invalid",
            "הבקשה לחיבור לא תקינה. כדאי להתחיל את החיבור מחדש מהעוזרת.",
        ),
    )


@router.post("/oauth/authorize/approve", response_model=AuthorizeDecisionOut)
@limiter.limit("20/hour")
def authorize_approve(
    request: Request,
    body: AuthorizeApproveIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AuthorizeDecisionOut:
    # Re-validated here: the check answer is never trusted.
    try:
        req = _checked(body)
    except (ClientError, RedirectableError):
        raise _bad_request()
    if req.audience == oauth_server.ADMIN:
        return AuthorizeDecisionOut(
            redirect_to=_approve_admin_connection(db, user, req, body.passkey)
        )
    if req.audience == oauth_server.CUSTOMER:
        # MEH-2109: any signed-in account may connect an app to her own
        # orders; what an order needs (a verified phone) is asked when one
        # is sent, not here.
        return AuthorizeDecisionOut(redirect_to=oauth_server.approve(db, user, req))
    require_producer(user)
    if user.producer_id is None:
        raise HTTPException(
            status_code=403,
            detail=api_error_detail(
                "oauth_no_business",
                "החיבור מיועד לבעלי בתי עסק, והחשבון הזה לא מחובר לאף עסק.",
            ),
        )
    return AuthorizeDecisionOut(
        redirect_to=oauth_server.approve(
            db, user, req, customer_details=body.customer_details
        )
    )


# The passkey ceremony of an admin approval has its own ticket purpose: an
# assertion made for the passkey settings page never approves a connection,
# and the reverse (Fable re-review 10/12, finding 5).
OAUTH_ADMIN_PURPOSE = "oauth_admin"


def _admin_may_connect(db: Session, user: User) -> None:
    """403 unless an admin account with a passkey enrolled."""
    if user.role != "admin":
        raise HTTPException(
            status_code=403,
            detail=api_error_detail(
                "oauth_not_admin", "החיבור הזה מיועד לחשבון מנהלת בלבד."
            ),
        )
    if not admin_passkey.requires_passkey(db, user):
        raise HTTPException(
            status_code=403,
            detail=api_error_detail(
                "oauth_admin_needs_passkey",
                "כדי לחבר עוזרת לחשבון המנהלת צריך קודם להוסיף מפתח גישה (passkey) בהגדרות האבטחה.",
            ),
        )


@router.post("/oauth/authorize/passkey-options", response_model=CeremonyOptions)
@limiter.limit("10/minute")
def authorize_passkey_options(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CeremonyOptions:
    """The passkey ceremony the consent page runs before an admin approval."""
    _admin_may_connect(db, user)
    options, ticket = admin_passkey.authentication_options(
        db, user, OAUTH_ADMIN_PURPOSE
    )
    return CeremonyOptions(ticket=ticket, options=options)


def _approve_admin_connection(
    db: Session,
    user: User,
    req: oauth_server.AuthorizeRequest,
    proof: PasskeyProof | None,
) -> str:
    """Admin MCP (10/12/2026): only an admin account that has a passkey, and
    only with a fresh assertion of one of them made on this page for this
    purpose (/oauth/authorize/passkey-options). The session alone or a
    password never connects; a recovery code does not either, except by first
    enrolling a new passkey, which signs every other session out (Fable
    reviews 10/12). A mail to the account follows every approval: a
    connection she did not make is the one she must hear about."""
    _admin_may_connect(db, user)
    refused = HTTPException(
        status_code=403,
        detail=api_error_detail(
            "oauth_admin_passkey_failed",
            "לא הצלחנו לאשר עם מפתח הגישה. כדאי לנסות שוב.",
        ),
    )
    if proof is None:
        raise refused
    try:
        ticket_user, challenge, _jti = admin_passkey.open_ticket(
            db, proof.ticket, OAUTH_ADMIN_PURPOSE
        )
        if ticket_user.id != user.id:
            raise admin_passkey.PasskeyError("other account")
        admin_passkey.authenticate(db, user, challenge, proof.credential)
    except admin_passkey.PasskeyError:
        raise refused
    redirect_to = oauth_server.approve(db, user, req)
    send_admin_connection_notice(
        str(user.email), req.client.name, test_cause=bool(user.is_test)
    )
    return redirect_to


@router.post("/oauth/authorize/deny", response_model=AuthorizeDecisionOut)
@limiter.limit("60/hour")
def authorize_deny(request: Request, body: AuthorizeParams) -> AuthorizeDecisionOut:
    try:
        req = _checked(body)
    except (ClientError, RedirectableError):
        raise _bad_request()
    return AuthorizeDecisionOut(redirect_to=oauth_server.deny_url(req))


# --- tokens -------------------------------------------------------------------------


@router.post("/oauth/token", response_model=None)
# Per IP, and all owners' refreshes share the vendor's IPs.
@limiter.limit("600/minute")
async def oauth_token(request: Request, db: Session = Depends(get_db)) -> Response:
    try:
        form = await _read_form(request)
        grant_type = form.get("grant_type")
        # MEH-4715: the grant lookup and its commit run in the thread pool,
        # off the event loop; only the body read above is awaited.
        if grant_type == "authorization_code":
            return _oauth_json(
                await run_db_worker_anyio(oauth_server.exchange_code, db, form)
            )
        if grant_type == "refresh_token":
            return _oauth_json(
                await run_db_worker_anyio(oauth_server.refresh_tokens, db, form)
            )
        raise OAuthError(
            "unsupported_grant_type", "authorization_code or refresh_token"
        )
    except OAuthError as exc:
        return _oauth_json(exc.body(), exc.status)


@router.post("/oauth/revoke", response_model=None)
@limiter.limit("30/minute")
async def oauth_revoke(request: Request, db: Session = Depends(get_db)) -> Response:
    try:
        form = await _read_form(request)
    except OAuthError as exc:
        return _oauth_json(exc.body(), exc.status)
    await run_db_worker_anyio(
        oauth_server.revoke, db, form.get("token", "")
    )  # MEH-4715
    return Response(status_code=200, headers=_NO_STORE)


def _connection_not_found() -> HTTPException:
    return HTTPException(
        status_code=404,
        detail=api_error_detail("oauth_connection_not_found", "החיבור לא נמצא"),
    )


# MEH-2109 (08/12): her connected AI apps on the settings page, and
# disconnecting one there. Session auth (the site's own token), not OAuth.
@router.get("/oauth/connections", response_model=list[ConnectionOut])
@limiter.limit("60/minute")
def list_connections(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ConnectionOut]:
    return oauth_connections.list_for_user(db, current_user)


@router.patch("/oauth/connections/{grant_id}", status_code=204, response_model=None)
@limiter.limit("30/minute")
def update_connection(
    request: Request,
    grant_id: uuid.UUID,
    body: ConnectionUpdateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """The owner's switch: may this app see customer details."""
    if not oauth_connections.set_customer_details(
        db, current_user, grant_id, body.customer_details
    ):
        raise _connection_not_found()
    return Response(status_code=204)


@router.delete("/oauth/connections/{grant_id}", status_code=204, response_model=None)
@limiter.limit("30/minute")
def disconnect(
    request: Request,
    grant_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    if not oauth_connections.revoke_for_user(db, current_user, grant_id):
        raise _connection_not_found()
    return Response(status_code=204)
