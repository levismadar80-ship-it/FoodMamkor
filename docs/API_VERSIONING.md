# Versioning and deprecation: the public API and the MCP servers

> MEH-4552, 10/12/2026. Covers what outside developers and AI agents call: the
> public catalog API (`/openapi.json`, `docs/api/catalog-v1.openapi.yaml`), the
> public MCP server (`/api/mcp`) and the owner MCP server (`/api/mcp/owner`).
> Internal routes the site's own frontend calls are out of scope: they ship
> together with the frontend in one release.

## The rule

| Change | Allowed | What ships with it |
|---|---|---|
| Adds something: a new route, a new optional query parameter, a new field in an answer, a new MCP tool, a new optional tool argument | Always, any release | Nothing extra. Clients must ignore fields they don't know |
| Breaks something: removes or renames a route, field, tool or argument; changes a field's type or meaning; makes an optional argument required | Only after **at least 90 days** of notice | The steps below |

`API-Version: 1` is sent on every answer (`backend/app/middleware.py`, MEH-2109).
It moves to `2` only if a breaking change cannot be done side by side (a new
route or tool next to the old one). Side by side is the default.

## Retiring a route (HTTP)

1. Ship the replacement first.
2. Mark the old route with `deprecated=True` and the
   `deprecated_route(since=…, sunset=…, successor=…)` dependency from
   `backend/app/deprecation.py`. Every answer then carries `Deprecation`
   (RFC 9745), `Sunset` (RFC 8594) and `Link: <successor>; rel="successor-version"`,
   and `/openapi.json` shows the route as deprecated. The helper refuses a
   sunset less than 90 days after `since`.
3. Write the change and the sunset date in `docs/DATA.md` and on `/mcp`.
4. Remove the route only after the sunset date, in its own PR.

## Retiring an MCP tool or argument

MCP has no response headers a client reads, so:

1. Add the replacement tool or argument first.
2. Start the old tool's description with `Deprecated: use <new> instead. Removed after <date>.`
   Keep it working until that date (at least 90 days).
3. Publish a new version of the registry entry (`docs/mcp/server.json`): any
   change to the tool list or a tool's description bumps the version, or the
   directories keep showing the old one. The release checklist carries this
   line (`docs/RELEASE_CHECKLIST.md` §ו׳).

## Why 90 days

Long enough for a developer who checks monthly to see it twice; short enough
for a one-person project to carry an old route. Stripe and GitHub give longer
notice for paid APIs; this API is free and read-only, so 90 days is the floor,
not a promise of more.
