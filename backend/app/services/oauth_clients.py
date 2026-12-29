"""
Module:   oauth_clients
Purpose:  Who may ask a business owner for a connection: the AI apps (Claude,
          ChatGPT) that reach the owner MCP server. Two ways in, both from the
          MCP authorization spec (2025-11-25):
            * Client ID Metadata Document (CIMD, preferred by the spec): the
              client_id is an https URL on an allowlisted host; we read the
              JSON document there.
            * Dynamic Client Registration (RFC 7591): POST /oauth/register
              returns a client_id that carries the name and redirect URIs
              itself, signed with our secret — nothing is stored.
          Either way, every redirect URI must be one of REDIRECT_URIS.
Touches:  outbound HTTPS GET to an allowlisted CIMD host (no DB).
Does NOT: issue codes or tokens (services/oauth_server.py), or decide which
          owner may connect (the consent route).
Related:  app/routers/oauth.py (POST /oauth/register) ·
          services/oauth_server.py (resolve_client on authorize and token) ·
          docs/MCP.md «The owner server».
History:  owner MCP chunk A (03/12/2026, refs MEH-2109).

Why an allowlist and not any client: Square's remote MCP server accepts only
clients on its allowlist (developer.squareup.com/docs/mcp), and the OWASP MCP
cheat sheet lists a rogue client that phishes a consent as a top risk. A
person connects from Claude, ChatGPT, Perplexity, Gemini or Antigravity;
anything else is one line in REDIRECT_URIS, added on purpose (a refused one is
logged and put in the admin's morning digest, see note_refused).
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import re
import time
import zlib
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

import httpx

from app.config import settings

# REUSES: backend/app/services/admin_passkey.py:124 — unpadded base64url.
from app.services.admin_passkey import _b64, _unb64

# DO NOT add a localhost or a custom-scheme origin here — the MCP spec warns
# that a localhost redirect lets any program on a machine pose as the client
# (Security Considerations, CIMD). A desktop client is a separate decision.
REDIRECT_ORIGINS = frozenset(
    {
        "https://claude.ai",
        "https://claude.com",
        "https://chatgpt.com",
        "https://www.perplexity.ai",
        "https://enterprise.perplexity.ai",
        "https://oauth-redirect.googleusercontent.com",
        "https://oauth-redirect-sandbox.googleusercontent.com",
        "https://oauth-redirect-test.googleusercontent.com",
        "https://antigravity.google",
        "https://antigravity.google.com",
    }
)
# The exact callbacks each app publishes, so an open redirect or a user page
# elsewhere on those origins can never receive a code (rule-5a review), and
# the app's name, which the consent screen and the settings card show.
# Claude: claude.com/docs/connectors/building/authentication (claude.com twin
# per Zuora's list); ChatGPT: developers.openai.com/apps-sdk/build/auth;
# Perplexity: perplexity.ai/help-center «Adding Custom Remote Connectors».
# Sapir 08/12/2026: «רק את הגדולים» — Claude, ChatGPT, Perplexity, Gemini.
# Antigravity (Google; Sapir 26/12/2026): antigravity.google/docs/build-mcp-servers
# publishes one callback for the app, the IDE and the CLI (antigravity.google)
# and another for Remote Agents (antigravity.google.com). Neither is localhost.
REDIRECT_URIS: dict[str, str] = {
    "https://claude.ai/api/mcp/auth_callback": "Claude",
    "https://claude.com/api/mcp/auth_callback": "Claude",
    "https://chatgpt.com/connector_platform_oauth_redirect": "ChatGPT",
    "https://www.perplexity.ai/rest/connections/oauth_callback": "Perplexity",
    "https://enterprise.perplexity.ai/rest/connections/oauth_callback": "Perplexity",
    "https://antigravity.google/oauth-callback": "Antigravity",
    "https://antigravity.google.com/oauth/callback": "Antigravity",
}
_CHATGPT_CALLBACK_RE = re.compile(
    r"https://chatgpt\.com/connector/oauth/[A-Za-z0-9_-]{1,128}"
)
# Gemini (gemini.google.com custom connectors) registers six callbacks at
# once: Google's OAuth relay on its three hosts, paths /r/ and /a/. Google's
# own page is unreachable from here, so the shape comes from servers that
# added Gemini (github.com/kagura-ai/memory-cloud/pull/2223,
# github.com/danielvsantos/bliss/pull/225): /r/user_bound_custom-mcp-<id>.
# The relay's /r/<id> is also Google's general account-linking relay, where
# the id is any developer's project, so /r/ takes only Gemini's prefix
# (rule-5a review, Fable 08/12). An id never starts with a dot: /r/.. would
# land on the relay's root. Ids stay short so the client_id fits 1,024.
_GEMINI_ID = r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}"
_GEMINI_CALLBACK_RE = re.compile(
    r"https://oauth-redirect(-sandbox|-test)?\.googleusercontent\.com"
    rf"/(r/user_bound_custom-mcp-{_GEMINI_ID}|a/{_GEMINI_ID})"
)
CIMD_HOSTS = frozenset({"claude.ai", "claude.com", "chatgpt.com", "openai.com"})
# One exact document, not its whole host. Our metadata advertises CIMD, so
# Antigravity's app, IDE and CLI send this URL as their client_id and never
# register; Remote Agents do not use it and register (same docs page).
CIMD_URLS = frozenset({"https://antigravity.google/oauth/client-metadata.json"})

DCR_PREFIX = "mhk."
_ZIP = "z"  # payload marker: zlib-compressed JSON (08/12/2026)
# Gemini registers 6 at once (three hosts × /r/ and /a/).
MAX_REDIRECT_URIS = 10
MAX_URI_LENGTH = 512
# The schema (AuthorizeParams.client_id) and oauth_grants.client_id hold 1,024.
MAX_CLIENT_ID = 1024
MAX_NAME_LENGTH = 100
MAX_CIMD_BYTES = 16 * 1024
CIMD_TIMEOUT_S = 5.0
CIMD_CACHE_SECONDS = 3600
_CIMD_CACHE_MAX = 64
DEFAULT_CLIENT_NAME = "AI app"


class ClientError(Exception):
    """A client the authorization server refuses (RFC 6749 invalid_client /
    RFC 7591 invalid_redirect_uri / invalid_client_metadata)."""

    def __init__(self, error: str, description: str) -> None:
        super().__init__(description)
        self.error = error
        self.description = description


@dataclass(frozen=True)
class Client:
    client_id: str
    name: str
    redirect_uris: tuple[str, ...]


def redirect_allowed(uri: Any) -> bool:
    """An exact https URI on an allowlisted origin: no userinfo, no port, no
    fragment. The authorize step then compares it byte for byte."""
    if not isinstance(uri, str) or not uri or len(uri) > MAX_URI_LENGTH:
        return False
    # urlsplit drops tabs, newlines and leading spaces; refuse them first.
    if any(ord(ch) <= 0x20 or ord(ch) == 0x7F for ch in uri):
        return False
    return app_name_for(uri) is not None


def app_name_for(uri: str) -> str | None:
    """The app a callback belongs to, or None when it is not allowlisted."""
    if uri in REDIRECT_URIS:
        return REDIRECT_URIS[uri]
    if _CHATGPT_CALLBACK_RE.fullmatch(uri):
        return "ChatGPT"
    if _GEMINI_CALLBACK_RE.fullmatch(uri):
        return "Gemini"
    return None


def return_host(uri: str) -> str | None:
    """Where she returns after approving, as the consent screen names it.
    Gemini's callback is Google's relay host; she returns to Gemini."""
    if _GEMINI_CALLBACK_RE.fullmatch(uri):
        return "gemini.google.com"
    return urlsplit(uri).hostname


def _app_name(redirects: tuple[str, ...]) -> str:
    """The name shown to her comes from the callbacks, never from the
    client's own client_name: a client cannot call itself «מהמקור» or
    «Claude» while its codes go elsewhere. One client = one app."""
    names = {app_name_for(u) for u in redirects}
    if len(names) != 1 or None in names:
        raise ClientError(
            "invalid_redirect_uri", "all redirect_uris must belong to one app"
        )
    return str(names.pop())


def _clean_name(value: Any) -> str:
    if not isinstance(value, str):
        return DEFAULT_CLIENT_NAME
    name = " ".join(value.split())[:MAX_NAME_LENGTH]
    return name or DEFAULT_CLIENT_NAME


def _redirects(value: Any) -> tuple[str, ...]:
    if not isinstance(value, list) or not value or len(value) > MAX_REDIRECT_URIS:
        raise ClientError(
            "invalid_redirect_uri",
            f"redirect_uris must be a list of 1 to {MAX_REDIRECT_URIS} URIs",
        )
    if not all(redirect_allowed(u) for u in value):
        raise ClientError(
            "invalid_redirect_uri",
            "every redirect_uri must be one of the published callbacks of "
            + ", ".join(sorted(REDIRECT_ORIGINS)),
        )
    return tuple(value)


# --- Dynamic Client Registration (stateless) -------------------------------


def _sign(payload: str) -> str:
    # A purpose prefix keeps this MAC from ever matching a JWT or another
    # HMAC made with the same secret.
    mac = hmac.new(
        settings.secret_key.encode(), b"oauth-dcr:" + payload.encode(), hashlib.sha256
    )
    return _b64(mac.digest())


def register_client(body: Any) -> dict[str, Any]:
    """RFC 7591 §3.2.1 response for a public client (PKCE, no secret)."""
    if not isinstance(body, dict):
        raise ClientError("invalid_client_metadata", "expected a JSON object")
    method = body.get("token_endpoint_auth_method", "none")
    if method != "none":
        raise ClientError(
            "invalid_client_metadata", "only token_endpoint_auth_method 'none' (PKCE)"
        )
    redirects = _redirects(body.get("redirect_uris"))
    name = _app_name(redirects)
    # The client's own name stays in the signed id, as before 08/12: it keeps
    # two registrations of one app apart (two accounts, two connections) and
    # every client_id issued earlier valid. It is never shown.
    # Since 08/12 the name is a short hash and the payload is compressed, so
    # Gemini's six callbacks fit the 1,024 the grant column holds.
    own = hashlib.sha256(_clean_name(body.get("client_name")).encode()).hexdigest()[:8]
    raw = json.dumps({"n": own, "r": list(redirects)}, separators=(",", ":"))
    payload = _ZIP + _b64(zlib.compress(raw.encode(), 9))
    client_id = f"{DCR_PREFIX}{payload}.{_sign(payload)}"
    return {
        "client_id": client_id,
        "client_id_issued_at": int(time.time()),
        "client_name": name,
        "redirect_uris": list(redirects),
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    }


def _dcr_client(client_id: str) -> Client:
    try:
        payload, sig = client_id[len(DCR_PREFIX) :].split(".")
    except ValueError:
        raise ClientError("invalid_client", "unknown client_id")
    # Bytes, not str: compare_digest raises TypeError on non-ASCII str.
    if not hmac.compare_digest(sig.encode(), _sign(payload).encode()):
        raise ClientError("invalid_client", "unknown client_id")
    try:
        if payload.startswith(_ZIP):
            raw = zlib.decompressobj().decompress(
                _unb64(payload[len(_ZIP) :]), 64 * 1024
            )
        else:  # ids issued before 08/12: plain JSON
            raw = _unb64(payload)
        data = json.loads(raw)
    except (ValueError, UnicodeDecodeError, zlib.error):
        raise ClientError("invalid_client", "unknown client_id")
    if not isinstance(data, dict):
        raise ClientError("invalid_client", "unknown client_id")
    # Re-checked against today's allowlist: removing an origin ends it.
    try:
        redirects = _redirects(data.get("r"))
        name = _app_name(redirects)
    except ClientError:
        raise ClientError("invalid_client", "unknown client_id")
    return Client(client_id, name, redirects)


# --- Client ID Metadata Document ------------------------------------------

_cimd_cache: dict[str, tuple[float, Client]] = {}


def _cimd_url_allowed(url: str) -> bool:
    if url in CIMD_URLS:
        return True
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.port is not None or "@" in parts.netloc:
        return False
    host = parts.hostname or ""
    try:
        ipaddress.ip_address(host)
        return False  # an IP literal is never a CIMD host
    except ValueError:
        pass
    # The spec requires a path component; the host must be ours to trust.
    return host in CIMD_HOSTS and parts.path not in ("", "/") and not parts.fragment


def _fetch_cimd(url: str) -> dict[str, Any]:
    # SSRF: allowlisted hosts only, no redirects followed, a short timeout and
    # a size cap read from the stream, not from Content-Length.
    try:
        with httpx.stream(
            "GET",
            url,
            timeout=CIMD_TIMEOUT_S,
            follow_redirects=False,
            headers={"accept": "application/json"},
        ) as resp:
            if resp.status_code != 200:
                raise ClientError(
                    "invalid_client", "client metadata document not found"
                )
            raw = b""
            for chunk in resp.iter_bytes():
                raw += chunk
                if len(raw) > MAX_CIMD_BYTES:
                    raise ClientError(
                        "invalid_client", "client metadata document too large"
                    )
    except httpx.HTTPError:
        raise ClientError("invalid_client", "client metadata document unreachable")
    try:
        doc = json.loads(raw)
    except ValueError:
        raise ClientError("invalid_client", "client metadata document is not JSON")
    if not isinstance(doc, dict):
        raise ClientError("invalid_client", "client metadata document is not an object")
    return doc


def _cimd_client(url: str) -> Client:
    if not _cimd_url_allowed(url):
        raise ClientError("invalid_client", "client_id host is not allowed")
    cached = _cimd_cache.get(url)
    if cached and time.monotonic() - cached[0] < CIMD_CACHE_SECONDS:
        return cached[1]
    doc = _fetch_cimd(url)
    # The document must name itself, or any page could pose as a client.
    if doc.get("client_id") != url:
        raise ClientError("invalid_client", "client_id in the document does not match")
    if doc.get("token_endpoint_auth_method", "none") != "none":
        raise ClientError("invalid_client", "only public clients (PKCE) are supported")
    redirects = _redirects(doc.get("redirect_uris"))
    client = Client(url, _app_name(redirects), redirects)
    if len(_cimd_cache) >= _CIMD_CACHE_MAX:
        _cimd_cache.clear()
    _cimd_cache[url] = (time.monotonic(), client)
    return client


def resolve_client(client_id: Any) -> Client:
    """The client behind a client_id, or ClientError(invalid_client)."""
    # A DCR client_id carries its redirect URIs, compressed (Gemini's six).
    if (
        not isinstance(client_id, str)
        or not client_id
        or len(client_id) > MAX_CLIENT_ID
    ):
        raise ClientError("invalid_client", "client_id is required")
    if client_id.startswith("https://"):
        return _cimd_client(client_id)
    if client_id.startswith(DCR_PREFIX):
        return _dcr_client(client_id)
    raise ClientError("invalid_client", "unknown client_id")
