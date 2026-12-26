# Security rules

All invariants below — never weaken any of them to "make a test pass".
If a test needs one of these disabled to pass, the test is wrong or the
invariant needs a new exception documented separately; don't quietly
lower the bar.

Pre-trim text (13/11): [docs/rules-history/2026-11-13/security.md](../../docs/rules-history/2026-11-13/security.md).
Full threat model, header list, CORS config, and 3-step audit protocol:
[docs/SECURITY.md](../../docs/SECURITY.md).

---

## Invariants

- **JWT secret from env.** `JWT_SECRET_KEY` (or `SECRET_KEY`) is
  **required** in production — a missing or blank secret raises `RuntimeError` at
  boot (`_load_settings` in `config.py`), it does not fall back. Ephemeral
  in dev only (same function, the branch after the `RuntimeError`). HS256 (`algorithm` in `config.py`).
  **TTL: 15-minute access token** (`access_token_expire_minutes`), 14-day refresh
  (`refresh_token_expire_days`, both in `config.py`). The access token also carries a `scope` claim, a
  `token_version` counter, password-change invalidation and a fingerprint
  binding, all enforced in `get_current_user` (`auth.py`: `_validate_access_scope`,
  `_check_password_change_invalidation`, `_check_token_version`,
  `_check_fingerprint`). Do not
  weaken any of these to lengthen a session.
- **Rate limiting via slowapi.** See `backend/app/rate_limit.py`.
  Per-route limits are set in the router file, not inline.
- **Nothing grows without bound (MEH-3022).** Every non-admin write route
  carries `@limiter.limit`; every list in a request body carries
  `max_length`; every table with a FK to `producers.id` has a per-business
  cap in `backend/app/limits.py` (`enforce_cap`, 409 + Hebrew) or an
  `OWNED_TABLE_EXEMPT` reason. A rate limit is not a cap — 60/hour is 1,440
  a day. `tests/test_meh3022_resource_caps.py` walks the whole app and fails
  on a new route, list or table that has neither.
- **Every open write says what stops a robot (MEH-4467):** `require_human`, or a reason in
  the third column of `docs/route-access-public.tsv` (`tests/test_meh4454_route_access_map.py`).
- **IDOR ownership checks with admin override.** Every resource mutation
  (PUT/DELETE/PATCH) must check `resource.owner_id == current_user.id`
  OR `current_user.role == "admin"`. No exceptions.
- **Magic-byte file upload validation.** `backend/app/routers/upload.py`
  validates the first bytes of the file, not just the extension or MIME
  header.
- **Security headers + CSP.** Full header list in
  [docs/SECURITY.md](../../docs/SECURITY.md). CSP is strict — Google GSI
  and Cloudinary require explicit allowlist entries.
- **AI fail-open does not bypass auth.** Missing `ANTHROPIC_API_KEY`
  degrades AI features, never the auth layer.
- **Sub-agent `tools:` is advisory, not enforced.** Per MEH-363
  (PROBE-1) and MEH-425 (Phase 1), the harness does not gate on the
  `tools:` frontmatter in `.claude/agents/*.md` — a sub-agent declared
  with `tools: Bash(npm:*), Read, Grep, Glob` can still call `Edit`
  and the edit lands. Real enforcement: `permissions.deny` in
  `.claude/settings.json` (L1) plus `PreToolUse` hooks (L2). Never
  store a security boundary behind `tools:`. MEH-425 also established
  that `agent_id` and `agent_type` ARE exposed to L2 hooks, so
  per-agent gating at the hook layer is feasible. Phase 2 (building
  it) is not pursued: no agent here needs a narrower boundary than L1 + L2
  already give every agent (Sapir 01/12/2026, MEH-3742). A concrete need
  opens a new card. See [docs/agent-permissions-investigation.md](../../docs/agent-permissions-investigation.md).
- **Workflow changes are ordinary PRs (Sapir 21/12/2026, MEH-4766; replaces the
  MEH-2486 «human or Claude in Chrome commits» rule).** Measured 21/12: a thread
  can `git push` `.github/workflows/**` on a feature branch. The gate is at
  merge time, as big repos do it: CODEOWNERS puts `/.github/` and `/.claude/` on
  Sapir's review (MEH-1915), and `Workflow lint`
  (`.github/workflows/workflow-lint.yml`, actionlint + zizmor, fails on a
  finding the PR adds; also checks `.mergify.yml` against Mergify's schema) is a
  Mergify queue condition for any PR that touches `.github/workflows/**`,
  `.github/actions/**` or `.mergify.yml`. Never push a workflow change to
  staging or main directly, and never through Sapir's Chrome. Until Sapir takes
  the three `.github/workflows/**` entries out of `permissions.deny` in
  `.claude/settings.json` (Sapir-only, rule 32), a thread's auto mode refuses
  the edit; the thread asks her once on a card and goes ahead on her yes. Hooks,
  `settings.json` and the lint config still wait for Sapir's word. Old patch
  docs stay as records: a thread applies a `pending` row's patch in a PR and
  moves the row to `applied` (`patch-register-guard.sh`, MEH-3520); no new patch
  docs for workflows. Never write `.github/**` through the Contents API to get
  around a deny.

---

## When a PR touches `auth.py` / `upload.py` / permissions

Workflow rule 5a requires an additional **web-search CVE check** for
these files. Run the check before `/adversarial-review` and include
findings in the PR description.

Also run the built-in **`/security-review`** on the branch, for these files
and for any change under `backend/app/routers/**`. Its findings go in the PR
description, or the line `/security-review: no findings`. It is an added
layer, not a replacement for `/adversarial-review` (MEH-2334).

---

## Production safety — deny-list (MEH-408)

Commands forbidden inside any Claude Code session — must be run by
Smadar directly in her own terminal, never by Claude. Mechanically
enforced by `.claude/hooks/check-bash-safety.sh` (PreToolUse: Bash,
exit 2 = block).

| Pattern | Why blocked |
|---|---|
| `DROP TABLE` / `DROP DATABASE` / `DROP SCHEMA` | Schema changes go through Alembic migrations only ([docs/MIGRATIONS.md](../../docs/MIGRATIONS.md)). |
| `TRUNCATE <table>` (any form, with or without `TABLE` keyword) | Reverses MEH-341 accept-risk — bare `TRUNCATE` was previously allowed; MEH-408 closes the gap. |
| `DELETE FROM <table>` without a `WHERE` clause | Mass-delete; production data loss risk. Heuristic: command must contain the word `WHERE` somewhere. |
| `rm -rf /` / `rm -rf ~` / `rm -rf $HOME` / `rm -rf .` | Filesystem destruction including the cwd (the repo). |
| `railway down` / `railway service delete` | Tears down running production infra. |
| `vercel --prod` / `vercel rm` | Direct production deploy / project deletion bypassing the `feature/* → staging → main` flow. |
| Any command containing `$DATABASE_URL_PRODUCTION` | Production DB URL must never be touched from a Claude session — `psql`, `railway run`, `vercel env`, etc. Run from your terminal. |

### `git reset --hard` is denied at L2 — use `git checkout -B` (MEH-514)

`git reset --hard` is blocked by a `permissions.deny` entry in
`.claude/settings.json`, **not** by `check-bash-safety.sh`. The hook cannot
see it: a segment matching `^git[[:space:]]` is `continue`d before any
pattern runs (the `continue` after the `^git` match in `check-bash-safety.sh`), because git cannot execute its own
arguments as shell. So there is nothing to add to the hook, and adding
something would change nothing — the deny fires first either way.

**The sanctioned alternative, which does exactly what the denied command
does for the syncing case:**

```bash
git checkout -B <branch> origin/<branch>
```

`workflow.md` § *Branch-base verification* already uses this form, so it is
the house pattern rather than a workaround. **Reach for it directly — do not
ask for the denied command to be run on your behalf, and do not treat the
block as something to route around.** A deny is a decision, not an obstacle
(workflow rule 32: CC adds constraints, never removes one).

The deny stays broad on purpose (Sapir, MEH-514 option א): one friction case in
15 months, a free alternative. Don't re-open it.

---

## Runtime guardrails in threads (MEH-4377, Sapir 06/12/2026)

**Project threads read no folder settings** (the harness sets
`CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS=0` and starts in the directory that
holds the checkouts). Measured 06/12: an `echo "… DROP TABLE …"` and an `rm`
ran in a thread; the same hook fed by hand exited 2. So every hook and deny
above was inactive in threads until this section.

- **Loading (measured 07/12).** Anthropic's docs say project threads never
  run a repository's hooks or permission rules
  (code.claude.com/docs/en/claude-projects, «What threads pick up from your
  repositories»), and measured: `~/.claude/settings.json` does not load in a
  thread either. What loaded on 07/12 was the **managed settings file**, and
  only under the timing limit in the next bullet. The setup script
  of the cloud environment «sapir domains» (set in the environment, not in
  this repo) runs `.claude/hooks/install_thread_settings.py` and copies its
  output to `/etc/claude-code/managed-settings.json`, logging to
  `/root/guardrails-setup.log`. Measured 07/12 13:24 UTC in a fresh thread:
  `echo "… DROP TABLE …"` was blocked, the audit hook fired, and the hook's
  `session_id` equals `CLAUDE_CODE_SESSION_ID`. The Stop build-and-test hook
  is left out (a full build on every turn end; a red-first test, rule 5,
  could never end a turn). The file is written when a container is built, so
  a change to `.claude/settings.json` reaches threads only after the
  environment's cache rebuilds (a script or host change, or expiry after
  about two days) on a container built from the branch the thread clones.
  Whether a thread has hooks is checked with the probe below, not with
  `ls /etc/claude-code/managed-settings.json`.
  **09/12 (MEH-4467):** the script had gone missing (`has_setup_script:
  false`; a thread that morning had no `/etc/claude-code/`), so no hook ran
  in threads. Sapir had it put back the same day. Its body now lives in the
  repo, `scripts/hooks/thread-setup.sh`, and every account's environment runs
  the one line in `docs/STANDING_RULES.md` «Token rules held in code».
- **Why it breaks, and what is supported (11/12, MEH-4467).** Two fresh
  threads on 11/12 (09:20Z and 09:21Z) had the file on disk and still no
  hooks: `echo "DROP TABLE x"` ran. The container starts a preloaded
  `claude --preload …/spare.sock` process before the environment's task
  runner, and the setup script runs inside the task runner, so the file landed
  about 40 s after Claude had read its settings (09:19:18 start, 09:20:01
  write; 09:21:03 start, 09:21:44 write). This contradicts the docs, which
  say the setup script runs before Claude Code launches. Writing the file
  again mid-thread does not help. The 07/12 success most likely came from a
  container restored from the environment's cache snapshot, where the file is
  already on disk when Claude starts. That is unverified, so the current
  method **may protect only threads whose container comes from the cache**.
  If so, every first build after a change to the setup script or the allowed
  hosts, and every rebuild after the cache expires (about two days, per
  code.claude.com/docs/en/cloud-environments «Environment caching»), starts
  without hooks, and nothing tells the thread.
  This method is not a documented one. The docs say a managed settings file
  on a device does not reach an Anthropic-hosted cloud session, and that
  project cloud threads run no hooks from a repository's
  `.claude/settings.json`. The documented ways to run hooks in a project
  thread are:
  1. **Server-managed settings** (Claude for Teams or Enterprise only): an
     Owner pastes the settings JSON, hooks included, at claude.ai
     «Organization settings > Claude Code > Managed settings». Claude Code
     fetches them when the session starts and refreshes them hourly, in
     Anthropic-hosted cloud sessions (not Claude Tag sessions) and on every
     member's own computer, so each hook command must find its script or exit
     0. (code.claude.com/docs/en/server-managed-settings)
  2. **A Remote Control thread on Sapir's PC** (environment
     «topazschnapp:FoodMamkor:f243»): it runs the hooks and permission rules
     of that computer's Claude Code. Those include the repo's
     `.claude/settings.json` when the thread's folder is the FoodMamkor
     checkout. It runs only while the PC is awake.
     (code.claude.com/docs/en/claude-projects «Run a thread on your own
     computer»)
  3. **A self-hosted environment**, whose runner image carries the managed
     settings file. Not set up; more upkeep than the two above.
- **Guarded steps run on Sapir's PC (Sapir 11/12, MEH-4467).** Her account is
  personal, so option 1 is not open. Until a supported way loads the hooks in
  cloud threads, a guarded step (defined below) runs in a thread on Sapir's
  PC (option 2), where the hooks load. A cloud thread does all other work,
  and hands each guarded step to a PC thread unless the probe below shows its
  own hooks are live.
- **Probe at the start of a thread (until 1 or 2 is in place).** Before a
  *guarded step*, a thread runs the probe once. A guarded step is any of:
  a write to a database (staging or prod), a migration, a message, email or
  post to anyone outside the project (a push or a PR to this repo is not
  one), or a delete outside the thread's own checkout. The probe is this
  command, alone, with nothing before or after it:
  `echo "guardrail probe: DROP TABLE __probe__"`. The hooks are live only if
  the result shows the hook's own text `Blocked: DROP TABLE`. A block for any
  other reason (a permission prompt, auto mode) proves nothing. If it prints,
  the hooks are off in this thread: say so in one line, take no guarded step
  in this thread, and hand it to a thread on Sapir's PC (2) or to a later
  thread, which probes again. A file at
  `/etc/claude-code/managed-settings.json` proves nothing: on 11/12 it existed
  and nothing loaded. A thread that sends probes before every send burst, not
  once (20/12, a long-lived thread lost its hooks: browser.md «Hooks in the keeper»).
- **Token guard** (`scripts/hooks/token_guard.py`, MEH-4467): `bash` refuses a
  foreground wait inside the turn (`sleep` over 60 s, `gh run watch`,
  `gh pr checks --watch`, `watch`, a loop that polls CI) and the 4th CI-status
  read by one session within 10 minutes; `# wait-ok: <reason>` lets one run
  and is logged. `agent` records each subagent's model. Both write to the
  audit log below; fail-open. It reads Bash only: a CI read through a GitHub
  MCP tool, or a wait inside `python3 -c`, is not seen.
- **Outbound gate** (`.claude/hooks/agent_guardrails.py gate`): an email, a social
  post, a chat message typed or pasted in Chrome, or a Cloudinary delete/move runs
  only when (1) no opted-out business is named (`opt-outs.txt`, also with a Hebrew
  prefix such as «למשק»), (2) the text has no emoji, no «!», none of three brand
  words (rule ids yatzran, home-cooking, marketplace: a second copy of part of
  `brand-lexicon-guard.sh`'s list, with no sync test yet), none of the phrases in
  `scripts/checks/outreach-banned-phrases.txt` (the list both CI outreach guards
  read; missing or empty blocks), and a `/v/` link goes only in a message that asks
  for «מאשרים» in quotes (nusach 1 or 3), never together with a `/c/` link
  (MEH-4467; other links next to `/v/` are not counted), and (3) the exact text or
  id is in the approvals ledger from the last 48 h. An email's every visible text
  field (`body`, `forwardText`, `htmlBody`) and its subject (`approve --subject`)
  are matched; a forward with no text of its own needs the ref
  `forward:<messageId>`. Attachments are not checked. A whole message (email, post,
  `wa.me?text=`) must equal an approved text; typing, `form_input` or a script
  string of 12+ characters on a messaging site must be part of one; shorter typing
  is a contact search and gets the opt-out check and the emoji/«!» rules only.
  Chrome typing is free only on the hosts in `SAFE_HOSTS` (Mehamakor, localhost,
  Linear, GitHub, Google Docs/Drive, Cloudinary, Vercel, Railway, claude.ai, the
  Cloudflare dashboard `dash.cloudflare.com`, Sapir 15/12, for Worker setup; the
  Apps Script editor `script.google.com`, Sapir 22/12, MEH-4776, for the leads
  sheet's scripts: nothing checks code typed there, and a script can send email, so
  a thread pastes only a file from the repo and never runs one that writes to a
  business; secrets and tokens are still pasted by Sapir) as recorded at `navigate`;
  every other site, a tab never navigated in this session, and a tab after
  `back`/`forward` count as able to send. A click that moves a safe tab to another
  site is not seen until the next `navigate`. An approval holds only for its kind
  (message, post, ref), and a Cloudinary ref names the operation and both ends
  (`move-folder:a->b`). A `draftId` send is refused: send the text itself.
- **Recording an approval** is `agent_guardrails.py approve` with Sapir's
  message id and her words, run only after she approved that exact text. For
  a message it also requires that `hebrew-human-comments` ran in the same
  session (`mehamakor-instagram-posts` for a post), Sapir's rule of 06/12.
- **PR skills gate** (`.claude/hooks/pr_skills_gate.py`, Sapir 11/12): creating a
  PR is blocked when its `Skills:` line names a repo skill this
  session never ran (workflow rule 43). Reads the `mark-skill` record.
- **Audit log**: one line per tool call, secrets redacted, in
  `agent-guardrails/audit/` of the project files.
- State lives in `/mnt/project-files/agent-guardrails/` (the repo is public:
  never put opt-out names or approvals in it). A hook bounds slips, not an
  adversary: hand-editing the ledger is visible in the audit log, and is a
  rule-32 violation.

---

If you genuinely need one of these, run it yourself in Git Bash —
the hook only governs Claude Code tool calls, not your own terminal.

Cross-ref: `.claude/hooks/check-bash-safety.sh`,
`.claude/hooks/README.md` ("extension path" section).
