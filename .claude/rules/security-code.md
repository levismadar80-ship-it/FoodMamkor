---
paths:
  - "backend/**"
  - "tests/**"
  - "docs/SECURITY.md"
  - "docs/route-access-public.tsv"
  - ".github/**"
  - ".mergify.yml"
  - ".claude/agents/**"
  - "frontend/middleware.*"
  - "frontend/next.config.*"
---

# Security rules for code

Never weaken an invariant below to make a test pass: the test is wrong, or the
invariant needs a documented exception. Headers, CORS and the audit protocol:
[docs/SECURITY.md](../../docs/SECURITY.md). Why each rule exists:
[notes](../../docs/rules-notes/security.md).

---

## Invariants

- **JWT secret from env.** `JWT_SECRET_KEY` (or `SECRET_KEY`) is required in
  production: missing or blank raises `RuntimeError` at boot (`_load_settings`
  in `config.py`). Ephemeral in dev only. HS256. **15-minute access token,
  14-day refresh** (`config.py`). `get_current_user` (`auth.py`) also enforces
  the `scope` claim, `token_version`, password-change invalidation and the
  fingerprint. Do not weaken any of these to lengthen a session.
- **Rate limiting via slowapi** (`backend/app/rate_limit.py`). Per-route limits
  are set in the router file, not inline.
- **Nothing grows without bound (MEH-3022).** Every non-admin write route has
  `@limiter.limit`; every list in a request body has `max_length`; every table
  with a FK to `producers.id` has a cap in `backend/app/limits.py`
  (`enforce_cap`, 409 + Hebrew) or an `OWNED_TABLE_EXEMPT` reason. A rate limit
  is not a cap. Held by `tests/test_meh3022_resource_caps.py`.
- **Every open write says what stops a robot (MEH-4467):** `require_human`, or
  a reason in the third column of `docs/route-access-public.tsv`
  (`tests/test_meh4454_route_access_map.py`).
- **IDOR ownership checks with admin override.** Every PUT/DELETE/PATCH of a
  resource checks `resource.owner_id == current_user.id` OR
  `current_user.role == "admin"`. No exceptions.
  `tests/test_write_routes_use_caller.py` fails a route that ignores the caller;
  it is a floor, not proof that the comparison is right.
- **Magic-byte file upload validation.** `backend/app/services/image_upload.py`
  validates the first bytes, not only the extension or MIME header.
- **Security headers + CSP.** CSP is strict; Google GSI and Cloudinary need
  explicit allowlist entries.
- **AI fail-open does not bypass auth.** A missing `ANTHROPIC_API_KEY` degrades
  AI features, never the auth layer.
- **Sub-agent `tools:` is advisory, not enforced.** A sub-agent can call tools
  its frontmatter does not list. Enforcement is `permissions.deny` in
  `.claude/settings.json` (L1) and `PreToolUse` hooks (L2); never store a
  security boundary behind `tools:`. Per-agent gating in hooks is feasible but
  not pursued; a concrete need opens a new card
  ([investigation](../../docs/agent-permissions-investigation.md)).
- **Workflow changes are ordinary PRs (Sapir 21/12/2026, MEH-4766; replaces the
  MEH-2486 "human or Claude in Chrome commits" rule).** A thread pushes
  `.github/workflows/**` on a feature branch; never to staging or main
  directly, never through Sapir's Chrome, and never writes `.github/**` through
  the Contents API to get around a deny. The gate at merge time is `Workflow
  lint` (actionlint + zizmor, a Mergify queue condition for any PR that touches
  `.github/workflows/**`, `.github/actions/**` or `.mergify.yml`). CODEOWNERS
  names Sapir on `/.github/` and `/.claude/`, but the rulesets of staging and
  main do not require a code-owner review, so it blocks nothing. While
  `permissions.deny` lists `.github/workflows/**` (Sapir-only, rule 32), auto
  mode refuses the edit: ask her once on a card, go ahead on her yes. Hooks,
  `settings.json` and the lint config wait for Sapir's word. No new patch docs
  for workflows; a `pending` row in the old register is applied in a PR and
  moved to `applied` (`patch-register-guard.sh`).

---

## When a PR touches `auth.py` / `upload.py` / permissions

Before the rule-5a review, a **web-search CVE check**; its findings go in the
PR description. The built-in **`/security-review`** also runs on the branch,
for these files and for `backend/app/routers/**`: findings in the PR body, or
the line `/security-review: no findings`. It adds to the rule-5a review, never
replaces it (MEH-2334).
