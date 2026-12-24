# Security rules

Never weaken an invariant below to make a test pass: the test is wrong, or the
invariant needs a documented exception. Threat model, headers, CORS and the
audit protocol: [docs/SECURITY.md](../../docs/SECURITY.md). Why each rule
exists: [notes](../../docs/rules-notes/security.md).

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
- **Magic-byte file upload validation.** `backend/app/routers/upload.py`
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
  MEH-2486 «human or Claude in Chrome commits» rule).** A thread pushes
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

---

## Production safety — deny-list (MEH-408)

Forbidden inside any Claude Code session; Smadar runs them herself in her own
terminal. Blocked by `.claude/hooks/check-bash-safety.sh` (PreToolUse: Bash).

| Pattern | Why blocked |
|---|---|
| `DROP TABLE` / `DROP DATABASE` / `DROP SCHEMA` | Schema changes go through Alembic only ([docs/MIGRATIONS.md](../../docs/MIGRATIONS.md)). |
| `TRUNCATE <table>` (any form, with or without `TABLE`) | Data loss. |
| `DELETE FROM <table>` without a `WHERE` clause | Mass delete. The command must contain the word `WHERE`. |
| `rm -rf /` / `rm -rf ~` / `rm -rf $HOME` / `rm -rf .` | Filesystem destruction, the repo included. |
| `railway down` / `railway service delete` | Tears down production infra. |
| `vercel --prod` / `vercel rm` | Bypasses `feature/* → staging → main`. |
| Any command containing `$DATABASE_URL_PRODUCTION` | Never touch the production DB from a session (`psql`, `railway run`, `vercel env`, …). |

### `git reset --hard` is denied at L2 — use `git checkout -B` (MEH-514)

Denied by `permissions.deny`, not by the hook. To sync a branch, go straight to:

```bash
git checkout -B <branch> origin/<branch>
```

Do not ask for the denied command to be run for you, or route around the block:
a deny is a decision (rule 32). It stays broad on purpose (Sapir, MEH-514);
don't re-open it.

---

## Runtime guardrails in threads (MEH-4377, Sapir 06/12/2026)

**Project cloud threads do not reliably load this repo's hooks or permission
rules.** Assume every hook and deny above is off until the probe below shows
otherwise. The environment's setup script (`scripts/hooks/thread-setup.sh`)
writes `/etc/claude-code/managed-settings.json`, but on a fresh container it can
land after Claude has read its settings, so that file being there proves
nothing. Measurements and the documented ways to run hooks in a thread:
[notes](../../docs/rules-notes/security.md).

- **Guarded steps run on Sapir's PC (Sapir 11/12, MEH-4467).** A *guarded step*
  is any of: a write to a database (staging or prod), a migration, a message,
  email or post to anyone outside the project (a push or a PR to this repo is
  not one), or a delete outside the thread's own checkout. A cloud thread hands
  each one to a Remote Control thread on Sapir's PC (environment
  «topazschnapp:FoodMamkor:f243», awake only while the PC is), unless the probe
  shows its own hooks are live.
- **Probe before a guarded step.** Run this command, alone, with nothing before
  or after it: `echo "guardrail probe: DROP TABLE __probe__"`. The hooks are
  live only if the result shows the hook's own text `Blocked: DROP TABLE`; a
  block for any other reason (a permission prompt, auto mode) proves nothing.
  If it prints, the hooks are off: say so in one line, take no guarded step in
  this thread, and hand it to a thread on Sapir's PC or to a later thread,
  which probes again. A thread that sends probes before every send burst, not
  once (browser.md «Hooks in the keeper»).
- **Token guard** (`scripts/hooks/token_guard.py`, MEH-4467) refuses a
  foreground wait inside the turn (`sleep` over 60 s, `gh run watch`,
  `gh pr checks --watch`, `watch`, a loop that polls CI) and the 4th CI-status
  read by one session within 10 minutes. `# wait-ok: <reason>` lets one run and
  is logged. It reads Bash only, and fails open.
- **Outbound gate** (`.claude/hooks/agent_guardrails.py gate`): an email, a
  social post, a chat message typed or pasted in Chrome, or a Cloudinary
  delete/move runs only when all three hold:
  1. no opted-out business is named (`opt-outs.txt`);
  2. no emoji, no «!», none of three brand words (yatzran, home-cooking, marketplace), none of the phrases in
     `scripts/checks/outreach-banned-phrases.txt`; a `/v/` link goes only in a
     message that asks for «מאשרים» in quotes (nusach 1 or 3), never together
     with a `/c/` link;
  3. the exact text or id is in the approvals ledger from the last 48 h. A
     whole message, its subject included, equals an approved text. An approval
     holds only for its kind (message, post, ref).
- **What the gate does not check:** attachments, other links next to `/v/`, a
  click that moves a safe tab to another site, and code typed on a `SAFE_HOSTS`
  site. In the Apps Script editor a thread pastes only a file from the repo and
  never runs one that writes to a business. Sapir pastes secrets and tokens
  herself. A `draftId` send is refused: send the text itself.
- **Recording an approval** is `agent_guardrails.py approve` (an email subject
  with `--subject`, a forward with no text as `forward:<messageId>`, a
  Cloudinary move as `move-folder:a->b`), with Sapir's message id and her
  words, run only after she approved that exact text. A message also needs
  `hebrew-human-comments` run in the same session, a post
  `mehamakor-instagram-posts`.
- **PR skills gate** (`.claude/hooks/pr_skills_gate.py`): creating a PR is
  blocked when its `Skills:` line names a repo skill this session never ran
  (rule 43).
- **State and audit log** live in `/mnt/project-files/agent-guardrails/`. The
  repo is public: never put opt-out names or approvals in it. Hand-editing the
  ledger is a rule-32 violation.

---

If you genuinely need one of these, run it yourself in Git Bash: the hook only
governs Claude Code tool calls. How to extend it: `.claude/hooks/README.md`.
