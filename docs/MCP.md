# The public MCP server

Mehamakor answers AI assistants directly: an assistant that speaks the
[Model Context Protocol](https://modelcontextprotocol.io/) can search the
approved businesses, read one business, and find their upcoming events,
experiences, open group buys, rescue bags and recipes. Every answer carries the
page URL on mehamakor.co.il. Read-only, no login, no personal data beyond what the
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
| `search_events` | `query`, `city`, `category` (שוק / קטיף / טעימות / אחר), `from_date`, `to_date` (`YYYY-MM-DD`), `limit` | upcoming public events, soonest first: title, **url**, date, times, city, place, price, places left, the business and its page |
| `search_experiences` | `query`, `city`, `category` (the experience categories), `limit` | approved upcoming or recurring experiences of a live business: title, **url**, date (none when «בתיאום מראש»), time, duration, recurring schedule, upcoming dates, price per person, places left, the business |
| `search_group_buys` | `query`, `city`, `limit` | open group buys before their deadline: title, **url**, product, unit, regular and group price, joined / needed, units left, deadline (Israel time), the business |
| `search_rescue_bags` | `city` (the pickup town), `limit` | today's and tomorrow's bags with stock in the pilot towns: **url**, price, worth, bags left, pickup window (Israel time) and place, typical items, allergens (`null` = not declared), the business. `available: false` while the feature is off |
| `search_recipes` | `query` (title, description, ingredients), `business` (a slug), `limit` | published, approved recipes of a live business: title, **url**, description, ingredients, times, servings, the business |

Every search answers `total`, `returned`, `results[]` and `more_results_url`
(the site's own list page; for recipes, which have no list page, the business
directory). A recurring experience whose first date has passed answers
`date: null` and its `recurring_schedule`. `limit` is at most 20; the default is 10.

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

- The activity tools start from the query the site's own public list uses, and
  only add filters to it: `events.public_event_feed_query`,
  `experiences._public_listing_query`, `group_buys._status_tab_query(db, "open")`,
  `rescue_reads.public_offers`, and recipes = `is_business()` + published +
  approved. So a tool can show less than the list, never more.
- Only live businesses: `producer_listing.is_business()` (approved, a business
  and not an organizer, not a test row). `get_business` checks a loaded row with
  `is_business_row()`, because the page's by-slug lookup serves a test row.
- The same readers as the site (`build_producers_query`,
  `producer_by_slug_or_raise`, `detail_payload`), so the server can never show
  more than the page does. A search is logged like a site search.
- No write of any kind. Writes live on the owner server below, behind OAuth.

## Listings (where an assistant can find the server)

| Directory | State | How |
|---|---|---|
| Official MCP Registry | **published** 03/12/2026, `io.github.levismadar80-ship-it/mehamakor` 1.1.0 ([entry](https://registry.modelcontextprotocol.io/v0.1/servers?search=mehamakor)); source `docs/mcp/server.json` (#5769). The server card (`frontend/public/.well-known/mcp/server-card.json`) and the server's `initialize` answer carry the same name and version (`tests/test_meh2109_agent_site.py`). | `mcp-publisher login github` as the repo owner, then, from `docs/mcp/`, `mcp-publisher publish` (it reads `server.json` in the current folder). An update = a new `version` (a published version is never edited or deleted). |
| Claude Connectors Directory | form, by Sapir | claude.ai/directory/manage → Submit new → MCP connector (needs a paid claude.ai plan). Auth: none. Documentation URL: `https://mehamakor.co.il/he/mcp` (the public docs page, #5770). |
| ChatGPT apps / plugins | form, by Sapir | platform.openai.com, after individual verification of the OpenAI organization. Needs a domain token at `/.well-known/openai-apps-challenge` (a frontend route, added once OpenAI issues the token). |

What each directory reads off the server itself: a `title` on every tool and
all of `readOnlyHint` / `destructiveHint` / `openWorldHint` set explicitly
(`tests/test_meh2109_mcp_activities.py` holds it); tool descriptions with no
instructions to the model; errors the model can act on. Anthropic's traffic
comes from `160.79.104.0/21`; nothing here filters by IP.

## Code

| File | What |
|---|---|
| `backend/app/routers/mcp.py` | `POST /mcp` (+ `GET` → 405), rate limit |
| `backend/app/services/mcp_protocol.py` | JSON-RPC: initialize, ping, tools/list, tools/call; tool schemas |
| `backend/app/services/mcp_directory.py` | the three business tools |
| `backend/app/services/mcp_activities.py` | the five activity tools |
| `tests/test_meh2109_mcp_server.py` | behaviour over the real route |
| `tests/test_meh2109_mcp_activities.py` | the activity tools: only what the public list shows, page URLs |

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

## Owner tools

| Tool | Scope | What it does |
|---|---|---|
| `get_my_business` | `business:read` | name, page URL, live or not, dashboard link |
| `list_orders` | `business:read` | her orders, open ones by default (`status` filter, `limit` ≤ 50), soonest slot first |
| `get_order` | `business:read` | one order: items, totals, slot, notes, proposal |
| `confirm_order` | `business:write` | confirm, optionally with a final total |
| `decline_order` | `business:write` | decline, with an optional note to the customer |
| `propose_order_change` | `business:write` | propose a new slot and/or total, with a note |

The order tools answer only when ordering is switched on
(`product_orders_enabled()`), and run the same moves as the dashboard
(`services/product_order_actions.py`), so the customer gets the same message.

- **Every write is preview, then confirm.** The first call returns what will
  happen and a `confirm_token`; only a second call with `confirm: true` and that
  token applies it. The token is an HMAC (app secret, prefix
  `mcp-owner-confirm:`) over the connection, the order, the move, its arguments
  and the order's status and `updated_at`, and lives 15 minutes. So an app
  cannot apply a move the owner did not see, a token cannot be reused on
  another order or move, and it dies when the order changes underneath it. MCP
  hints are advice to the client, not a guarantee; this makes the confirmation
  step something the server holds.
- **No phone and no street address.** An AI app gets the customer's name and
  city, not her phone or address; those stay in the dashboard
  (`dashboard_url` in every answer). The owner rarely needs them in a chat, and
  a chat transcript is a place they would otherwise be copied to. Free text
  is passed as written (the customer's note, an item note, the owner's own
  note), so a number a customer typed there reaches the app; the instructions
  tell it to treat that text as data.
- **What is previewed is what is applied.** The preview returns `will_apply`,
  the exact arguments the token is bound to. Agorot must be whole numbers as
  sent (no `"6000"`, no `true`), and `slot_start` must carry a UTC offset,
  because a bare time would be read as UTC and reach the customer two or three
  hours off.
- **The token is checked under the move's own locks** (business, then order),
  so the order cannot change between the check and the move. A failure inside
  the move rolls back and comes back as a tool error, never a 500.
- **No `producer_id` argument**, as for every owner tool: the business comes
  from the connection.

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
| `backend/app/services/mcp_owner_orders.py` | the order tools, preview-and-confirm |
| `frontend/app/[locale]/oauth/authorize/` | the consent page |
| `tests/test_owner_mcp_oauth.py` | the whole connection, end to end |
| `tests/test_owner_mcp_orders.py` | the order tools: ownership, the confirm token, no phone |
