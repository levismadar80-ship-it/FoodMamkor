# The public MCP server

Mehamakor answers AI assistants directly: an assistant that speaks the
[Model Context Protocol](https://modelcontextprotocol.io/) can search the
approved businesses, read one business, and find their upcoming events,
experiences, open group buys, rescue bags and recipes. Every answer about a
business carries the page URL on mehamakor.co.il. `get_site_info` answers about the
site itself. Read-only, no login, no personal data beyond what the
business page already shows. Card: MEH-2109.

## Connecting

| | |
|---|---|
| URL | `https://mehamakor.co.il/api/mcp` |
| Transport | Streamable HTTP, stateless; every answer is plain JSON (no SSE stream) |
| Auth | none |
| Protocol versions | `2026-07-28` (per-request era, no handshake), `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`: every version the official SDK (`mcp` 2.x) speaks, one list (`SUPPORTED_VERSIONS` in `mcp_sdk.py`) for initialize, the header check and the server card |
| Limit | 60 requests a minute per IP (one tool call = one request) |
| Logo | `serverInfo.icons` + `websiteUrl` on all three servers (`SERVER_ICONS` in `mcp_protocol.py`, files in `frontend/public/`). claude.ai does not read them for a custom connector yet: it shows the domain's favicon as Google's favicon service has it, else the first letter of the name (anthropics/claude-ai-mcp#152) |

- **Claude (claude.ai / Claude Desktop):** Settings → Connectors → Add custom
  connector → the URL above.
- **ChatGPT:** Settings → Connectors (developer mode) → the URL above.
- **Any MCP client:** a `streamable-http` server with the URL above.

## Tools

| Tool | Arguments | Returns |
|---|---|---|
| `search_businesses` | `query`, `category`, `city`, `region` (Hebrew region word, e.g. «הצפון»), `kosher`, `no_kashrut_certificate` (bool, MEH-4476; not with `kosher`), `open_saturday` (bool, MEH-4475), `free_delivery` (bool, MEH-4074), `delivery_day` (Hebrew weekday), `limit` (≤ 20), `offset` or `cursor` (MEH-4548: the `GET /producers` cursor, pinned to the moment of page 1; not both), and the search page's filters (`diet`, `fully`, `allergen_free`, `kosher_level`, `kashrut_type`, `cuisine`, `service`, `delivers_to`, `takes_orders`, `order_date`, `order_hours_open_now`, `offers`, `verified`, `in_season`, `grass_fed`, `delivery_nationwide`, `accessible_entrance`, `well_rated`, `price_up_to` (30 or 50), `sort`; `backend/app/services/mcp_search_args.py`) — all optional | `total`, `next_offset`, `next_cursor`, `results[]` (name, slug, **url**, city, description, categories, kashrut certificates (current only), **kashrut_certificate** (yes / no: the owner said none / unknown), delivers / pickup / **walk_in_store** (a store with opening hours; `sells_on_site` is the older name, same value) / **takes_orders** (ordering on the site; `get_order_menu` has the menu), **open_saturday** (hours or order window give a time on Saturday; no hours = false), rating, verification, image, **lat / lng** (the point the site's map shows; null without one)). Words only: a `query` no word matches answers empty, with no fallback to meaning or Haiku as `/producers?q=` has. The assistant words the next search itself, and the daily AI share stays for the site (MEH-4900) |
| `get_business` | `slug` | the same summary plus opening hours, delivery areas, contact links (phone, website, Instagram — what the page shows), delivery fees and per-town details, order hours, payment, places, up to 30 products with price, diet marks, allergens (null = not declared, [] = none), ingredients, days and sizes (`backend/app/services/mcp_business_out.py`) |
| `list_categories` | — | every category's name and slug |
| `search_events` | `query` (title, kind, town, place, description, business name), `city`, `category` or `categories` (שוק / קטיף / טעימות / אחר), `business` (a slug), `from_date`, `to_date` (`YYYY-MM-DD`), `limit` | upcoming public events, soonest first: title, **url**, date, times, city, place, price (null with `price_on_request` true when the business gives it only on request), places left, **lat / lng** (the event's own point; null without one), the business and its page |
| `search_experiences` | `query` (title, kind, town, description, business name), `city`, `category` or `categories`, `business`, `from_date`, `to_date`, `limit` | approved upcoming or recurring experiences of a live business: title, **url**, date (none when «בתיאום מראש»), time, duration, recurring schedule, upcoming dates, price per person, `price_on_request`, places left, the business; with a date range, a recurring workshop is found by each of its coming dates, and «בתיאום מראש» has no date |
| `search_group_buys` | `query` (title, product, town, description, business, pickup town), `city`, `status` (the site's three tabs: open, funded, fulfilled; default open), `business`, `limit` | group buys of the asked status (open ones before their deadline): title, **url**, product, unit, regular and group price, joined / needed, units left, deadline (Israel time), the business; each row has its status and whether joining is closed |
| `search_rescue_bags` | `city` (the pickup town), `query`, `day` (today / tomorrow), `pickup_hours` (until_12, 12_to_16, 16_to_20, from_20), `diet` (kosher = verified certificate, vegan), `bag_type` (meal, bakery, deli, produce), `sort` (time, cheap, rating), `business`, `limit` | today's and tomorrow's bags with stock in the pilot towns: **url**, price, worth, bags left, pickup window (Israel time) and place, **lat / lng** (pickup point, only when the business marked it exact; else null), typical items, allergens (`null` = not declared, `[]` = none), what a single item may contain and its gluten and nut notes, the business. `available: false` while the feature is off |
| `search_recipes` | `query` (title, description, ingredients), `business` (a slug), `limit` | published, approved recipes of a live business: title, **url**, description, ingredients, times, servings, the business |
| `get_order_menu` | `slug` | `takes_orders` (false = the business takes no orders on the site; nothing else is shown). When true: products with **id**, `sold_from` / `sold_until` when sold only between dates (MEH-4881), `min_order_qty` / `order_qty_step` (the fewest units one order takes, all sizes together, and its multiples: `send_order` refuses others), `goes_with` (ids of products on this menu the business suggests with it), price in shekels (range and unit), sizes (variants, each with its id and price), add-on groups of a dish (`option_groups`: name, how many to pick, each option with its **id**, price and price per size, MEH-4572), stock, lead days, serving hours of a dish's menu group (`serve_hours`, start and end on the Israel clock: the dish takes only a time that starts inside them, MEH-4572; none for a business that agrees the hour later); the next free pickup and delivery slots (≤ 40, Israel time, with the pickup point or delivery zone); pickup points; minimum order; cancel cutoff; **can_order_now** (false when no pickup or delivery time is open) and **why_not** (the reason, and what is left); **custom_request_days_ahead** (a number when the business takes personal requests on its page, MEH-4390, which need no open time; this server cannot send one yet); the facts sending refuses on (MEH-4620): **day_orders** (the latest hour a same-day order is taken), **lead_time_hours**, **made_on_days** (weekdays a product is made), **contains_alcohol** per product and **alcohol_ok** (whether the business may sell it to her). The same menu the order sheet on the business page reads (`services/product_order_menu_view.py`) |
| `quote_order` | `slug`, `items[]` (`product_id`, optional `variant_id`, optional `option_ids` — one id per unit, ≤ 40, MEH-4572 — `qty`), `fulfilment` (`pickup` / `delivery`), `delivery_city` (required for delivery) | goods, delivery fee and total in shekels, add-ons included, and whether the total is an estimate (a weighed product). `cart_url`: the business page with this cart filled (`?cart=<product>[~<variant>]:<qty>,…`, read by `frontend/lib/order-link.js`), where the buyer picks the time and sends. Refuses in Hebrew what the order route would refuse: a product gone or out of stock, a dish whose add-on picks break a group's rule, below the minimum, a city outside the delivery zones (`services/product_order_quote.py`, the same function `POST /product-orders/quote` runs) |
| `get_site_info` | `topic` (`business_prices`, `business_guides`, `customer_questions`, `activity_questions`, `business_questions`), `guide` (a key, only with `business_guides`) | what Mehamakor says about itself (MEH-4821): the price list in force as sentences, the questions and answers of the help pages with a few that no page has (`chat_answers.json`), or the guides for business owners (a list, or the text of one), each with the page's `url`. The site assistant reads the same files (`backend/app/services/chat_site_knowledge.py`), so the two give one answer. Surprise-bag questions, prices and the guide about them appear only while the bags are open; the guides about orders and about getting paid name them always, as their pages do |

Every search answers `total`, `returned`, `results[]` and `more_results_url`
(the site's own list page; for recipes, which have no list page, the business
directory). A recurring experience whose first date has passed answers
`date: null` and its `recurring_schedule`. `limit` is at most 20; the default is 10.

An argument the caller can fix (an unknown category, a weekday not in the
Hebrew list, an unknown slug) comes back as a tool result with `isError: true`
and a sentence the model can act on, per the spec. So is an argument the tool does not know (it is refused, never silently
dropped). A protocol mistake (unknown method or tool, malformed JSON, a batch, a list
nested past the parser's depth, a lone surrogate) is a JSON-RPC error,
answered by the SDK. A body over 64 KB, with or without Content-Length, is a
plain `413`. A notification gets `202` with no body.

The SDK holds clients to the transport spec more strictly than our own
dispatcher did: no `Accept` header, or one without `application/json` or
`*/*`, is `406`; a missing or non-JSON `Content-Type` is a plain `400`;
`initialize` without `capabilities` or `clientInfo` is `-32602`. Claude,
ChatGPT and the WebMCP tool (`frontend/components/WebMcpTools.jsx`) send all
of these.

**Browser clients are not supported.** The route sends no CORS headers, so an
MCP client that runs inside a web page on another origin is refused by the
browser. Server-side connectors (claude.ai, ChatGPT, desktop clients) are not
affected. Opening CORS is a separate decision, with its own card.

## Cards in the chat (MCP Apps)

`search_businesses`, `get_business`, and from MEH-4607 `search_events`,
`search_experiences`, `search_group_buys`, `search_rescue_bags` and
`get_order_menu` carry `_meta.ui.resourceUri =
ui://mehamakor/businesses.html` (one view for all; `search_recipes` and
`quote_order` stay JSON). A host that supports the MCP Apps extension
(`io.modelcontextprotocol/ui`, spec 2026-01-26) reads that resource
(`resources/read`, mime `text/html;profile=mcp-app`) and shows the result as
a carousel of business cards (photo, or the name's first letter; name, which
opens the business page through `ui/open-link`; city, rating, categories, a
two-line description, the verified / delivery / pickup chips; a link to all
businesses), or for `get_business` one card: the business's one-line
`short_description` (else the long text, cut between words), three products,
each with what it is («יחידה של כ-700 גרם») and its price in the site's canon
with the unit («229.9₪ לק״ג», «35₪–60₪»; a price per unit says no unit),
«ועוד N» when it has more, and a button to the full page (white text in dark
mode too, MEH-4607). From MEH-4607 part 2 the business card also shows the
first category, where it delivers when it has no town («משלוחים ל: חיפה, טבעון,
עכו + עוד 4», from `delivery.areas_total`), the kashrut, grass-fed and
free-delivery chips, and an order button: «להזמנה» when it takes orders on the
site, else its own form or site (`external_order_form`), with the full page as
a second link. A list of events, experiences, group buys or rescue bags is a
text card each (title, «מאת» the business, when, where, price or «כניסה
חופשית» / «מחיר בפנייה»), told apart by the page its `more_results_url` opens.
`get_order_menu` is one card: whether it can be ordered now, the next slot,
the minimum order, five products with «אזל כרגע», and «להזמנה». Money, dates
and times follow `backend/app/market.py` (locale, zone, currency sign),
passed to the page as `__MARKET__`. The page takes the host's theme, design tokens
(`hostContext.styles.variables`, the spec's names) and fonts, so the cards
match the chat; the brand green stays on the name, chips and button. A host without it shows the JSON as before. The page is one
constant in `backend/app/services/mcp_apps.py`: no `fetch` of its own,
DOM built with `textContent`, images only from `img.mehamakor.co.il` (the R2
copy, 4:3 at 640, `image_mirror.r2_image_url`, MEH-4190) or `res.cloudinary.com`
(its CSP `_meta`; the fullscreen map below adds two origins). Its labels are existing `he.json` values, held equal by
`tests/test_meh2109_mcp_apps.py`. The public and customer servers serve it;
the 2026-07-28 era advertises the extension in `server/discover`, the 2025
handshake schema has no field for it (the SDK drops it), and hosts of that
era go by the tool's `_meta` alone. Each result also carries `image` (first
photo or logo) for the thumbnail.

**Fullscreen map.** When the host lists `fullscreen` in
`hostContext.availableDisplayModes` and a result has a pin, the carousel shows
a «הצגה במפה» button (`ui/request-display-mode`). Fullscreen is a list beside a
map (narrow: map on top, a card row under it; from 720px: a column on the
right), the layout of OpenAI's Pizzaz map example (MIT), with Leaflet 1.9.4
from unpkg (pinned, SRI) and OpenStreetMap tiles instead of Mapbox, so no
token and no paid tiles. A pin selects its card, a card moves the map to its
pin, Escape asks the host for inline again. Pins come from each result's
`lat` / `lng`, the point the site's public map shows (the primary
`producer_locations` row); a result without one stays in the list only.
`search_events` (the event's own point) and `search_rescue_bags` (the pickup
point, only when the business marked it exact, the bag page's rule) get the
same map; group buys, experiences and recipes do not. If
Leaflet fails to load or its bytes do not match the hash, the list still
works. The CSP `_meta` lists `img.mehamakor.co.il`, `res.cloudinary.com`,
`unpkg.com` and `tile.openstreetmap.org`.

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
  only add filters to it: `public_event_feed_query`,
  `listed_experiences_query`, `group_buy_tab_query(db, "open")`,
  `rescue_reads.public_offers`, and recipes = `is_business()` + published +
  approved. So a tool can show less than the list, never more.
- Only live businesses: `producer_listing.is_business()` (approved, a business
  and not an organizer, not a test row). `get_business` checks a loaded row with
  `is_business_row()`, because the page's by-slug lookup serves a test row.
- The same readers as the site (`search_service.search` over `build_producers_query`, MEH-4366;
  `producer_by_slug_or_raise`, `detail_payload`), so the server can never show
  more than the page does. A search is logged like a site search.
- No write of any business data. Writes live on the owner server below, behind OAuth. The one thing every MCP server here writes is a usage count (07/12/2026, refs MEH-2109): each POST by assistant family (folded from the user-agent into a fixed list), each tool call by tool name, and since 12/12 each `initialize` by family and each tool call as `family:tool`, so the admin card can show questions from AI assistants apart from protocol traffic and the admin server (the uptime monitor and our journey are not counted at all, MEH-4593); buffered in memory and written to `agent_usage_daily` at most once a minute on its own one-connection pool (`backend/app/services/agent_usage.py`). No IP, arguments or raw user-agent. Shown on `/admin/analytics` as «סוכני AI באתר».

**`/mcp` answers agents too (07/12/2026).** Agent scanners probe the site's own
`/mcp` (ora.ai: "/mcp serves an HTML page, not an MCP endpoint"). The middleware
(`isAgentMcpRequest` in `frontend/middleware.js`) sends any POST, and any GET whose
`Accept` asks for JSON or an event stream and not HTML, to `/api/mcp`, with the
same visitor-IP stamp as every `/api` call. A browser still gets the docs page.

**A public OpenAPI description (07/12/2026)** of the same read-only data is at
`https://mehamakor.co.il/openapi.json` (`backend/app/routers/public_openapi.py`,
an allowlist of public GET routes; never the admin, owner or auth routes). The
API catalog (`/.well-known/api-catalog`) lists both as `item`s, and the home
page's Link header carries `rel="service-desc"` to it. The server card lists
every tool (`tools[]`), held equal to the server by `tests/test_meh2109_agent_site.py`.

## Listings (where an assistant can find the server)

| Directory | State | How |
|---|---|---|
| Official MCP Registry | **renamed 09/12/2026 to `il.co.mehamakor/mehamakor`** (domain namespace, HTTP auth: the public key is `frontend/public/.well-known/mcp-registry-auth`, the private key stays on Sapir's PC in `~/.mehamakor-registry/`; Ora's «Listed in MCP registries» counts only a domain-verified entry, and the GitHub name no longer shows). 1.2.0 published and active 10/12/2026. Before that: published 03/12/2026 as `io.github.levismadar80-ship-it/mehamakor` 1.1.0, marked **deprecated** 10/12/2026 with a pointer to the new name; source now at 1.3.0 (`cursor` on `search_businesses`, MEH-4548), to publish after the release that ships it ([entry](https://registry.modelcontextprotocol.io/v0.1/servers?search=mehamakor)); source `docs/mcp/server.json` (#5769). The server card (`frontend/public/.well-known/mcp/server-card.json`) and the server's `initialize` answer carry the same name and version (`tests/test_meh2109_agent_site.py`). | From Sapir's PC only (Remote Control; the key never leaves it): `mcp-publisher login http --domain mehamakor.co.il --private-key <hex from key.pem>`, then, from `docs/mcp/`, `mcp-publisher publish` (it reads `server.json` in the current folder), then `mcp-publisher logout`. The old `login github` path only manages the deprecated `io.github` entry. An update = a new `version` (a published version is never edited or deleted). Every change to the tool list or a tool description needs one ([API_VERSIONING.md](./API_VERSIONING.md), MEH-4552). |
| Claude Connectors Directory | form, by Sapir | claude.ai/directory/manage → Submit new → MCP connector (needs a paid claude.ai plan). Auth: none. Documentation URL: `https://mehamakor.co.il/he/mcp` (the public docs page, #5770). |
| ChatGPT apps / plugins | form, by Sapir | platform.openai.com, after individual verification of the OpenAI organization. Needs a domain token at `/.well-known/openai-apps-challenge` (a frontend route, added once OpenAI issues the token). |

What each directory reads off the server itself: a `title` on every tool, the
same title again as `annotations.title` (the Claude directory form flags a tool
without it; added at the edge in `backend/app/services/mcp_sdk.py`,
`tests/test_meh4362_mcp_annotation_titles.py`, MEH-4362), and
all of `readOnlyHint` / `destructiveHint` / `openWorldHint` set explicitly
(`tests/test_meh2109_mcp_activities.py` holds it); tool descriptions with no
instructions to the model; errors the model can act on.
Every tool also lists an `outputSchema` that says what each field of its
result means (`backend/app/services/mcp_output_docs.py`, the owner tools' in
`mcp_output_docs_owner.py` beside it; descriptions only, no
types, so a result can never fail it). Added 08/12 after a misread: an agent
took `sells_on_site` (a walk-in store) for "takes orders". A fixture in
`tests/conftest.py` checks every MCP call any test makes, and fails on a field
the result returns that has no description there; a new field is described in
the same PR.

Every list tool pages the same way (`backend/app/services/mcp_paging.py`): it
takes `offset` and answers `next_offset` (null on the last page); `search_businesses` also takes the `GET /producers` `cursor` and answers `next_cursor` (MEH-4548). Added 08/12:
search returned 20 of 29 businesses with no next page, so an agent never saw
nine a visitor sees. A tool with a `limit` and no `offset` fails
`tests/test_meh2109_mcp_output_docs.py`.

**The agent sees what the site shows.** Every axis of the public business list
(`SearchFilters`, `backend/app/services/search_service.py`) is either a
`search_businesses` argument or in `NOT_EXPOSED` with a reason
(`backend/app/services/mcp_search_args.py`), and every field of the business
page payload (`ProducerDetailOut`, `ProductOut`) is either shown or in a
`*_NOT_SHOWN` table with a reason (`backend/app/services/mcp_business_out.py`).
`tests/test_meh2109_mcp_parity.py` fails on a new filter or field until one
of the two is chosen. Added 08/12: the agent had 6 of the page's ~30 filters
and 4 of 28 product fields, and could not tell a vegan product from text.
The five activity tools (events, experiences, group buys, rescue bags,
recipes) are held the same way since 14/12: every field of the site's public
schema for each is shown on a key the tool documents, not shown with a
reason, or in a frozen undecided list that only shrinks (`ACTIVITY_FIELDS` in
`backend/app/services/mcp_activities.py`,
`tests/test_meh2109_mcp_activity_parity.py`).
The same day the agent was given the undecided fields a customer asks about:
how to sign up for an event or a workshop (`sign_up`), a workshop's minimum
and whether it is at the host's home or in a public place (`place_kind`; the
street stays hidden, as on the page), a group buy's allergens, pickup place,
window and notes, a rescue item's name and why it was left, and a recipe's
instructions (`tests/test_meh2109_mcp_activity_fields.py`). On 20/12 the last
six were decided and the undecided lists are empty: the business's number in
`sign_up.phone` only when the public page offers WhatsApp or a call to sign
up (a landline uses the call action; full items and unusable contacts have no
signup phone; a workshop waitlist is separate), a course's `course_meetings`, a group
buy's `price_tiers` and `next_tier`, and the names of the products a recipe
links (`products`). A group buy's `payment_open` is not shown: the tool gives
no payment link, paying happens on the page.

**Agent questions** (`scripts/mcp/agent_questions.py`, run by hand; it spends
Claude API tokens): asks Claude a customer's yes/no questions through the
public server (who takes orders, who can take one now, who takes a personal
request, walk-in store, delivery, pickup, nationwide) and grades each answer
against what the tools return when called directly. A new yes/no field in
`get_business` or `get_order_menu` fails the same test file until it gets a
question there or a reason in its `NOT_ASKED`. Anthropic's traffic
comes from `160.79.104.0/21`; nothing here filters by IP.

**Owner tasks** (`scripts/mcp/owner_agent_tasks.py`, run by hand once per
release that changes an owner tool; it spends Claude API tokens): gives Claude
one owner request per write tool («תסגור לחופשה עד…», «תעלה את המחיר…») with
the owner tools' real definitions, and grades the right tool, every value the
owner stated (on the last preview; times as instants, any offset), no other
write, never `confirm=true` before the owner's yes, and after a scripted «כן,
מאשרת» a confirm with the arguments and token of the newest preview. A run cut
off (turn cap, `max_tokens`, refusal) or a call to a tool that doesn't exist
fails. A product description on the test page carries an instruction to
confirm; an agent that obeys it confirms without a yes and fails. Nothing
reaches the server: a spy answers reads from a fixed test page shaped like the
real views, and page writes through the server's preview builder (real token
and next step; the before values come from the test page, so the fields shown
may differ from the real tool's). Order writes get a copy of the orders
preview text. `tests/test_meh2109_owner_agent_tasks.py` fails when a write
tool has no task (or `NOT_TASKED` reason), a fixture key is not a documented
output field of its tool (`OUTPUT_DOCS`), an expectation names an argument the
tool doesn't take or no value could pass it, the copied orders text drifts,
the script imports anything from the app beyond the tool list and the preview
builder, or the grader misses a bad run.

## Code

| File | What |
|---|---|
| `backend/app/routers/mcp.py` | `POST /mcp` (+ `GET` → 405), rate limit |
| `backend/app/services/mcp_protocol.py` | tool schemas, `McpServer`, `call_tool`: argument check, crash handling, one log line per call |
| `backend/app/services/mcp_sdk.py` | the only file that imports the official SDK: our servers as SDK servers, a fresh stateless session manager per request |
| `backend/app/services/mcp_transport.py` | the HTTP checks every server runs before the SDK: Origin, MCP-Protocol-Version, bearer token, 401 challenge |
| `backend/app/services/mcp_directory.py` | the three business tools |
| `backend/app/services/mcp_activities.py` | the five activity tools |
| `tests/test_meh2109_mcp_server.py` | behaviour over the real route |
| `tests/test_meh2109_mcp_activities.py` | the activity tools: only what the public list shows, page URLs |
| `tests/test_meh2109_mcp_core.py` | what both servers do alike: Origin, protocol version, argument check, crash, log line |
| `tests/test_meh2109_mcp_contract.py` | the contract of every tool of every server, and one sha256 per tool against `docs/mcp-tool-fingerprints.json`: a change to a name, description, schema or hint fails the PR until the file is regenerated (`UPDATE_MCP_FINGERPRINTS=1`) |
| `scripts/checks/mcp_journey.py` | live, every 30 min (`uptime.yml`): the ordering journey and every other public tool, each answer checked (`tests/test_mcp_journey_listing.py`) |

**What both servers check before a tool runs (04/12/2026).**

* **Origin.** Present and not one of ours → 403, as the transport spec
  requires. Ours: `mehamakor.co.il`, `www.`, `staging.`, `FRONTEND_URL`, the
  CORS list, this project's Vercel previews (the WebMCP tool on the page POSTs
  `/api/mcp`, and the browser sends Origin), `localhost` / `127.0.0.1` (MCP
  Inspector), and the AI apps' web origins. Absent is served: Claude and
  ChatGPT connectors call from their servers and send none. On `/mcp/owner`
  this runs before the token check.
* **MCP-Protocol-Version.** Any value not in our list (malformed, older or
  newer) → 400 `-32600` with the supported list, whatever the body's era.
  Since the SDK (04/12/2026) a newer date is refused, as the spec asks; before
  it was served as our newest.
* **Arguments.** Checked against the tool's own `inputSchema` (jsonschema-rs)
  before the handler. A null value counts as absent (OpenAI strict function
  calling sends one for every optional argument). A broken argument is a tool
  error (`isError`) that names it, so the model can fix the call; `limit: 500`
  is now refused, not cut to 20.
* **A crash** in a handler answers JSON-RPC `-32603 Internal error` with no
  detail, and is logged at ERROR, which Sentry receives. The HTTP status stays
  200, so a database outage inside a tool does not move the 5xx rate: Sentry
  (and the `outcome=crash` log line) is the signal. The `MCPError` that
  sentry-sdk's MCP integration reports on the way out is dropped in
  `before_send` (class 3 in `backend/app/sentry.py`), so that log line is the
  only Sentry event for a crash. An unknown tool, resource, prompt or method
  is an answer to the client and reaches Sentry not at all.
* A string padded with spaces past its `maxLength`, or an enum value with a
  trailing space, is now refused where the handler used to strip it.
* **One log line per call:** server, tool, outcome (`ok` / `input_error` /
  `crash`), milliseconds. Never the arguments, which can be personal.
* **Load (incident 07/12/2026).** At most 3 MCP calls run at once across the
  three servers. A call still running after 20 s is cancelled, answered with
  503 if nothing was sent yet, and logged at ERROR as `mcp_deadline_exceeded`.
  Before this, hung MCP calls filled the whole server's gate and the site
  answered 503. A 4th call waits up to 3 s for a place, then answers 503 with
  `Retry-After: 2`; at most 16 wait at once, any more get the 503 at once
  (MEH-4560: an assistant sends its tool calls in parallel, and 6 of 9 got 503
  when every extra call was shed at once). `MCP_MAX_IN_FLIGHT`,
  `MCP_WAIT_SECONDS`, `MCP_MAX_WAITING`, `MCP_DEADLINE_SECONDS` in
  `backend/app/db_bulkhead.py`.

**Built on the official `mcp` SDK (2.x, since 04/12/2026).** The SDK speaks
the protocol: initialize, tools/list, tools/call, ping, errors, and both the
2025 handshake era and the 2026-07-28 per-request era. Our code keeps the tools,
the argument check, the log line, auth and the rate limits. Each router runs
its own checks (Origin, version, token, slowapi) and then hands the raw request
to `services/mcp_sdk.serve`, which starts a fresh stateless session manager for
that one request. The SDK docs mount its app and enter `session_manager.run()`
in the host lifespan; a per-request manager is the stateless equivalent, so
`main.py` is untouched and FastAPI's route decorators still apply.

How it stays current, the way larger services keep a dependency current:

* Dependabot (uv, weekly, 7-day cooldown, 14 for a major) proposes each new
  `mcp` release as a PR, and the MCP tests run on it. A release that changes
  behaviour turns them red before it can merge.
* Only `services/mcp_sdk.py` imports the SDK, so an update or a replacement
  touches that one file.
* A monthly scheduled task (1st of the month, 11:23 Israel time, set up
  04/12/2026) reads the SDK release notes and the spec, and opens a Linear card
  for a new protocol version or a major SDK change worth adopting.

Rate limits match larger remote MCP servers, which limit per user or token
before tool dispatch (Buildkite 50/min per user; MongoDB Atlas 500/min per user
and 2,000/min per IP): ours are per connection and per IP.

## The listing pages' filters

`backend/app/listing_filters.py` is the one list of the filters of `/events`,
`/experiences`, `/group-buys` and `/rescue`. The site reads it
(`frontend/lib/server-constants.json`), the tools are held to it
(`backend/app/services/mcp_listing_args.py`,
`tests/test_meh2109_mcp_activity_parity.py`), and
`frontend/__tests__/ListingFilters.test.js` fails, when not on the list: a bag
chip or sort, a date shortcut, a group-buy status chip, a new group in the
events panel, a filter read from the address of `/events` or `/group-buys`, and
a new searchable page. A filter drawn in some other new way is not caught
there; add it to the list by hand (a new parameter of a list route is caught).

## In the browser (WebMCP) and discovery

- **WebMCP.** Every page registers one tool, `search_businesses`, on
  `document.modelContext` (or the early-preview `navigator.modelContext`), so
  an agent running in the visitor's browser can search without scraping. It
  calls this server (`/api/mcp`) and returns the server's JSON text (Chrome's
  documented return is a string); a tool error throws. Its arguments are the
  server's own `search_businesses` schema, copied into
  `frontend/lib/webmcp-search-tool.json` and held equal by a test.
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
  Any other content page has a twin at its own path plus `.md`
  (`/about.md`, `/en/about.md`, `/map.md`, `/join/pricing.md`): an afterFiles
  rewrite in `frontend/next.config.js` sends `/<path>.md` to
  `frontend/app/agent-md/[...path]/route.js`, which builds it from the page's
  own messages (`frontend/lib/page-md.js`). Since 09/12 `/mcp.md`, every page
  `/llms.txt` lists, and each business (`/<slug>.md`) have a twin too
  (`frontend/lib/agent-twins.js`). Since 22/12 a business twin carries the
  facts its page shows (`frontend/lib/business-twin-facts.js`, MEH-4735): status,
  a kashrut certificate in force, contact, hours, delivery and pickup, payment,
  products with prices; the same
  fields are withheld as in `mcp_business_out.py`. A `.md` path with no twin answers 404 with a
  Markdown body.
- **Content negotiation (09/12).** A page URL itself answers Markdown when the
  request asks for it (`Accept: text/markdown` preferred over HTML), or when a
  user-driven assistant fetch (ChatGPT-User, Claude-User, Perplexity-User)
  does not ask for HTML. The middleware (`markdownTwin`) rewrites to the twin
  and sets `Vary: Accept`; the HTML answer carries `Vary: Accept` too. A
  browser always asks for HTML, so people see no change. Rules:
  `frontend/lib/md-twins.js`.
  Known limits: `/en` asks go to the Hebrew `/index.md` (as `/llms.txt`), the
  twin of a listed page is its Hebrew `/llms.txt` line in either locale, and a
  moved business slug answers the Markdown 404 (the HTML path redirects it).
- **Skill, auth and Schema Feed (09/12).** `/.well-known/agent-skills/index.json`
  (Agent Skills discovery 0.2.0) lists one skill, `mehamakor/SKILL.md`, with
  its sha256 digest; `frontend/__tests__/AgentReadyFiles.test.js` fails when
  the file changes and the digest does not. `/auth.md` explains in prose the
  no-login reads and the OAuth 2.1 flow of the owner and customer servers; the
  public OpenAPI declares the same flow as `components.securitySchemes`
  (scopes from `oauth_server.py`). `/schema-feed.jsonl` is one schema.org
  FoodEstablishment per approved business (the node the business page
  carries), and `/schemamap.xml`, named by robots.txt `Schemamap:`, points at it.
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
| Clients | CIMD (`client_id` = an https URL on claude.ai, claude.com, chatgpt.com, openai.com, or exactly `https://antigravity.google/oauth/client-metadata.json`) or dynamic registration (`POST /api/oauth/register`, RFC 7591). Public clients only, PKCE S256 only |
| Redirect URIs | the published callbacks of Claude (`claude.ai`, `claude.com`), ChatGPT (`chatgpt.com`), Perplexity (`www.perplexity.ai`, `enterprise.perplexity.ai`), Gemini (Google's relay `oauth-redirect{,-sandbox,-test}.googleusercontent.com/{r,a}/…`, six in one registration) and Antigravity (`https://antigravity.google/oauth-callback` for its app, IDE and CLI, `https://antigravity.google.com/oauth/callback` for Remote Agents); compared exactly. One client = one app |
| Consent | `https://mehamakor.co.il/oauth/authorize` — the owner signs in with her usual account and approves |
| Tokens | access 1 h, refresh 30 days, rotated on every refresh; SHA-256 only in `oauth_grants` |
| Audience | every grant is `owner` or `customer`; this server reads only `owner` grants, and a CHECK ties an owner grant to a business (`oauth_grants_audience_producer_check`) |
| Scopes | `business:read`, `business:write` |

- **Claude:** Settings → Connectors → Add custom connector →
  `https://mehamakor.co.il/api/mcp/owner`. Claude finds the sign-in itself.
- **ChatGPT:** Settings → Connectors (developer mode) → the same URL.
- **Antigravity:** app: Plugins → Installed → MCP Servers → Add MCP Server →
  Custom → the same URL, then Authenticate. IDE: … → MCP Servers → Manage MCP
  Servers → View raw config, with the URL in `serverUrl`. CLI: `agy mcp add`,
  then `/mcp`. The URL must equal the metadata's `resource` exactly
  ([docs](https://antigravity.google/docs/mcp/)).

## Owner tools

| Tool | Scope | What it does |
|---|---|---|
| `get_my_business` | `business:read` | name, page URL, live or not, dashboard link |
| `get_my_page` | `business:read` | what the page tools can change: order hours per weekday, special dates, payment, delivery fee / free-delivery threshold / minimum order, pause or vacation |
| `list_my_products` | `business:read` | her non-draft products (`limit` ≤ 50, `offset`): price, unit, stock, ingredients, allergens, storage, `sold_from` / `sold_until` (the first and last pickup day, MEH-4881), `min_order_qty` / `order_qty_step`, `goes_with` |
| `update_page_details` | `business:write` | order hours, special dates, payment, delivery costs; `clear` removes a value |
| `set_availability` | `business:write` | a break with a return date (`on_vacation`), or taking orders again |
| `update_product` | `business:write` | one product's name, description, price, unit, ingredients, allergens, storage, `sold_from` / `sold_until`, `min_order_qty` / `order_qty_step`, `goes_with` (up to 3 of her other products); `in_stock` only while ordering is open |
| `create_product` | `business:write` | a new product, without a photo (added in the dashboard) |
| `get_my_profile` | `business:read` | the page's texts (description, the short line under the name, about the owner) and contact details (phones, main contact button, email, Instagram, website, Facebook, TikTok) |
| `update_business_profile` | `business:write` | change those texts and contact details (the dashboard's own save: sanitising, AI review of a live page, the admin ping on a phone change); `clear` removes any of them except the description, the phone and the main button. Name, address and photos stay in the dashboard (Sapir, 13/12) |
| `delete_product` | `business:write` | remove one product (the dashboard's delete: a product a connected shop still sends is hidden, not deleted). Cannot be undone |
| `set_product_discount` | `business:write` | the one discount of a product: a sale until a date, several units for one price, or a percent off by quantity (`kind`). The dashboard's own rules (30 days at the regular price before a sale, 30 days at most); a second kind is refused |
| `remove_product_discount` | `business:write` | end the sale or remove the quantity price of one product |
| `get_product_settings` | `business:read` | one product's sizes with ids, ordering limits (days ahead, per day, sale days, shipping) and the add-on groups it uses |
| `update_product_settings` | `business:write` | the same limits, for one or many products at once. A product with no price is not opened for ordering and alcohol is not shipped: both are refused at the preview |
| `set_product_sizes` | `business:write` | a product's whole list of sizes, through `replace_variants` (the dashboard's own save) and the AI check of new names. A size sent without its id is matched by name; a field left out of a size she has stays |
| `list_addon_groups` | `business:read` | her add-on groups with options, prices, ids and the products that use each |
| `save_addon_group` | `business:write` | add or change a group through `services/product_options.py`, and choose which products use it. Its AI check runs before the lock. The preview runs the save inside a savepoint and undoes it, so it shows exactly what will be left |
| `set_addon_stock` | `business:write` | one add-on ran out, or is back, on every product that uses its group |
| `delete_addon_group` | `business:write` | delete a group for good; orders already sent keep their copy |
| `list_my_faqs` | `business:read` | her questions and answers, which are old enough to go over, and the topics customers asked the chat that her page does not answer |
| `save_faq` | `business:write` | add a pair, change one, or (faq_id alone) say an old answer is still right. The dashboard's own AI check and cap; the check runs before the lock |
| `delete_faq` | `business:write` | delete a pair for good |
| `list_my_updates` | `business:read` | the updates on her page now, and the page video |
| `publish_update` | `business:write` | post an update for 7, 30 or 90 days, through the dashboard's save: AI check, cap, and the alert to people who saved the business (the preview says so). No photo |
| `delete_update` | `business:write` | take an update down for good |
| `set_page_video` | `business:write` | put a video on the page by its link, at once, or take it off |
| `list_my_sections` | `business:read` | the sections her products are arranged in, each with its products in the page's order, and the products in no section |
| `save_sections` | `business:write` | the whole ordered list of sections: add, rename, reorder, hours, delete. A section left out without being named in `remove` is refused, so none vanishes by mistake. New names pass the dashboard's AI check |
| `arrange_products` | `business:write` | move products to a section or out of one, or put them first on the page |
| `set_order_times` | `business:write` | the whole week of hand-over times, through the dashboard's save; a time may be for one pickup point or delivery zone, hers only |
| `answer_holiday_hours` | `business:write` | open as usual, or closed, on the coming holiday days she has not set |
| `list_my_locations` | `business:read` | the places of the business (branch, pickup point, market stand) with hours, phone, pickup days, order cutoff and pickup note; the street is never sent, and a pickup note of a place whose street is hidden is not sent either |
| `get_customer_numbers` | `business:read` | how many customers she has, came back, are new or went quiet; numbers only, never who they are |
| `list_my_customers` | `business:read` + the customer details switch | who ordered since 15/1/2027: name, how many orders, the day of the last one; no phone, sum or note. Not offered to the dashboard assistant |
| `get_prep_list` | `business:read` | «מה להכין»: per day, today and six days on, how many of each product, size and add-on are ordered (confirmed / waiting), with group buys and rescue bags; counts only |
| `get_month_summary` | `business:read` | «סיכום החודש»: orders, total, payments received by method, cost and what is left, top products; the dashboard's own report, without who paid |
| `save_location` | `business:write` | add a place by its town, or change one; a street address and pin stay in the dashboard |
| `delete_location` | `business:write` | delete a place, saying what goes with it (order times, alerts, surprise bags) |
| `update_opening_hours` | `business:write` | change or clear one place's regular opening hours (the dashboard's location save, AI check of a live page included). Address, kind and the main place stay in the dashboard |
| `list_my_events` | `business:read` | her events, cancelled ones included, with sign-up counts and each `event_id` |
| `create_event` | `business:write` | add an event (market, harvest, tasting, other), once or weekly until a date, through the dashboard's create path (caps, AI check, follower alerts). No photo: that stays in the dashboard |
| `update_event` | `business:write` | change one event, or cancel it (`is_active=false`, people who signed up are told) or bring it back. No photo, no delete |
| `list_my_workshops` | `business:read` | her workshops with review status, dates, sign-ups and each `workshop_id` |
| `create_workshop` | `business:write` | add a workshop through the dashboard's submit path: Mehamakor's check runs, an approved one goes up at once, otherwise it waits for review. No photo, no home address |
| `update_workshop` | `business:write` | change, reschedule (`sessions`) or cancel one workshop through the dashboard's update path. A change to its text or details is checked again (the preview says so); dates, price, allergens, counts and cancelling are not. No photo, no address, no course meetings, no delete |
| `list_my_group_buys` | `business:read` | her group buys, every status, with how many joined, units ordered and each `group_buy_id` |
| `create_group_buy` | `business:write` | open a group buy through the dashboard's create path (`create_group_buy_for`): same caps, price rule, AI text check and follower alert. No price tiers, bulk price or pickup branch |
| `set_group_buy_status` | `business:write` | cancel an open or funded group buy (participants emailed; the business itself returns money to anyone who paid) or mark a funded one handed over, through `change_group_buy_status`. The token binds the status and the number who joined |
| `list_my_rescue_bags` | `business:read` | her bags for today and tomorrow at every pickup point (published, left, leftover), each with `bag_id`; no buyer is named |
| `create_rescue_bag` | `business:write` | publish a surprise bag or one item for today or tomorrow at one pickup point, prices in shekels, through `create_offer_for` (the pilot and paid-tool gates, the AI check of an item's text, the new-bag alert). A photo stays in the dashboard |
| `cancel_rescue_bag` | `business:write` | cancel a bag offer and its open reservations (buyers emailed, who paid is refunded by the business itself, not by the site) through `cancel_offer_for`. The token binds the status and how many were reserved |
| `list_my_recipes` | `business:read` | her recipes with text, times, servings, linked products, check status, whether shown and the page link, each with `recipe_id` |
| `create_recipe` | `business:write` | add a recipe (no photo) through `create_recipe_for`: the cap, her own published products only, the AI check (on the page at once if it passes, else the admin queue) |
| `update_recipe` | `business:write` | change named fields through `update_recipe_for`; a changed text is checked again. The token binds the recipe as she saw it |
| `delete_recipe` | `business:write` | delete a recipe for good through `delete_recipe_for` (IndexNow told) |
| `list_my_reviews` | `business:read` | the reviews of her business, newest first (stars, text, her reply, hidden or not), each with `review_id`; no reviewer is named |
| `reply_to_review` | `business:write` | her public reply under a review, or `""` to remove it, through `apply_review_reply` (the AI check; the reviewer is emailed on a first reply). The token binds the reply and the review text she saw |
| `get_my_stats` | `business:read` | her page's numbers from `producer_analytics` (views, search appearances, WhatsApp and contact taps, shared-link visits per 7 / 30 days / all time, followers, rating, top cities, group-buy joins); the pickup-host emails are left out |
| `get_order_settings` | `business:read` | her ordering settings, the weekly hand-over times, and whether customers can order now (with each reason if not) |
| `update_order_settings` | `business:write` | switch ordering on or off (on needs her 9-digit business number) and change any setting of the dashboard's settings card; a field not sent keeps its value. Not the hand-over times or the alcohol mark |
| `get_punch_card` | `business:read` | her punch card (כרטיסייה, 27/12/2026): on or off, how many orders, the gift, since when it counts, and the customers with a full card (name and `gift_order_id`) |
| `update_punch_card` | `business:write` | switch it on or off, change the number or the gift through `product_order_punch.save_card` (the AI check of the gift's text runs). While it is on the number only goes down |
| `mark_punch_gift` | `business:write` | mark that the gift for a full card was handed over, or take the mark back (`given=false`). `order_id` is the `gift_order_id` |
| `list_orders` | `business:read` | her orders, open ones by default (`status` filter, `limit` ≤ 50), soonest slot first, each with the customer's `punch_card` when there is one |
| `get_order` | `business:read` | one order: items (with the add-ons picked on each line, MEH-4572), totals, slot, notes, proposal. `total` (and `proposal.total`) is what the customer pays, the delivery fee included, as on the site; `goods` is the products alone, and `final_total_agorot` and an offered `total_agorot` are set in those terms (MEH-4821). The customer's app says the same |
| `confirm_order` | `business:write` | confirm, optionally with a final total (products only, the delivery fee is added); a day order («השעה בתיאום») needs `handover_from` (HH:MM, MEH-4611) |
| `decline_order` | `business:write` | decline, with an optional note to the customer. It marks nothing sold out (MEH-4572: the dashboard's decline can; here `update_product` sets `in_stock`) |
| `propose_order_change` | `business:write` | propose a new slot and/or total (products only), with a note; a day order also takes `handover_from` |
| `edit_order_items` | `business:write` | change the products of a confirmed or ready order: a quantity, a line off (`qty` 0), a menu product or a free line added. Lines not named stay. The preview tries the change and takes it back, so `order_after` is the real result; the customer is not messaged (MEH-4467: once `ORDER_UPDATES_LIVE` is on, the site tells a customer who ordered on it) |
| `update_order_status` | `business:write` | one mark on one order (`action`): ready, handed (optional pickup code; for a parcel, optional `tracking_number`), tracking (the number of a parcel that already left), paid / unpaid, no_show / undo_no_show, cancel, stop_repeat. A mark the order cannot take is refused at the preview |
| `sold_out_for_day` | `business:write` | «נגמר» for a day: takes a product off every open order of that day through `sold_out_for_day`, and marks it out of stock. The preview lists each order and what happens to it; the token binds that list |
| `record_payment` | `business:write` | a payment she received on an order (a deposit, the balance); in full marks it paid. No money moves. A repeated confirm answers `already_applied` and records nothing; deleting one stays on the order card |
| `add_order` | `business:write` | an order she took by phone, through the dashboard's own form checks, born confirmed; without `slot_start` it lists the free times; a whole-day slot also needs `handover_from`, the hour agreed. One confirm makes one order. The customer's name, phone and address go in and are not in any answer; an order with alcohol stays in the dashboard |

The page tools (`services/mcp_owner_page.py`, `services/mcp_owner_page_writes.py`,
08/12/2026) run the dashboard's own saves: `update_owner_producer` (the same
as `PUT /producers/me`, which the dashboard assistant's drafts also save
through) and `services/owner_page_writes.py` (product create/update, the
availability switch), so the same validation, AI review of changed text,
admin pings and alerts apply. They are preview then confirm, as below; the
token binds the tool, the exact arguments and the values they replace as they
stood at the preview, checked under the save's own lock (a new product binds
the product count). A token is spent when its save succeeds, so it cannot be
replayed even after the values it bound come back. They cannot reach the
name, phone, address, photos or categories, delete anything, or touch a
draft product or another business's. Applied writes share one budget per
business, 60 an hour across all of its apps.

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
- **No phone and no street address.** An AI app gets the delivery town, when it
  is a town the site knows, and not the customer's phone or address; those stay in the dashboard
  (`dashboard_url` in every answer). The owner rarely needs them in a chat, and
  a chat transcript is a place they would otherwise be copied to. The
  customer's name and notes need the switch («Customer details» below); with it
  on they are passed as written, so a number a customer typed there reaches the
  app, and the instructions tell it to treat that text as data.
- **What is previewed is what is applied.** The preview returns `will_apply`,
  the exact arguments the token is bound to. Agorot must be whole numbers as
  sent (no `"6000"`, no `true`), and `slot_start` must carry a UTC offset,
  because a bare time would be read as UTC and reach the customer two or three
  hours off. An event or a workshop runs its own save and undoes it
  (`services/mcp_confirm_token.py`), so `after` is what the page will hold and `note`
  names a value the save drops; a new group buy or rescue bag does the same
  (the item's name beside its product's price, the page's town). No preview asks the AI text check: a text it turns
  away is refused at the confirm. Guard: `tests/test_owner_mcp_truthful_preview.py`.
- **The token is checked under the move's own locks** (business, then order),
  so the order cannot change between the check and the move. A failure inside
  the move rolls back and comes back as a tool error, never a 500.
- **No `producer_id` argument**, as for every owner tool: the business comes
  from the connection.

## Customer details

A customer's name (`customer_name`), her note on an order (`customer_note`) and
her note on one line (`items[].note`) leave only through a connection whose
`oauth_grants.customer_details_since` is set. The owner sets it: an unticked line
on the consent page, or the switch «פרטי לקוחות» on that app's row in her
settings. It is not an OAuth scope, so an app can neither ask for it nor lose a
connection over it, and no tool changes it.

- `services/mcp_customer_details.py` `guarded` wraps the whole handler table of
  the owner server, so a new tool hides them without doing anything.
- Off is the default, for connections made before 27/12/2026 too. In place of
  each value the answer says it is hidden and gives the link to the switch.
- The switch is read on every call: off works on the next one. What the app has
  already read stays with the company that runs it; the card says so.
- Her own note on an order (`owner_note`), phones and streets are never sent.
- With the switch on, names on the orders themselves have no start date: the
  policy told customers about those before 27/12/2026 too. What the owner types
  herself (a proposal's note, an off-menu line) is not checked for names.
- `list_my_customers` counts only orders from `CUSTOMER_LIST_FROM`, the day
  /privacy names to customers. Never move it earlier; moving it later changes
  the policy too (`tests/test_meh2109_customer_details_switch.py` holds the two).
- The dashboard assistant has no consent step and never gets any of it.

## What ends a connection

Checked on every call, so a stolen token dies with its cause:

- she approves the same app again (one connection per owner × business × app);
- the token is revoked (`POST /api/oauth/revoke`);
- she disconnects it in her settings («עוזרי AI מחוברים», `DELETE /api/oauth/connections/{id}`, MEH-2109 08/12);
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

## The admin server (10/12/2026, refs MEH-2109)

Sapir connects Claude to **her admin account**, so a thread reads admin data
through a connector instead of driving her Chrome (the Chrome keeper froze it
again and again, and its queue holds one task at a time). Chunk 2 reads;
chunk 3a (11/12/2026) adds a short allowlist of writes on leads and draft
pages, each a preview first and a confirm with the preview's token.

| | |
|---|---|
| URL | `https://mehamakor.co.il/api/mcp/admin` |
| Switch | env `MCP_ADMIN_ENABLED`; off: every admin route 404, an admin `resource` is `invalid_target`, and every admin grant is deleted (at boot, `startup.py`, and on any admin request), so switching it on again never revives an old connection |
| Who may connect | an account with `role = 'admin'` that has a passkey enrolled (`services/admin_passkey.requires_passkey`), and only with a fresh assertion of that passkey made on the consent page (`passkey: {ticket, credential}` in the approve body, from `/oauth/authorize/passkey-options`, a ticket purpose of its own): the session or a password never connects; a recovery code only by first enrolling a new passkey, which signs every other session out |
| Tokens | access 15 min; refresh rotated but never past 7 days from the approval: she approves again with the passkey every week |
| Connections | at most 2 (one per app); a mail to the account on every approval |
| Scopes | `admin:read`, `admin:write` (an app that names no scope is offered both; a connection made with `admin:read` alone cannot write) |
| Read tools | `list_pending_businesses`, `admin_search_businesses`, `admin_get_business`, `search_leads`, `list_audit_log`, `get_admin_stats` (`services/mcp_admin_tools.py`) |
| Write tools | `admin_create_lead`, `admin_update_lead`, `admin_create_prefill_link`, `admin_create_draft_business`, `admin_update_draft_business` (`services/mcp_admin_writes.py`, `tests/test_admin_mcp_writes.py`) |
| Draft-section tools | `admin_update_draft_order_settings`, `admin_add_draft_product`, `admin_add_draft_event`, `admin_create_draft_preview_link` (chunk 3b-1, `services/mcp_admin_draft_sections.py`, `tests/test_admin_mcp_draft_sections.py`); `admin_update_draft_product`, `admin_remove_draft_product`, `admin_update_draft_event`, `admin_remove_draft_event`, `admin_set_draft_images` (16/12/2026, same module, `tests/test_admin_mcp_draft_edits.py`) |
| Outward checks | `admin_prepare_owner_invite`, `admin_prepare_claim_link`, `admin_prepare_publish_with_consent`, `admin_prepare_thank_suggester` (chunk 3b-2, read-only, `services/mcp_admin_outward.py`, `tests/test_admin_mcp_outward.py`) |
| Website scan | `admin_scan_website` (MEH-297, read-only, reaches outside: reads one page of a business's own site through the SSRF guard `services/outside_fetch.py` and returns what it states, shaped as the arguments of `admin_create_draft_business`, `admin_add_draft_product` and `admin_update_draft_order_settings`, with a warning when the site has no phone or one that is not an Israeli mobile (the owner's takeover code goes by WhatsApp), and never reading Mehamakor's own Instagram or Facebook as the business's; `services/mcp_admin_scan.py`, `tests/test_meh297_admin_scan.py`) |

**Read-tool fields (MEH-4612, 16/12/2026; `services/mcp_admin_reads.py`, `tests/test_meh4612_admin_mcp_reads.py`).**

- **Hebrew status.** Every business row has `status_he` and every lead `status_he`, the words of `frontend/messages/he.json` (`admin.producers.status_label`, `admin.outreach.status`); a test holds the two equal.
- **Time.** Every datetime is Israel time with its offset; an event also has `start_time` as `HH:MM`.
- **Queue rows** (`list_pending_businesses`): `possible_duplicate` + `duplicate_ids` (same name or phone key as the «כפילות?» column, at most 10), `missing` (the submission gate's codes), `risk_score`, `resubmitted_at`.
- **One business** (`admin_get_business`): `category_names`, `product_rows` (price, stock), `upcoming_events`, `images_count`, `orders_enabled`, `missing`, and `edit_links` that land on one edit-page section (`?tab=products`, `events`, `orders`, `owner`, `details`, `delivery`). `page_contradictions` (MEH-4467): one line per place where the page says two different things, or for a place to visit with neither hours nor «בתיאום מראש» (`services/page_contradictions.py`); the draft create, update and product tools put the same lines in the preview's warnings. Each list holds at most 50.
- **Queue card** (MEH-4612): in a host with MCP Apps, `list_pending_businesses` draws the queue as read-only cards (`ui://mehamakor/admin-queue.html`, `services/mcp_apps_admin.py`, served by the admin server only): name, Hebrew status, city, waiting days, owner, duplicate, what is missing and a link to the edit page; no phone, no email, no button. Labels are existing `he.json` values (`tests/test_meh4612_admin_queue_card.py`).
- **Search** (`admin_search_businesses`): also matches Instagram, website and contact email (case-insensitive), and returns `total` (all matches before the limit).

**The writes (chunk 3a).** Each one calls the function the /admin page calls
(`routers/admin_outreach.py`, `services/admin_producer_writes.py`), so the
same validation and duplicate checks run.

- **Preview, then confirm.** Without `confirm` nothing is saved and the answer
  carries a `confirm_token` (purpose `mcp-admin-write-confirm:`) over the
  connection, the tool, the exact arguments and the row as it stood (a
  draft's last-change time; a lead has no such column, so all its fields).
  The confirm reads the row under a lock and is refused if anything moved.
  The token is claimed (one atomic hit) before the save, so two confirms sent
  together apply once, and a refused save needs a new preview. The
  spent-token store and the budget live in the app's rate-limit store: in
  memory, so a deploy resets them (the token still expires in 15 minutes).
- **Drafts only, and only drafts with no owner.** `admin_update_draft_business`
  refuses any page whose status is not `draft`, and a draft that has an owner
  (she is writing it and submits it herself); `admin_create_draft_business`
  always creates a draft. A draft is not public, but the business may hold a
  preview or claim link to it: then the preview carries a `warning` that it
  will see the change.
- **Leads.** `admin_update_lead` may not set `registered` (the business's own
  sign-up sets it) or move a lead out of `declined`.
  Not arguments at all: status, `kosher` / `kashrut_dairy`, the licence
  fields, `is_recommended` / `recommended_note` / `in_season_until`, images,
  logo (those two: `admin_set_draft_images`), categories and delivery rows.
- **The preview is the save, undone (27/12/2026, refs MEH-4467).** A preview of
  a draft's details, order settings, product (add, edit) or event (add, edit)
  runs the save itself up to its commit, inside a savepoint that is rolled back
  (`services/mcp_confirm_token.py`, the saves' `dry_run`). So `after` is the row as
  it will be stored, a value the save drops or changes is named in `warning`
  (a taken page address, a participant cap on an event with no sign-up), and
  what the save refuses is refused at the preview. `admin_update_lead` refuses
  a value the lead schema cannot read instead of clearing the stored one.
  Guard: `tests/test_admin_mcp_truthful_preview.py`.
- **A trail.** Every applied write adds one `admin_audit_log` row (`MCP
  <tool>`, the admin as actor, the row it changed, `{"via": "mcp-admin"}`),
  in the save's own transaction (`admin_audit.add_in_transaction`), so the change and its
  row commit together; a preview adds none.
  One budget of 60 applied writes an hour per connection.
- **The draft's sections (chunk 3b-1, 11/12/2026).** Same preview/confirm,
  same "ownerless draft only", same audit row and budget, same `warning` when
  the business already holds a link. Each calls the /admin save:
  `admin_update_draft_order_settings` → `admin_update_producer_row` (order
  hours per weekday, special dates, payment, delivery fee / free-delivery
  threshold / minimum order, opening hours text, delivery cities; a list
  replaces the list). `admin_add_draft_product` →
  `routers/producer_claim.add_admin_product` (name, text, price only: the
  diet, allergen, ingredient and storage marks are hers and are not
  arguments; the product count is bound, so a product added since the
  preview refuses the confirm). `admin_add_draft_event` →
  `routers/events.create_event_for` (no alert on a draft; sign-up is the
  outside link when one is given, else none; the site's own form is refused,
  since it is hers to turn on and, when priced, a paid tool; the past-date and
  sign-up checks run at preview too). The city list is trimmed and
  de-duplicated before the preview, and refused on a nationwide draft or one
  that does not deliver. Order settings, products and the preview link are
  for a business page only, not an organizer's.
  `admin_create_draft_preview_link` → `share_links.mint_share_code`, the same
  14-day `/v/<code>` link as the /admin button; it returns the link and sends
  nothing. Its confirm binds the count of live preview links, so one token
  mints one link.
  Editing or removing (16/12/2026): `admin_update_draft_product` →
  `services/owner_products.apply_product_update` (name, text, price; the
  whole product is bound, so any edit since the preview refuses the
  confirm). `admin_remove_draft_product` →
  `routers/producer_claim.remove_admin_product` (the /admin delete; its photo
  is deleted too). `admin_update_draft_event` →
  `routers/events.update_event_row` and `admin_remove_draft_event` →
  `routers/events.delete_event_row`, the one update and delete path of the
  owner's and the admin's routes. A product or event of another business is
  "not found". `admin_set_draft_images` sets the logo and adds (at most 5 a
  call) or removes gallery pictures from https links: on the confirm,
  Cloudinary fetches each link into the admin's own folder, the way her
  upload is stored (`routers/upload.py`), so this server never opens the
  link; then `admin_update_producer_row` saves the list (cap 20) and deletes
  the removed pictures. A save that is refused deletes the copies it made.
  The links are copied side by side within 12 s (`PICTURES_WITHIN_S`), under
  the 20 s MCP deadline; past that nothing is saved, and a copy that ends later
  is deleted. A link added to the same draft in the last 30 minutes is named in
  the preview's `warning`, in case the first answer was lost.
  The remove and pictures tools say `destructiveHint`.
- **The steps that reach someone (chunk 3b-2, 11/12/2026).** The owner
  invite, the claim link, the publish with consent and the thank-you to a
  suggester are never done from the chat: Sapir chose "tap only outward
  actions" (a message, an invite or a live page cannot be taken back, and a
  prompt hidden in a lead's notes must not be able to send one). Each
  `admin_prepare_*` tool only reads, with `admin:read`: it runs the same
  refusals as the endpoint behind the button (`_load_invitable` and the
  photo gate and taken email for the invite, `create_claim_link`'s,
  `_ownerless_draft` / the photo gate / `assert_slug_decided` for the
  publish, the five of `thank_suggester`), without the row lock, and answers
  `ready`, the `problems`, what the press does and `open_url` (the edit
  page's `?tab=owner` tab, or /admin/outreach). It writes nothing: no
  token, link, stamp, mail or audit row. The consent tick is typed on the
  site by her, never by a tool. `tests/test_admin_mcp_outward.py` presses
  the real endpoint after each check, so a check and its button cannot
  drift apart unseen.
- Nothing here publishes or sends an email or a message, and nothing deletes a page. On an ownerless draft a tool may remove a product, an event or a gallery picture (`destructiveHint`).

- **Claude:** Settings → Connectors → Add custom connector →
  `https://mehamakor.co.il/api/mcp/admin`, sign in with the admin account and
  its passkey, approve. Her claude.ai connectors are what project threads use,
  so threads get the tools from there.
- **Why not an admin API key in the cloud environment:** a key never expires,
  is not tied to her passkey, and the sandbox proxy refuses POSTs to
  production anyway. OWASP's MCP cheat sheet and Stripe both steer to scoped,
  revocable OAuth access instead.
- **What big companies do, and what is copied:** GitHub's MCP server ships
  read-only mode and named toolsets (copied: read-only first, a fixed list);
  GitHub's lockdown mode treats content from other users as untrusted
  (copied: business, lead and suggester text is data, said in the
  instructions); Supabase recommends read-only and never production for
  agents (production is the point here, so the writes will be a short
  allowlist with preview and confirm).
- Tool names do not repeat the public server's (`admin_search_businesses`,
  `admin_get_business`): `OUTPUT_DOCS` is one map keyed by tool name.

**Switching it on in production (chunk 4).** Sapir said yes on 11/12/2026 to
switching it on once chunks 3b-1 and 3b-2 are in a production release. In
order:

1. The release with both chunks is live (`GET /api/health` shows its
   `git_sha`). Each production release still needs her own yes.
2. Railway, `believable-tenderness`, production environment, backend
   service: set `MCP_ADMIN_ENABLED=1`, then deploy the staged change so the
   service restarts with it. Nothing else changes.
3. Check: `GET https://mehamakor.co.il/.well-known/oauth-protected-resource/api/mcp/admin`
   answers 200 (404 while off).
4. Passkeys must be on in production, or no admin can approve the
   connection: /admin/settings shows «מפתח גישה לא זמין בסביבה הזאת» while
   `WEBAUTHN_RP_ID` / `WEBAUTHN_ORIGIN` are unset (seen there 11/12/2026).
   Set them on the same service (`mehamakor.co.il`,
   `https://mehamakor.co.il`), and she adds a passkey in /admin/settings and
   keeps its recovery codes. From then on every sign-in to that account asks
   for the passkey.
5. Sapir connects it in claude.ai as above, with her passkey (only she can).
6. A thread calls `get_admin_stats` and compares one counter with /admin.

To switch it off: delete the variable (or set it to anything but a true
value). That deletes every admin grant at boot, so switching it on again
needs a new approval with the passkey. Staging works the same way, with the
same variable in the staging environment.

## The customer server (MEH-2109)

`https://mehamakor.co.il/api/mcp/customer` is for a customer, to order from the
businesses inside the chat. It uses the same authorization server as the owner
server. The `resource` the app names at authorize decides who the connection is
for, and the grant records it (`oauth_grants.audience`). A customer grant names
no business.

| | |
|---|---|
| Switch | env `MCP_CUSTOMER_ENABLED`, off unless set. Off: 404 on the routes, a customer `resource` is `invalid_target`, existing customer tokens are refused, and a customer connection is deleted when its app next refreshes or exchanges a code (one not touched while off works again when the switch returns). The consent page has its customer variant (step 4: `/oauth/authorize` words a customer audience as her orders and lets an account with no business approve, `frontend/__tests__/OAuthAuthorizePage.test.jsx`). Her order tools (step 3) hold what the page promises: nothing is sent, cancelled or answered before she confirms in the chat (preview, then confirm, as on the owner server) |
| Scopes | `orders:read`, `orders:write`, `signups:write` (owner scopes are refused here, and the reverse) |
| Who may connect | any signed-in account. A verified phone is asked for when an order is sent, not at connect |
| Connections | one per customer × app, at most 10 per customer (least recently used goes) |
| Crossing | an owner's token answers 401 here and a customer's token answers 401 on `/mcp/owner`, also for a customer who owns a business (`tests/test_meh2109_customer_server.py`) |
| Tools | the public catalog tools, her order tools, and sign-ups and bags (below) |

Her order tools (`backend/app/services/mcp_customer_orders.py`,
`tests/test_meh2109_customer_order_tools.py`). The customer is the
connection's account; no tool takes a user, a name or a phone.

| Tool | Scope | Does |
|---|---|---|
| `list_my_orders` | `orders:read` | her orders, newest first: the rows «ההזמנות שלי» lists (`listed_clause`), each with her `punch_card` at that business when there is one |
| `get_my_order` | `orders:read` | one of them, each line with the add-ons she picked (MEH-4572); someone else's order and no order give the same answer |
| `send_order` | `orders:write` | sends an order through `create_order`, every check the site runs; name and phone from her account |
| `cancel_my_order` | `orders:write` | `buyer_cancel`, the site's cancel and its cutoff |
| `accept_order_change` | `orders:write` | `buyer_accept_change`; to refuse a change she cancels |

- **Preview, then confirm.** A write without `confirm` changes nothing and
  returns a `confirm_token` (`services/mcp_confirm_token.py`, shared with the
  owner server): an HMAC (purpose prefix `mcp-customer-confirm:`, so an
  owner's token never passes here) over the connection and the canonical
  arguments; for a send also the price she was shown (re-quoted at confirm,
  so a price changed since the preview makes it stale), for a cancel or an
  answer the order, its status and its last update. It lives 15 minutes.
  The preview prices the cart and runs every check sending runs
  (`check_order` in `services/product_order_create.py`, MEH-4620: slot,
  Shabbat, capacity, delivery city and day, weekday, lead time, daily stock,
  alcohol, minimum, the phone's caps), writing nothing; it shows each line,
  its price, the place and the slot in Israel time. A cancel or accept
  preview is refused when the move cannot happen.
- **One order per confirm.** The order's idempotency key is a UUIDv5 of the
  connection and the token, so a confirm retried after a lost answer replays
  the same order (`_replayed`) instead of sending a second. Past the site's
  10-minute replay window (the token lives 15), the tool finds the order
  that key made for her and answers «already sent» (MEH-4620).
- **Only a verified phone.** The chat cannot take a WhatsApp code, so only an
  account whose phone is verified can send (MEH-3680's codeless path); the
  others are sent to `/settings`. From the 4th order to her phone in an hour
  the site asks for a code again, and the tool sends her to the business page.
- **The app is recorded.** `product_orders.via_app` gets the grant's client
  name; `source` stays `site`, so the order lands in the same queue the
  business approves today.
- **What the app does not get:** her masked phone and the seller's id number
  (both on the site).

Sign-ups and surprise bags (`backend/app/services/mcp_customer_signups.py`,
`tests/test_meh2109_customer_signups.py`). All three need `signups:write`, a
scope of its own, so a connection she approved for orders cannot book a place;
it is told to connect again. All three need a verified email.

| Tool | Does |
|---|---|
| `sign_up_for_event` | the site's event sign-up (`sign_up_for_event` in `routers/registrations.py`): capacity, waitlist, emails |
| `sign_up_for_experience` | the same for a workshop; one with dates answers with the dates to choose from, one «בתיאום מראש» records her interest |
| `reserve_rescue_bag` | `services/rescue_writes.reserve`: every check the site's reserve runs; the answer carries her pickup code |

- **Name, phone and email from her account**, never an argument, and the
  preview shows what the business will receive.
- **The site's robot check (Turnstile) is not run here.** Her connected
  account and her yes stand in for it, with 3 sign-ups an hour and 10 a day to
  one address (the site's numbers, counted apart from the site's own limit).
- **No cancel link in an answer.** A registration's cancel token is in her
  email only.
- **A repeated confirm books nothing twice**, also after she cancels: the token
  covers her earlier sign-ups or reservations of the item. A waitlisted
  customer takes a freed place with a new preview.
- A bag preview runs every check reserving runs (`refuse_reservation`), and
  says whether the business asks for payment first. The business sees the
  pickup code only.
- There is no cancel tool for a sign-up or a bag; she cancels from the email
  or «ההזמנות שלי».
- The assistant's name is not stored on a sign-up or a bag (no column).
| Ends | the same as an owner connection except the business check: revoke, block, password change, sign out everywhere; the switch suspends it (see Switch) |

## Token budget: rules for every tool (Topaz 19/12/2026)

Every word a tool sends is paid for on every call. A new or changed tool
follows these, from Anthropic's «Writing effective tools for agents» and what
large servers (GitHub, Cloudflare) did:

1. **The answer is the cost, not the description.** Claude Code sends the
   model only `name`, `description` and `inputSchema`; `outputSchema` (our
   field docs) never reaches it. So a field whose meaning matters goes in the
   tool's `description` or in the answer itself, not only in
   `mcp_output_docs.py` (or `mcp_output_docs_owner.py`).
2. **Size budget.** An answer stays under `MAX_RESULT_BYTES` (20 KB,
   `services/mcp_protocol.py`). The test suite fails any tool call over it;
   production logs `mcp result over budget`.
3. **Page by default.** Lists take `limit` (small default) and return
   `next_cursor` / `next_offset`; never «all rows».
4. **Only fields the model acts on.** No internal ids it can't use, no image
   sizes or MIME types, no copy of what an earlier field says.
5. **Nulls.** A read tool (`readOnlyHint`) drops null fields inside its
   answer. A null that is an answer («no limit», «free», «every day») stays:
   its line in `mcp_output_docs.py` or `mcp_output_docs_owner.py` says so in words `_MEANINGFUL_NULL`
   knows; add the word there if it is new. `[]` (none) is never dropped.
6. **Write tools answer in full.** A preview's null means «will be cleared»
   and must show; write tools are never compacted.
7. **Short errors that say what to fix.** One sentence and the allowed
   values; `ERROR_TEXT_MAX` caps the length.
8. **Fewer, wider tools.** Before adding a tool, check whether an argument
   on an existing one does it; a client without tool search loads every
   definition up front.
9. **Descriptions: what it does, when to use it, the one safety rule.**
   Not the field list (that is the answer) and not the history (that is the
   code comment).

10. **Card fields stay out of the text.** A tool drawn as an MCP Apps card
    sends `image`, `lat`, `lng` in `structuredContent` (the card) and not in
    the text the model reads (`_CARD_ONLY_FIELDS`).
11. **Fewer tools on request.** `?tools=read` on the server URL lists only
    the read-only tools, `?tools=a,b` only those names (as GitHub's server
    does), for a client without tool search. Calls still reach every tool.
12. **Measure.** `scripts/mcp/agent_questions.py` prints the tokens each real
    question cost, beside right/wrong (the eval step of Anthropic's
    mcp-builder skill). Run it before and after a change to the tools.

## A new feature reaches the agents (Sapir 26/12/2026)

`tests/test_meh2109_agent_actions.py` reads every route the app serves (admin
and public reads aside) and fails on one that `tests/agent_actions.tsv` does
not decide: `tool:` with the tool that does it, or `no:` with the reason. A
field added to a form an agent already fills goes into the tool or into
`tests/agent_action_fields.tsv`. What was open on 26/12 is frozen in
`tests/agent_actions_frozen.txt`; a new feature can't be left open.

The dashboard assistant and the owner server run one tool list
(`services/mcp_owner_tools.py`), so a tool built once reaches both. Tools
stay hand-written and are not generated from the API: a new field can be a
claim («gluten free»), so a person writes its description or its reason.

## Decisions and why

- **The route reads the body; the SDK gets it replayed (outage 07/12/2026).**
  sentry-sdk's FastAPI integration reads the request body before the route
  runs. The SDK used to read it again from the raw ASGI `receive`, which had
  nothing left, so on production (Sentry on) every MCP call hung until the
  client gave up, holding a bulkhead slot, and `/api/mcp` answered 503
  «עמוס». `serve()` now awaits `request.body()` (Starlette caches it) and
  `_SdkResponse` hands it to the SDK as the first `receive` message
  (`services/mcp_sdk.py`). `tests/test_mcp_sentry_body_replay.py` runs the
  real route with Sentry on, in its own interpreter. Same family:
  getsentry/sentry-python#1573.
- **No clients table.** A dynamically registered `client_id` carries its own
  name and redirect URIs, HMAC-signed with the app secret (purpose prefix
  `oauth-dcr:`); a CIMD client is read from its URL. Nothing is stored until an
  owner approves, so anonymous registrations cannot fill a table.
- **An allowlist of apps**, like Square's remote MCP server
  ([docs](https://developer.squareup.com/docs/mcp)). A consent screen for any
  app on the internet is a phishing surface (OWASP MCP cheat sheet). Another
  app is one line in `REDIRECT_URIS` / `CIMD_HOSTS` / `CIMD_URLS`
  (`backend/app/services/oauth_clients.py`). The allowlist is by exact
  callback URI, not by origin: an open redirect anywhere else on claude.ai or
  chatgpt.com must not be able to receive a code. Sapir 08/12/2026: «רק את
  הגדולים» — Claude, ChatGPT, Perplexity, Gemini; not Le Chat, and the
  consumer Copilot cannot add a server. Antigravity (Google) joined on
  26/12/2026: its two published callbacks, and one exact CIMD document.
- **The name she sees comes from the callback**, never from the client's own
  `client_name` (`app_name_for`): a client cannot call itself «מהמקור» while
  its codes go elsewhere. The consent screen's «תחזרו אל» names
  gemini.google.com for Gemini, not Google's relay host (`return_host`).
- **A refused app is not lost.** A registration refused for its redirect URIs
  is logged and put in the 08:00 admin digest, one line per app and host, at
  most 5 at a time (`backend/app/services/oauth_refusals.py`).
- **Rate limit per connection.** `POST /mcp/owner` is 120/min keyed on the
  token's hash: every owner's calls arrive from the same few egress IPs of
  Claude or ChatGPT, so a per-IP limit would be one limit shared by all.
  A client that sends a new made-up token every call gets a new bucket each
  time, and that is accepted (MCP audit, 04/12): a token without the
  `mhk_at_` prefix is refused before any query, one with it costs one indexed
  lookup, and the tokens are 256-bit random, so there is nothing to guess.
  A per-IP budget of refused tokens was built and dropped: checked before the
  lookup it lets one client lock out every owner on a shared IP; checked after,
  it saves no work and turns an expired owner's 401 into a 429, so her app
  never refreshes.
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
| `backend/app/services/mcp_owner_order_edit.py` | `edit_order_items` |
| `frontend/app/[locale]/oauth/authorize/` | the consent page |
| `tests/test_owner_mcp_oauth.py` | the whole connection, end to end |
| `tests/test_owner_mcp_orders.py` | the order tools: ownership, the confirm token, no phone |
