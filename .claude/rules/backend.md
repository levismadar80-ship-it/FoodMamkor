---
paths:
  - "backend/**/*.py"
---

# Backend rules

FastAPI + SQLAlchemy + Pydantic patterns. Deeper decisions (why no
PostGIS, why Resend, why the Anthropic `http_client`) live in
[docs/LOCKED_DECISIONS.md](../../docs/LOCKED_DECISIONS.md). Full schema
and endpoint reference: [docs/DATA.md](../../docs/DATA.md).

---

## Stack

FastAPI + SQLAlchemy ORM + Pydantic v2 + PostgreSQL on Railway.

---

## No PostGIS

Distance queries use the **Haversine formula in raw SQL** against
`producer_locations.lat` / `producer_locations.lng` float columns — the
nearest row per business (`producer_queries.py::haversine_min_km`, MEH-1402),
with **no fallback** to the legacy `producers.lat/lng` mirror since MEH-1938
chunk 5a (the mirror carries a `LEGACY` marker ahead of its drop). PostGIS is not
installed on Railway's stock PostgreSQL — adding it would break the
deploy. **Never add PostGIS.** `scripts/checks/prose-rules-guard.sh` (R4) fails a geoalchemy2 import,
a postgis `CREATE EXTENSION` or a postgis/geoalchemy dependency. _(Platform claim,
as of 2026-08-03 and unverifiable from the sandbox, which cannot reach Railway.)_

---

## Anthropic client init

**Never build a client yourself: call `ai_client.build_client(tag, timeout_s=…,
max_retries=…)`** (`backend/app/services/ai_client.py`), both chosen by how long
a person waits. It passes `http_client=anthropic.DefaultHttpxClient()`, always:
since anthropic 1.0 a plain `httpx.Client` raises `TypeError` at construction,
and the SDK's own default waits 600 s x 3 tries inside the open DB transaction.
Enforced by `tests/test_anthropic_http_client.py` (a second builder fails, and
each client is built for real) and `tests/test_meh4443_outside_call_timeouts.py`.

```python
build_client("[reviews]", timeout_s=FAST_TIMEOUT_S, max_retries=FAST_MAX_RETRIES)
```

Don't "clean up" the
kwarg — AI features silently break (the error is caught by the fail-open
path, so there's no 5xx warning you). Full trap:
[docs/LOCKED_DECISIONS.md](../../docs/LOCKED_DECISIONS.md).

---

## AI fail-open

If `ANTHROPIC_API_KEY` is missing or any Anthropic call raises:
- moderation lets the item through as if `APPROVED` (a review stores no
  verdict, NULL, so its next save re-checks — MEH-2390)
- chat returns a friendly Hebrew "offline" message

Never crash the user flow on AI failure. This is the mechanism that
masks the Anthropic `http_client` bug above — be careful when modifying
either surface.

---

## Email via Resend (not SMTP)

Railway blocks outbound SMTP (`25`/`465`/`587`; as of 2026-08-03, unverifiable
from the sandbox). All email goes through
`backend/app/services/email.py` → `send_email()` → Resend HTTP API.
Fail-open if `RESEND_API_KEY` is unset. **Never revert to `smtplib`.** An `import smtplib` in `backend/app` fails
`scripts/checks/prose-rules-guard.sh` (R4).

---

## Docs update rule (workflow rule 12)

Which doc a backend PR updates is the one table in workflow.md rule 11
(DATA.md, `.ai/diagrams/`, STATE_MACHINES, SYSTEM_MAP).
- **MCP tools:** a new or changed tool follows «Token budget» in [docs/MCP.md](../../docs/MCP.md) (answer ≤ 20 KB, paged, nulls, short errors, card fields, `?tools=`).
