"""
Module:   public_openapi (router)
Purpose:  GET /openapi-public.json — an OpenAPI 3 description of the public,
          read-only catalog routes only, served to agents at
          https://mehamakor.co.il/openapi.json (frontend/app/openapi.json/
          route.js). Built from the committed copy of the app's schema, which
          a required test holds equal to the routes it describes.
Touches:  backend/openapi.json, the committed copy of the app's schema; no DB.
Does NOT: describe admin, owner, auth or write routes (an allowlist, not a
          denylist: a new route is private until it is named here), or
          appear in the app's own schema (include_in_schema=False, so the
          contract snapshot does not move).
Related:  frontend/public/.well-known/api-catalog · docs/MCP.md · ora.ai
          agent-readiness scan of 07/12/2026 ("No OpenAPI/Swagger
          specification found").
History:  MEH-2109 (ora score phase 1, 07/12/2026); MEH-2109 (OAuth
          scheme and scopes, 09/12/2026).
"""

from __future__ import annotations

import copy
import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from app.market import MARKET  # MEH-4443
from app.rate_limit import limiter
from app.services.oauth_server import CUSTOMER_SCOPES, SCOPES
from app.services.public_api_base import PUBLIC_API_BASE

router = APIRouter(tags=["meta"])


# GET only, no login, the same readers the pages use. Order = the order in the
# published spec. /search is left out: it can call the AI provider.
PUBLIC_GET_PATHS: tuple[str, ...] = (
    "/producers",
    "/producers/by-slug/{slug}",
    "/producers/{producer_id}/order-menu",
    "/categories",
    "/events/upcoming",
    "/experiences",
    "/group-buys",
    "/rescue/offers",
    "/producers/{slug}/recipes",
    "/producers/{slug}/recipes/{recipe_id}",
)

_SPEC_FILE = Path(__file__).resolve().parents[2] / "openapi.json"
_REF_PREFIX = "#/components/schemas/"

# MEH-2109 (ora `oauth-scopes`, 09/12): the OAuth an agent uses to act for a
# signed-in person. No route in this spec needs it (each says `security: []`);
# it describes the owner and customer MCP servers, from the scope lists the
# authorization server itself enforces.
_SCOPE_TEXT = {
    "business:read": "Read the signed-in owner's business page and orders.",
    "business:write": "Change the owner's page and orders, after she approves each change.",
    "orders:read": "Read the signed-in customer's own orders.",
    "orders:write": "Place or change the customer's own orders, after she approves.",
    "signups:write": "Sign the customer up or reserve a bag for her, after she approves.",
}


def _security_schemes() -> dict[str, Any]:
    site = PUBLIC_API_BASE.removesuffix("/api")
    return {
        "mehamakorOAuth": {
            "type": "oauth2",
            "description": (
                "OAuth 2.1 with PKCE (S256) and dynamic client registration, for "
                "the owner MCP server (" + site + "/api/mcp/owner) and the "
                "customer one ("
                + site
                + "/api/mcp/customer). Metadata: "
                + site
                + "/.well-known/oauth-authorization-server"
            ),
            "flows": {
                "authorizationCode": {
                    "authorizationUrl": site + "/oauth/authorize",
                    "tokenUrl": PUBLIC_API_BASE + "/oauth/token",
                    "refreshUrl": PUBLIC_API_BASE + "/oauth/token",
                    "scopes": {s: _SCOPE_TEXT[s] for s in (*SCOPES, *CUSTOMER_SCOPES)},
                }
            },
        }
    }


_VERSION_PARAMETER: dict[str, Any] = {
    "name": "API-Version",
    "in": "header",
    "required": False,
    "description": (
        "API version. Only 1 exists; it is also the default. Every response "
        "carries the version it was served in."
    ),
    "schema": {"type": "string", "enum": ["1"], "default": "1"},
}

_LIFECYCLE = (
    "Versioned by the API-Version header. A breaking change ships as a new "
    "version next to the old one, and the old version is announced as "
    "deprecated in this spec before it is removed. Every rate-limited "
    "response states its limit in X-RateLimit-Limit and RateLimit-Policy; a "
    "429 from the rate limiter says when to retry in Retry-After."
)


def _refs(node: Any) -> set[str]:
    """Every component schema name a node points at, directly."""
    found: set[str] = set()
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str) and ref.startswith(_REF_PREFIX):
            found.add(ref[len(_REF_PREFIX) :])
        for value in node.values():
            found |= _refs(value)
    elif isinstance(node, list):
        for value in node:
            found |= _refs(value)
    return found


def build_public_spec(full: dict[str, Any]) -> dict[str, Any]:
    """The public subset of `full`: allowlisted GETs plus the schemas they reach."""
    paths: dict[str, Any] = {}
    for path in PUBLIC_GET_PATHS:
        operation = full.get("paths", {}).get(path, {}).get("get")
        if operation is None:
            continue
        operation = copy.deepcopy(operation)
        # MEH-2109: public, said explicitly next to the declared OAuth scheme.
        operation["security"] = []
        # Handler docstrings are notes for developers, not public copy.
        operation.pop("description", None)
        # MEH-2109 (Ora scan 10/12): header versioning. Only "1" exists; the
        # server answers it whether or not the header is sent.
        operation.setdefault("parameters", []).append(_VERSION_PARAMETER)
        paths[path] = {"get": operation}

    all_schemas = full.get("components", {}).get("schemas", {})
    wanted: set[str] = set()
    queue = list(_refs(paths))
    while queue:
        name = queue.pop()
        if name in wanted or name not in all_schemas:
            continue
        wanted.add(name)
        queue.extend(_refs(all_schemas[name]))

    return {
        "openapi": full.get("openapi", "3.1.0"),
        "info": {
            "title": "Mehamakor public API",
            "version": "1.0.0",
            "description": (
                "Read-only catalog of approved local food businesses in Israel: "
                "businesses, order menus, categories, events, experiences, group "
                "buys, rescue bags and recipes. No login. Text is Hebrew. For AI "
                "assistants the same data is an MCP server at "
                f"https://{MARKET.site_domain}/api/mcp."
            ),
            "contact": {"url": f"https://{MARKET.site_domain}/mcp"},
            "x-api-lifecycle": _LIFECYCLE,
        },
        "servers": [{"url": PUBLIC_API_BASE}],
        "externalDocs": {"url": f"https://{MARKET.site_domain}/llms.txt"},
        "paths": paths,
        "components": {
            "schemas": {name: all_schemas[name] for name in sorted(wanted)},
            "securitySchemes": _security_schemes(),
        },
    }


@lru_cache(maxsize=1)
def _public_spec() -> dict[str, Any]:
    """Built from the committed spec, which a required test holds equal to the
    app's own (tests/test_openapi_contract_snapshot.py).

    DO NOT call `app.openapi()` here: it takes seconds of CPU the first time,
    and the site's build asks for this right after a deploy, so every other
    request waited behind it (MEH-4467: 24.5 s on 02/01/2027)."""
    return build_public_spec(json.loads(_SPEC_FILE.read_text("utf-8")))


@router.get("/openapi-public.json", include_in_schema=False)
# REUSES: backend/app/routers/mcp.py:33 — per-IP limit on a public read.
@limiter.limit("60/minute")
def public_openapi(request: Request) -> JSONResponse:
    """The public spec."""
    return JSONResponse(
        _public_spec(), headers={"Cache-Control": "public, max-age=3600"}
    )
