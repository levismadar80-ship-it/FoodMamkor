# MEH-2109 ora phase 1: local run of the agent-facing responses (07/12/2026)

No rendered pixel changes in this PR. The only files under `frontend/app` are a
JSON route (`openapi.json/route.js`); the rest is middleware, JSON-LD, llms.txt
and static `.well-known` files. So the evidence is the responses, captured
against `next build` + `next start` (port 3100) with the backend on uvicorn
(port 8000, local Postgres).

| Request | Result |
|---|---|
| `GET localhost:8000/openapi-public.json` | 200 |
| `GET localhost:3100/openapi.json` | 200, body starts `{"openapi":"3.1.0","info":{"title":"Mehamakor public API",...` |
| `POST localhost:3100/mcp` with `Accept: application/json, text/event-stream`, `tools/list` | 200, JSON-RPC result with the tool list (`Search local food businesses` first). Proves the middleware rewrite then the `/api` rewrite reach the backend. |
| `GET localhost:3100/mcp` with `Accept: text/html` | 200, the HTML docs page (`<html lang="he" dir="rtl"`) |
| `HEAD localhost:3100/` | `Link` header includes `</openapi.json>; rel="service-desc"` |

The Link type was changed to `application/vnd.oai.openapi+json` after this run
(reviewer finding); the vitest suite covers the new value.
