# Security rules — what holds in every session

Destructive commands, guarded steps and what may be sent outside. The rules for
code (sign-in, ownership checks, limits, uploads, workflows) are in
[security-code.md](./security-code.md): it loads when `backend/**` or
`.github/**` is read; read it before editing either. Threat model:
[docs/SECURITY.md](../../docs/SECURITY.md). Why: [notes](../../docs/rules-notes/security.md).
## Invariants
→ security-code.md
## When a PR touches `auth.py` / `upload.py` / permissions
→ security-code.md: a web-search CVE check and `/security-review`, before the review.
## Production safety — deny-list (MEH-408)
Forbidden inside any Claude Code session; Sapir runs them herself in her own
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
Denied by `permissions.deny`, not by the hook. To sync a branch, go straight to
`git checkout -B <branch> origin/<branch>`. Do not ask for the denied command to be run for you, or route around the block:
a deny is a decision (rule 32). It stays broad on purpose (Sapir, MEH-514);
don't re-open it.
## Runtime guardrails in threads (MEH-4377, Sapir 06/12/2026)
**Project cloud threads do not reliably load this repo's hooks or permission
rules.** Assume every hook and deny above is off until the probe below shows
otherwise. The environment's setup script (`scripts/hooks/thread-setup.sh`)
writes `/etc/claude-code/managed-settings.json`, but on a fresh container it can
land after Claude has read its settings, so that file being there proves
nothing. Measurements and the documented ways to run hooks in a thread:
[notes](../../docs/rules-notes/security.md).

- **A tool that is in no lockfile here and in no repo script runs only in
  `outside-tool.yml` (Sapir 01/01/2027, MEH-4821):** a manual GitHub job with
  no secrets. Never in a thread: it would reach the passwords there (`env -i`
  does not hide them) and the project's files. Never on Sapir's PC.
- **Guarded steps run on Sapir's PC (Sapir 11/12, MEH-4467).** A *guarded step*
  is any of: a write to a database (staging or prod), a migration, a message,
  email or post to anyone outside the project (a push or a PR to this repo is
  not one), or a delete outside the thread's own checkout. A cloud thread hands
  each one to a Remote Control thread on Sapir's PC (environment
  "topazschnapp:FoodMamkor:f243", awake only while the PC is), unless the probe
  shows its own hooks are live.
  **Exception (Sapir 01/01/2027, "לאפשר"):** building and filling a hidden draft
  with no owner through the admin connector's `admin_*` tools (create, update,
  products, events, pictures, preview link) may run in a cloud thread.
  The site's own admin saves do the write and the audit log records each one; a
  hidden draft reaches no one. The outward `admin_prepare_*` steps stay Sapir's
  tap, and every other write still goes to her PC.
- **Before asking Sapir to open the PC**, confirm it has the access the step
  needs. For a write to the staging database it had none on 01/01/2027
  (`railway run` is denied, no staging env file, no Railway SSH key): use the
  Railway Console ([DEPLOYMENT.md](../../docs/DEPLOYMENT.md)) through the
  Chrome keeper.
- **Probe before a guarded step.** Run this command, alone, with nothing before
  or after it: `echo "guardrail probe: DROP TABLE __probe__"`. The hooks are
  live only if the result shows the hook's own text `Blocked: DROP TABLE`; a
  block for any other reason (a permission prompt, auto mode) proves nothing.
  If it prints, the hooks are off: say so in one line, take no guarded step in
  this thread, and hand it to a thread on Sapir's PC or to a later thread,
  which probes again. A thread that sends probes before every send burst, not
  once (browser.md "Hooks in the keeper").
- **Token guard** (`scripts/hooks/token_guard.py`, MEH-4467) refuses a
  foreground wait inside the turn (`sleep` over 60 s, `gh run watch`,
  `gh pr checks --watch`, `watch`, a loop that polls CI) and the 4th CI-status
  read by one session within 10 minutes. `# wait-ok: <reason>` lets one run and
  is logged. It reads Bash only, and fails open.
- **Outbound gate** (`.claude/hooks/agent_guardrails.py gate`): an email, a
  social post, a chat message typed or pasted in Chrome, or a Cloudinary
  delete/move runs only when all three hold:
  1. no opted-out business is named (`opt-outs.txt`);
  2. no emoji, no "!", none of three brand words (yatzran, home-cooking, marketplace), none of the phrases in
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

If one of these is genuinely needed, Sapir runs it in Git Bash; Claude does
not route around the hook. How to extend it: `.claude/hooks/README.md`.
