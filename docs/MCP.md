# The public MCP server

Mehamakor answers AI assistants directly: an assistant that speaks the
[Model Context Protocol](https://modelcontextprotocol.io/) can search the
approved businesses and read one business, and every answer carries the page
URL on mehamakor.co.il. Read-only, no login, no personal data beyond what the
business page already shows. Card: MEH-2109.

## Connecting

| | |
|---|---|
| URL | `https://mehamakor.co.il/api/mcp` |
| Transport | Streamable HTTP, stateless; every answer is plain JSON (no SSE stream) |
| Auth | none |
| Protocol versions | `2025-11-25` (default), `2025-06-18`, `2025-03-26` |
| Limit | 60 requests a minute per IP (one tool call = one request) |

- **Claude (claude.ai / Claude Desktop):** Settings → Connectors → Add custom
  connector → the URL above.
- **ChatGPT:** Settings → Connectors (developer mode) → the URL above.
- **Any MCP client:** a `streamable-http` server with the URL above.

## Tools

| Tool | Arguments | Returns |
|---|---|---|
| `search_businesses` | `query`, `category`, `city`, `region` (Hebrew region word, e.g. «הצפון»), `kosher`, `delivery_day` (Hebrew weekday), `limit` (≤ 20) — all optional | `total`, `results[]` (name, slug, **url**, city, description, categories, kashrut certificates, delivers / pickup / on site, rating, verification) |
| `get_business` | `slug` | the same summary plus opening hours, delivery areas, contact links (phone, website, Instagram — what the page shows), up to 30 products with price and allergens |
| `list_categories` | — | every category's name and slug |

An argument the caller can fix (an unknown category, a weekday not in the
Hebrew list, an unknown slug) comes back as a tool result with `isError: true`
and a sentence the model can act on, per the spec. So is an argument the tool does not know (it is refused, never silently
dropped). A protocol mistake (unknown method or tool, malformed JSON, a body
over 64 KB, a batch) is a JSON-RPC error. A notification or a client's response
gets `202` with no body.

**Browser clients are not supported.** The route sends no CORS headers, so an
MCP client that runs inside a web page on another origin is refused by the
browser. Server-side connectors (claude.ai, ChatGPT, desktop clients) are not
affected. Opening CORS is a separate decision, with its own card.

## Example

```bash
curl -s https://mehamakor.co.il/api/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call",
       "params":{"name":"search_businesses","arguments":{"query":"גבינות","city":"חיפה"}}}'
```

## What it shows, and what it never shows

- Only live businesses: `producer_listing.is_business()` (approved, a business
  and not an organizer, not a test row). `get_business` checks a loaded row with
  `is_business_row()`, because the page's by-slug lookup serves a test row.
- The same readers as the site (`build_producers_query`,
  `producer_by_slug_or_raise`, `detail_payload`), so the server can never show
  more than the page does. A search is logged like a site search.
- No write of any kind. Writes live on the owner server below, behind OAuth.

## Code

| File | What |
|---|---|
| `backend/app/routers/mcp.py` | `POST /mcp` (+ `GET` → 405), rate limit |
| `backend/app/services/mcp_protocol.py` | JSON-RPC: initialize, ping, tools/list, tools/call; tool schemas |
| `backend/app/services/mcp_directory.py` | the three tools |
| `tests/test_meh2109_mcp_server.py` | behaviour over the real route |

**Why not the official `mcp` SDK.** Its HTTP app needs its own lifespan task
group, which means editing `main.py` (a central component), and it cannot carry
slowapi's per-route limit. The stateless JSON subset of the transport that the
spec allows fits in one small module. If the server ever needs sessions,
streaming or MCP Apps, switch to the SDK then.

## In the browser (WebMCP) and discovery

- **WebMCP.** Every page registers one tool, `search_businesses`, on
  `document.modelContext` (or the early-preview `navigator.modelContext`), so
  an agent running in the visitor's browser can search without scraping. It
  calls this server (`/api/mcp`) and returns the server's JSON text (Chrome's
  documented return is a string); a tool error throws.
  A browser without WebMCP does nothing. Code:
  `frontend/components/WebMcpTools.jsx`, mounted once in
  `frontend/app/[locale]/layout.js`.
- **Server card.** `https://mehamakor.co.il/.well-known/mcp/server-card.json`
  (SEP-2127) names the server, its URL and protocol versions, with a title,
  description and icons (`frontend/public/icon-512.png`, `icon-192.png`).
  `tests/test_meh2109_agent_site.py` initializes the server from the card, so
  the card cannot drift from the route.
- **`/llms.txt`** lists the server among the pages, and its «מתי להשתמש
  במהמקור» section tells an agent which jobs the site fits and how to call it.
- **Agent catalogs.** `/.well-known/ard.json` (Agentic Resource Discovery) and
  its alias `/.well-known/ai-catalog.json` list three entries: this server's
  card (`application/mcp-server-card+json`), `/llms.txt`, and the home page.
  Static files in `frontend/public/.well-known/`. The same pytest checks every
  entry (`urn:air:mehamakor.co.il:…` id, displayName, type, exactly one of
  url/data), that the MCP entry points at the card this repo serves, and that
  its capabilities are the server's tools. `robots.txt` names the ARD catalog
  on an `Agentmap:` line.
- **Markdown for agents.** `/index.md` and `/llms.md` serve the `/llms.txt`
  text as `text/markdown` (one cached builder, `frontend/lib/llms-text.js`).
  `/pricing.md` is the business price list built from the same
  `pricing.page` messages and `frontend/lib/pricing.js` numbers as
  `/join/pricing` (`frontend/lib/pricing-md.js`).
- **Link header and API catalog.** `/`, `/he` and `/en` answer with an RFC 8288
  `Link` header (Markdown twin, llms.txt, sitemap, ARD, API catalog), from
  `frontend/lib/agent-links.cjs`. `/.well-known/api-catalog` (RFC 9727) points
  at this server's card. `frontend/__tests__/AgentDiscovery.test.js` fails when
  an advertised target is not served.

# The owner server

A business owner connects Claude or ChatGPT to **her own** page and works on it
from the assistant. Separate URL, separate tools, OAuth 2.1 as the
[MCP authorization spec (2025-11-25)](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
asks. The public server above is untouched and stays anonymous.

| | |
|---|---|
| URL | `https://mehamakor.co.il/api/mcp/owner` |
| Auth | OAuth 2.1 bearer token; no token → `401` with `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/api/mcp/owner", scope="business:read business:write"` |
| Discovery | `/.well-known/oauth-protected-resource[/api/mcp/owner]` (RFC 9728) · `/.well-known/oauth-authorization-server` (RFC 8414) |
| Clients | CIMD (`client_id` = an https URL on claude.ai, claude.com, chatgpt.com, openai.com) or dynamic registration (`POST /api/oauth/register`, RFC 7591). Public clients only, PKCE S256 only |
| Redirect URIs | https on `claude.ai`, `claude.com`, `chatgpt.com` only; compared exactly |
| Consent | `https://mehamakor.co.il/oauth/authorize` — the owner signs in with her usual account and approves |
| Tokens | access 1 h, refresh 30 days, rotated on every refresh; SHA-256 only in `oauth_grants` |
| Scopes | `business:read`, `business:write` |

- **Claude:** Settings → Connectors → Add custom connector →
  `https://mehamakor.co.il/api/mcp/owner`. Claude finds the sign-in itself.
- **ChatGPT:** Settings → Connectors (developer mode) → the same URL.

## What ends a connection

Checked on every call, so a stolen token dies with its cause:

- she approves the same app again (one connection per owner × business × app);
- the token is revoked (`POST /api/oauth/revoke`);
- her account is blocked or deleted, she changes her password, or she signs out
  of every device (`token_version`);
- she no longer owns that business (`users.producer_id` changed);
- a code is used twice (checked only once the caller proved the client and the
  PKCE verifier), or a rotated refresh token is replayed more than 60 s after
  its rotation (a race inside 60 s only loses, it does not end anything);
- the business connects an 11th app: the least recently used connection goes
  (`MAX_CONNECTIONS`).

The retention purge deletes rows whose refresh token expired or whose code was
never exchanged.

## Decisions and why

- **No clients table.** A dynamically registered `client_id` carries its own
  name and redirect URIs, HMAC-signed with the app secret (purpose prefix
  `oauth-dcr:`); a CIMD client is read from its URL. Nothing is stored until an
  owner approves, so anonymous registrations cannot fill a table.
- **An allowlist of apps**, like Square's remote MCP server
  ([docs](https://developer.squareup.com/docs/mcp)). A consent screen for any
  app on the internet is a phishing surface (OWASP MCP cheat sheet). Another
  app is one line in `REDIRECT_URIS` / `CIMD_HOSTS`
  (`backend/app/services/oauth_clients.py`). The allowlist is by exact
  callback URI, not by origin: an open redirect anywhere else on claude.ai or
  chatgpt.com must not be able to receive a code.
- **Rate limit per connection.** `POST /mcp/owner` is 120/min keyed on the
  token's hash: every owner's calls arrive from the same few egress IPs of
  Claude or ChatGPT, so a per-IP limit would be one limit shared by all.
- **No localhost redirect.** The spec warns that a localhost redirect lets any
  program on the machine pose as the client. Desktop clients that need one are
  a separate decision.
- **Tools never take a business id.** Every tool reads the business from the
  connection, so no argument can point at another page (confused deputy).
- **Own tokens, not the site's JWT.** The site's access token is bound to a
  browser cookie fingerprint (MEH-327); a server-side AI app has no cookie.
  An opaque token with a server-side row can be revoked at once.

## Code

| File | What |
|---|---|
| `backend/app/routers/mcp_owner.py` | `POST /mcp/owner`, the 401 challenge |
| `backend/app/routers/oauth.py` | metadata, register, consent check/approve/deny, token, revoke |
| `backend/app/services/oauth_server.py` | codes, PKCE, tokens, the owner check on every call |
| `backend/app/services/oauth_clients.py` | CIMD, dynamic registration, the allowlists |
| `backend/app/services/mcp_owner_tools.py` | the owner tools (`get_my_business` in chunk A) |
| `frontend/app/[locale]/oauth/authorize/` | the consent page |
| `tests/test_owner_mcp_oauth.py` | the whole connection, end to end |
