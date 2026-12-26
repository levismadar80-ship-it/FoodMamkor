# Directory: `backend/app/routers/`

## Purpose
FastAPI route handlers grouped by domain (producers, auth, admin, etc.).
Each module declares one `APIRouter`; registration happens centrally in
`backend/app/router_registry.py`.

## Canonical pattern
`backend/app/routers/producers.py:1-50` — the reference shape for any
new router:
- imports order: stdlib → third-party → `app.auth` → `app.database` →
  `app.models` → `app.rate_limit` → `app.schemas.schemas` → `app.services.*`
- `router = APIRouter(tags=["<domain>"])` at module scope
- per-route stack: `@router.<verb>("/path", response_model=…)` →
  `@limiter.limit("N/window")` → handler taking `request: Request` first,
  then `body`, then `user = Depends(<auth-dep>)`, then `db: Session = Depends(get_db)`

## Conventions specific to this dir
- **Auth deps** (`backend/app/auth.py`): `get_current_user:222`,
  `get_current_user_optional:271`, `get_current_user_lenient:311`,
  `require_admin:344`, `require_verified_email:374`. Order matters — see
  Workflow regression rule 6.
- **Optional auth is a THREE-state contract (MEH-1627).** Picking the wrong
  dep is silent, so pick deliberately:

  | Dep | No Bearer | Valid | **Invalid / expired** |
  |---|---|---|---|
  | `get_current_user_optional` | `None` | `User` | **401** (client refreshes + retries) |
  | `get_current_user_lenient` | `None` | `User` | `None` (403 still raised for blocked) |

  **Default to `_optional`.** `_lenient` exists for exactly one situation:
  the caller physically cannot retry — fire-and-forget telemetry sent via
  `navigator.sendBeacon` / `fetch(keepalive:true)` as the tab unloads, which
  has no response handler, so a 401 loses the event outright. Only the three
  beacon endpoints in `producers.py` qualify: whatsapp-click, contact-click and
  `/producers/{id}/view` (MEH-2159). Reaching for `_lenient`
  to quiet a 401 anywhere else re-creates the MEH-1627 bug: an expired token
  silently downgrades a logged-in user to anonymous, and the handler then
  takes its anonymous branch — which is how a producer upgrade turned into an
  unrecoverable 422. `scripts/checks/prose-rules-guard.sh` (R2) fails any other use.
- **Rate limiting**: always via `from app.rate_limit import limiter`;
  per-route limits, never inline (`.claude/rules/security.md`).
- **Schemas**: pure-Pydantic models in `backend/app/schemas/` (one module per area; shared validators in `schemas.py`, which re-exports every name)
  per ADR-006 R1. Do not declare request/response models inline in router
  files — relocate via the same package.
- **Error copy (MEH-1943)**: a new error a person reads is
  `detail=api_error_detail("<code>", "<עברית>", **params)` (`backend/app/api_errors.py`)
  plus `error.api.<code>` in `frontend/messages/he.json` and `en.json`. The site
  renders the key for every `detailToMessage` call (`ApiErrorCopyBridge`); the
  `message` is a plain fallback for MCP servers, API clients and server code, need
  not equal he.json, and holds only `{name}` placeholders that `params` carries.
  `scripts/checks/backend-error-copy-guard.sh` fails a raw Hebrew detail that quotes a
  UI label, carries an English word or lists internal values, and a file whose count of
  raw Hebrew details rises above its baseline.
- **Hebrew errors (existing)**: `raise HTTPException(status_code=…, detail="<עברית>")`.
  Use feminine grammar unless the surface is a functional UI string
  (gerund) — see brand voice in `.claude/rules/workflow.md` § brand voice.
  A non-Hebrew literal `detail=` here fails `scripts/checks/prose-rules-guard.sh` (R1); a machine-facing
  answer goes in `scripts/checks/hebrew-detail-allowlist.tsv` with its reason.

- **A new route (not admin, not a public read) is decided for the AI agents** in `tests/agent_actions.tsv` (a tool, or why not);
  `tests/test_meh2109_agent_actions.py` fails without it (docs/MCP.md «A new feature reaches the agents»).

## Gotchas
- An Anthropic client comes only from `services/ai_client.build_client` (MEH-4467).
  `anthropic.DefaultHttpxClient(timeout=…)` must be passed to
  the Anthropic SDK explicitly, with a timeout (MEH-4443) — since SDK 1.0 a plain `httpx.Client` raises TypeError
  (httpx2), and fail-open hides it (`.claude/rules/backend.md`).
- Resend, never SMTP — Railway blocks ports 25/465/587
  (`.claude/rules/backend.md`).
- Rate-limit key uses `X-Real-IP` not `request.client.host` (MEH-256;
  Railway proxy strips client IP).
- AI fail-open never bypasses auth (`.claude/rules/security.md`).
- A route is plain `def` unless it awaits something (`await file.read()`,
  `await request.body()`, an async client). An `async def` route runs every
  request-session DB call off-loop through `run_db_worker` (asyncio) or
  `run_db_worker_anyio` (formerly `run_in_threadpool`, same AnyIO limiter).
  Keep those executor lanes separate; the default executor also serves work
  needed by requests that already hold a DB connection. Both helpers drain
  started work before cancellation can close its Session. This does not make
  holding a connection across external awaits safe under overload (MEH-4715).
  After a commit,
  read ids before it, not after:
  an expired row reloads on the loop. `tests/_db_loop_guard.py` fails a
  statement run on the loop in any route test.

## Cross-refs
- `backend/app/router_registry.py` — central registration site.
- `backend/app/auth.py` — JWT, fingerprint binding, deps.
- `backend/app/rate_limit.py` — slowapi limiter instance.
- `.ai/diagrams/api-routes.md` — the route map (Workflow rule 12). The full path list is `docs/DATA.md`, enforced against `backend/openapi.json` by `scripts/checks/api-docs-route-guard.sh` (MEH-3192).
