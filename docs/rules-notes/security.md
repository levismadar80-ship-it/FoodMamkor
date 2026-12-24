# Security rules: notes

Why the rules of `.claude/rules/security.md` exist. Every rule's text as it was
before the trim of 24/12/2026 is in
[the archive](../rules-history/2026-12-24/security.md).

## Runtime guardrails in threads (MEH-4377, Sapir 06/12/2026)

### Why a thread may have no hooks, and the documented ways to have them

**Project threads read no folder settings** (the harness sets
`CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS=0` and starts in the directory that
holds the checkouts). Measured 06/12: an `echo "… DROP TABLE …"` and an `rm`
ran in a thread; the same hook fed by hand exited 2. So every hook and deny
in `.claude/rules/security.md` was inactive in threads until 07/12.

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
  Whether a thread has hooks is checked with the probe in `.claude/rules/security.md`, not with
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
Sapir's account is personal, so the first way is not open to it; that is why a
guarded step goes to a thread on Sapir's PC.

A long-lived thread lost its hooks on 20/12, which is why the probe repeats
before every burst of sends.

### The outbound gate in detail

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
