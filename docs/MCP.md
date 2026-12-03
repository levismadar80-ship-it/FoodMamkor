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
- No write of any kind. A write tool would need auth and its own card.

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
- **MCP Registry.** Listed in the official registry
  (`registry.modelcontextprotocol.io`) as
  `io.github.levismadar80-ship-it/mehamakor`, version `1.1.0`, published
  03/12/2026 (MEH-4228). The entry carries the ADR-043 descriptor in English,
  the site URL and this server's URL, and no repository link (the repo is
  private). A published version can never be edited: a change to the name,
  description or tools is a new version, written in three places that must
  agree — the registry's `server.json`, the server card below and
  `SERVER_INFO` in `backend/app/services/mcp_protocol.py` (a pytest holds the
  card's version equal to the server's; name and description are checked by
  reading them) — then `mcp-publisher login github` and `mcp-publisher publish`.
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
