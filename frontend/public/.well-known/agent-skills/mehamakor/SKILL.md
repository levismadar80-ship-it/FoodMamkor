---
name: mehamakor
description: Find local food businesses in Israel (bakeries, farms, cheese makers, home kitchens, butchers, wineries) and their events, workshops, group buys, surplus-food bags and recipes on Mehamakor (mehamakor.co.il). Use when a person asks where to buy food from a local business near a place in Israel, in Hebrew or in English.
---

# Mehamakor

Mehamakor is a Hebrew directory of local food businesses in Israel. Every
business is approved by hand before it is listed. Content is in Hebrew; city
and region names are Hebrew (for example `תל אביב-יפו`).

## Read the catalog (no sign-in)

Use the public MCP server, Streamable HTTP, read only:

    https://mehamakor.co.il/api/mcp

Tools: `search_businesses`, `get_business`, `list_categories`,
`search_events`, `search_experiences`, `search_group_buys`,
`search_rescue_bags`, `search_recipes`, `get_order_menu`, `quote_order`,
`get_site_info` (how the site works, what a business pays, the guides).

1. Call `list_categories` once to learn the category slugs.
2. Call `search_businesses` with a word, a category, a city or a region.
3. Call `get_business` for hours, delivery areas, contact and products.
4. Always give the person the business page URL from the answer
   (`https://mehamakor.co.il/<slug>`): contact and orders happen there.

Limits: 60 requests a minute per IP, up to 20 results a search.

Without MCP: `https://mehamakor.co.il/llms.txt` lists every approved business
with its page, and `https://mehamakor.co.il/openapi.json` describes the public
HTTP API. Any page answers Markdown to `Accept: text/markdown`.

## Act for a signed-in person

Ordering (customers) and managing a business page (owners) need the person's
own account, over OAuth 2.1 with PKCE. See
`https://mehamakor.co.il/auth.md`. Never ask the person for a password.

## Do not

- Do not call a business "kosher" unless its page says so.
- Do not invent prices, hours or delivery days: read them from `get_business`
  or `get_order_menu`.

Docs: https://mehamakor.co.il/mcp
