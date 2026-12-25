# Sapir's standing rules — for every Claude account and session

Sapir works from more than one Claude account. Project memory and project
files belong to one account, so a rule kept only there is lost on the other
one. **This file is where her standing working rules live.** It is moved out
of project memory (03/12/2026) and read by any session on any account.

- New standing rule → add it here, in a docs-only PR, the same day. Memory may
  keep a pointer, never the only copy.
- What a specific business is waiting for (page offers, drafts, replies) is
  state, not a rule: it lives in the leads sheet `mehamekor_producers`, never
  here.
- Skills live only in `.agents/skills/` (read through `.claude/skills/`).
  Never upload a skill ZIP to an account: an uploaded copy goes stale and
  shadows the repo one (03/12: a stale copy sent «פרסומת · מהמקור» to a
  business). Both accounts work in a project connected to this repo.

## Where the rules live (Sapir 11/12/2026, MEH-4604)

Until 11/12 her rules sat in five places: this repo, the Mehamekor project's
instructions, that project's memory, the memory imported from the old
claude.ai project, and the Claude Duet memory. Some contradicted each other.
She approved one home: the repo, in the order of `docs/CONTEXT.md` §3 «Truth
Hierarchy» (ADR-035), with her standing rules in this file.

- **Why one home and not a precedence note.** Anthropic's own docs say that
  when two instructions contradict each other, Claude «may pick one
  arbitrarily» (code.claude.com/docs/en/memory). So a contradiction is
  removed, not ranked: the older line is deleted where it lives.
- **The project instructions are a paste of
  [PROJECT_INSTRUCTIONS.md](./PROJECT_INSTRUCTIONS.md).** On 11/12 the
  Mehamekor project still held a long text from before ADR-035, which is
  where most of the conflicts below came from. Change that file in a PR,
  then paste it into the project.
- **Memories hold tool access, account quirks and a pointer here, not rules
  or preferences** (Mehamekor, Duet, any account; ADR-035 amended 11/12).
  A session that finds a memory line that disagrees with the repo deletes
  the line, or, if the line is newer and the repo lacks it, moves it here
  in a docs-only PR the same day.
- **The memory imported from the old claude.ai project is history.** Don't
  act on it.

Conflicts settled on 11/12 (the repo's answer, which wins):

| Topic | Out of date | Current |
|---|---|---|
| Plan before code | a plan and «go» for every task | workflow rule 4: a queue card is the approved spec; other work, a plan and «go» |
| Who merges | one thread runs a merge train (30/11) | the merge queue (08/12, below), after workflow rule 38's self-check. An Alembic revision, a `do-not-merge` label or copy she has not approved still waits for her; `main` only with her word |
| A business without a licence | «licensed businesses only», «home cooking without a licence stays out» | listed, approved, no «מאומת» badge (ADR-022 amendments 21/11 and 24/11; Sapir 17/11, 24/11, MEH-3743) |
| Fees | «no fees, no commissions» | a commission on bookings and site orders is allowed (ADR-042, 14/11) |
| «אוכל ביתי» | banned in all marketing | allowed since 27/11; «שכנות מבשלות מהבית» and «מהמטבח של השכן» still banned |
| Brand rules | Drive «03-Brand-Hub», Project Knowledge | `docs/BRAND.md`, `docs/DESIGN.md` (Drive keeps drafts and the inspiration file, CONTEXT.md §17) |
| Done | preview to her, she checks on her phone, CHANGELOG in the PR | the session checks phone and desktop itself; CHANGELOG/HANDOFF in a separate docs PR (workflow rules 23, 31, 38) |
| The site | mehamakor.online | mehamakor.co.il |
| The name on messages sent for her | the account name | ספיר (30/11, «Messages» below) |

## Where a rule goes (Sapir 16/12/2026, MEH-4604)

The rule above (one home, the repo) was written on 11/12, and threads kept
saving her rules to project memory anyway: on 16/12 seven rules from 9/12 to
16/12 were in memory only. The cause: the harness tells every thread to save
what a later thread needs to project memory, and nothing caught a rule that
landed there. Memory is per account (claude.ai help center: a project uses
its own memory, and memory is never shared between accounts), so the other
account never saw them.

**Pick the narrowest file that is read when the rule matters.** Anthropic's
Claude Code docs say a long instruction file lowers adherence, and advise
moving instructions that apply to part of the work into scoped files that
load only then (code.claude.com/docs/en/memory). So:

| The rule is about… | It goes in | Loaded when |
|---|---|---|
| how a session works with Sapir (asking, research, tokens, approvals, screenshots) | this file, «How to work with Sapir» | read at session start (CLAUDE.md «Documentation map» and `PROJECT_INSTRUCTIONS.md` point here) |
| messages to businesses, posts, outreach wording | the skill under `.agents/skills/<skill>/` (wording in its `references/`); a rule that cuts across skills goes in «Messages to businesses» below | the skill runs |
| code, tests, review, CI, model choice | `.claude/rules/<topic>.md` | that topic's files are touched |
| one product decision (what a screen shows) | `docs/features/<slug>.md`, or an ADR when it binds the whole site | someone works on that feature |
| a recurring check | `docs/ops/recurring-checks.md` | the scheduled task runs |

- **Shape of a rule:** a bold name, when it applies, what to do, and the check
  that holds it (a guard, a test) or «no check». Nothing else. The date, her
  words, the incident, measurements and sources go in
  `docs/rules-notes/<file>.md` under the same heading, which nothing loads.
  A date stays only when it changes what to do («blocks from 30/12»). A rule
  with a blocking CI check is one line that names the check.
- **No room, no rule.** Every rules file has a size cap
  (`scripts/checks/rules-size-caps.tsv`) and the total may not go up:
  shorten another rule in the same PR
  (`always-loaded-rules-cap-guard.sh`; raising the total is Sapir's call).
- **Same day, docs-only PR.** Memory then keeps one line that ends with
  `Repo: <path>`, or nothing. What a thread is waiting for is state: it goes
  in memory, Linear or the «איפה עצרנו» doc, never here.
- **The catch net:** `scripts/ops/memory_rules_sweep.py` reads an export of
  an account's project memory (the thread writes each document it gets from
  `memory_list` + `memory_read` to one scratch folder, one `.md` per document) and lists every line that names Sapir with a
  rule word and has no `Repo:` pointer to a file that exists. It runs
  (1) when Sapir writes «עוברת חשבון», on the account she is leaving, before
  the «איפה עצרנו» doc is written, so each switch sweeps the account just
  used; and (2) in the weekly maintenance task (`docs/ops/recurring-checks.md`),
  on that task's account. What it finds moves here in a docs-only PR.

---

## How to work with Sapir

- **Research before proposing (02/12).** Before any fix, plan or list of
  risks: web-search how others solved it, and say what was found with sources
  in the first reply. Don't wait to be asked.
- **Check what Israel calls it before naming it (08/12).** Before a Hebrew
  term or feature name reaches Sapir or the site, search what Israeli sites
  and shops actually call it (e.g. the Hebrew Shopify app store, the big food
  sites, the leading Israeli shops in that field). Never coin a term. With
  each term, say where it was found. Precedent: «קונה גדול», a coined term,
  was offered for a quantity discount; the accepted term is «הנחת כמות».
- **Don't ask what you can find (02/12).** E.g. a business's Instagram handle:
  look it up. Ask only what truly needs her.
- **Map the whole class before a fix (02/12).** For any safety, moderation or
  reporting change, list every surface of that class (business edits,
  products, reviews and replies, recipes, experiences, events, group buys,
  rescue items, every photo upload, profile photos) with covered / not
  covered, before the plan.
- **Check every feature against every kind of business (08/12).** Before
  code and in review, walk the feature through the ten types in
  `docs/business-types.md` with their real values (a tray of eggs, a cake
  «from 250 ₪», a Friday pickup from home, a workshop per participant, a
  market stand). Skill `business-type-check`; the PR carries a
  `Business types:` line (`business-types-guard.sh`). First run over the
  existing features: `docs/audits/2026-12-business-types-features.md`.
- **The privacy page follows the code (08/12).** A new column, a new outside
  service (env var, SDK) or a new use of personal data updates /privacy in the
  same PR. Held by `tests/test_privacy_column_ledger.py`,
  `tests/test_privacy_recipients.py` and the PR's `Privacy:` line; a quarterly
  comparison with Wolt, Etsy and Airbnb catches clauses nobody wrote. How:
  `docs/privacy/README.md`. The same holds for every text that describes how
  the site works (terms, cookies, owner guides, the outreach facts sheet): one
  map, `docs/text-map.tsv`, and one PR line per text (`text-map-guard.sh`).
- **Fix at the root (25/11).** Check whether the same problem appears in more
  than one place; prefer one shared fix plus a guard test.
- **Flaky tests are fixed at once, unasked (06/12).** Any session that sees a
  test pass only on retry (a PR run, staging, the nightly, the merge queue)
  fixes it at the root the same day, in its own PR: find the cause, never add
  retries or longer timeouts. If it cannot, it opens the card (test, line, run
  link, error) and asks for a fix thread that day. She does not see flakes
  happen, so she will never be the one to ask. Rule: testing.md «A flaky
  warning on staging gets a Linear card the same day».
- **Build the efficient way (25/11).** When recurring work could be done more
  efficiently, build it instead of suggesting it. Reversible work goes ahead;
  irreversible steps still need her yes.
- **Look for an existing skill or checklist before building one (16/12).**
  Workflow rule 45 («existing solution») covers skills, checklists and
  processes, not only libraries: before building a check or a process, search
  for a maintained public one (skills.sh, claude-plugins.dev,
  github.com/anthropics/skills) and recommend it unasked. A monthly scan of
  new public skills for the stack is planned; its row goes in
  `docs/ops/recurring-checks.md` when it is scheduled.
- **Check every state, not only the page load (15/12).** A page check covers
  the states after an action too (a filter open, after scroll, after Back).
  Never write «we have what big sites have» without listing what is not
  covered.
- **Every screenshot is reviewed whole (15/12).** The whole screen, not only
  the changed part, including anything shown twice (the same action, words or
  component), by a reviewer who did not write the code. Precedent: the home
  page showed search twice and nobody caught it.
- **One search per screen, the one that fits the page (23/12).** Two searches
  make the reader stop and choose. A page with a search of its own is listed in
  `frontend/lib/page-search.js` and the header leaves the site search out
  (Airbnb's help center); a list or business page keeps the header's field and
  scopes it. A filter over a list already on the page (a long menu, the
  orders, the category picker) may stay next to the header's search, as in
  Wolt. `Search shown twice` in `frontend/e2e/_screen-checks.mjs` measures it.
- **Generic UI copy does not wait for her (09/12).** Labels, buttons, empty
  states, field names and errors in the wording big sites use for the same
  thing are approved without her, after the Hebrew skills and a cold read;
  the PR says «approved under the 09/12 generic-copy rule». Still hers: new
  terms or feature names, marketing, messages to businesses or customers,
  anything about money, fees or the law, anything unusual. Workflow rules 22,
  38 and 43 carry this exception.
- **Free first (30/11).** She does not want to pay for services. Prefer the
  free option, and say before building anything that would spend money
  (an API call past a free tier, a paid plan).
- **Documents for her go to Google Drive (07/12).** She works from more
  than one account, and a doc or artifact one account made may not open on
  the other. Put a document meant for her in her Drive, or copy it there.
- **Thread model (30/11).** New threads start on Opus. A light thread that
  will not commit to the repo (a message draft, a photo swap, an admin edit
  of a business page, Linear cleanup, screenshots, research) may start on
  Sonnet. A thread that may commit starts on Opus. Subagents:
  [model-routing.md](../.claude/rules/model-routing.md).
- **Fix obvious mistakes, then report (02/12).** E.g. a business in the wrong
  category. Ask only when the right value is unclear or it changes the
  business's own wording.
- **When she's asleep or away** and a decision is blocking: research what big
  sites do / search the web / ask a stronger model, decide, and keep working
  (standing since 24/11 and 30/11). Irreversible steps excepted.
- **Hebrew skills on every Hebrew text (24/11).** `hebrew-content-writer` +
  `clarify` on any copy, `hebrew-spoken-script` on scripts, before it reaches
  her. Saving tokens is not a reason to skip them.
- **Screenshots (24/11):** she can't open image files from project folders or
  PRs on her phone. Upload to the Drive evidence folder (`QA-evidence`, parent
  `16cZYv36Y0EoMTCzggHXZU-d2xvPLn4MW`) and attach one Artifact gallery to the
  reply. Run `screenshot-review` first.
  **What to capture (09/12):** only changes that move pixels. One sheet per
  changed component (phone + desktop), not every page that uses it; none for a
  change that renders the same. A light model (Haiku) captures, compresses and
  uploads, and flags anything that looks wrong; the session reads only the
  flagged ones. VRT covers the key pages.
- **Token efficiency (18/11, 02/12):** don't poll CI; end the turn and come
  back. Green PRs go into the merge queue (below), not merged one by one
  (until 08/12 a merge train run by one thread did this). Open PRs as
  drafts with the full body and labels, mark ready once (workflow rule 46).
  More (09/12): a light model (Haiku) reads CI logs and collects files, and
  hands back the conclusion. A repeated edit is a codemod, not file-by-file
  hand edits. Only the tests the change touches, then one full run before the
  PR. One CI check at the time the run should end, not every few minutes.
- **The same change in more than 5 files starts with a script (Sapir
  16/12/2026, «תכתוב את זה ככלל קבוע»).** On 15/12 a date-field migration
  changed about 40 test files one by one in about 50 minutes; a script would
  have taken minutes. Big sites work this way: Google's large-scale changes
  are made by tools (ClangMR, Rosie), not by hand (Software Engineering at
  Google, ch. 22); Facebook wrote jscodeshift for it; Airbnb's 3,500-file test
  migration (2025) and current practice run a deterministic codemod first and
  hand only what it could not do to a model.
  1. Before the plan, count the blast radius: `grep` the call sites and the
     tests that touch them, and write the number in the plan.
  2. More than 5 files with one shape of change → a script. A transform that
     can come back goes in `scripts/codemods/` (house style:
     `button.mjs`); a one-off goes in the scratchpad. A subagent gets the
     script, not a list of files.
  3. Replacing a component that tests drive → write the shared test helper
     first, then switch the tests to it by script.
  4. Run the script, then fix by hand (or a light model) only what it
     reported as not done, and say the two counts.
  5. Quick gates before slow ones: `bash scripts/checks/run-all.sh` and
     `python scripts/test_related.py` before the full suite.
  6. Long commands (build, full suite, guards) run in the background, side by
     side, while the session does the next step.
  7. Build locally with the env CI uses (`NEXT_PUBLIC_API_URL`, see
     `pr-checks.yml`), or the run fails on env validation and is wasted.
- **Merge queue (MEH-4440; batches since 13/12, Sapir «מאשרת. הכל», root
  fix 16/12 «אני רוצה פתרון שורשי»):** prepare fixes in parallel. Group only
  dependent changes in a small integration PR and record its member PRs and
  heads. Before queueing, rule 38's self-check is complete (reviewer, evidence
  lines) and the PR's own required checks (`CI gate`, `Deploy gate`,
  `Staging health`, `Repo guards`) are green on its head; `Full checks` follows
  the label (MEH-4782). Apply `merge-queue`
  last. Mergify then tests up to 10 queued PRs together on one
  `mergify/merge-queue/*` draft PR, on top of the current `staging` tip, and
  runs the full E2E (WebKit core included) once for that batch; it merges
  them only when `Staging health`, `CI gate`, `Deploy gate`, `E2E gate` and
  `Repo guards` are green there. A red batch is split until the PR that broke it leaves the
  queue; that thread quotes the failing run (rule 40) and fixes it. One batch
  runs at a time (`.mergify.yml`). If a conflict arises, the owning thread
  merges the new base in, pushes once and verifies the new checks before
  requeueing. Keep all approval holds above. Verify each member landed before
  closing it. Releases to main stay manual.
- **Stale CI runs are cancelled without asking (Sapir 15/12/2026, every
  account).** When the Actions queue is slowing merges, a thread cancels the
  queued `PR Checks`, `Deploy` and `E2E Tests` runs whose commit is no longer
  the head of its branch (`POST actions/runs/<id>/cancel`), and says in one
  line how many it cancelled. Never a run on a current head, a staging push
  or the nightly. Her words: «תבטל אם אתה צריך בלי אישור שלי ... גם אם אני
  אעבור חשבון». Until 15/12 each cancel batch waited for her yes.
- **Queued runs of draft PRs are cancelled without asking too (Sapir
  15/12/2026 22:37 Israel, every account).** When the queue is slowing
  merges, a thread also cancels queued runs whose branch belongs to a draft
  PR. Marking a draft ready starts a full run anyway, so nothing is lost.
  Same report line, same exclusions (a staging push, the nightly). Her words:
  «מאשרת אוטומטית לבטל את הריצות האלו בלי שאני אצטרך לאשר».
- **Waiting for CI costs no tokens (Sapir 15/12/2026, every account, «תמיד
  תדע לחסוך בטוקנים» and «גם אם אני עוברת מהחשבון»).** A thread that waits
  for CI sets one `send_later` check for when the run should end, and no
  more. It does not subscribe to PR activity just to wait: every bot comment
  and status (Mergify, `Staging health`) wakes the session, which reads as
  polling. No duplicate reminders.
- **GitHub auto-merge does the waiting (15/12/2026).** _For staging this ended
  on 18/12/2026: only the Mergify queue can write to `staging`, so use the
  `merge-queue` label ([DEPLOYMENT.md](./DEPLOYMENT.md) «only the merge queue
  writes to `staging`»)._ A PR that is done
  (rule 38 self-check, reviewer, evidence lines, and an E2E run that passed
  and is quoted, rule 40) is armed with
  `gh api -X PUT repos/<owner>/<repo>/pulls/<n>/ccr/auto_merge -f merge_method=squash`
  (`merge` for a train PR). GitHub merges it when `CI gate`, `Deploy gate`
  and `Staging health` are green. `staging-health.yml` posts `Staging health`
  on every open PR after each staging E2E run, so an armed PR waits by itself
  while staging is red (rule 41). `E2E gate` is not a required check, so a PR
  whose E2E has not passed yet is never armed. A PR that fixes a red staging
  also gets the label `fixes-staging-red`. Disarm with `-X DELETE` on the
  same path.
- **Token rules held in code (09/12, MEH-4467, Sapir's card «1+2+3»).**
  `scripts/hooks/token_guard.py` refuses a wait inside the turn: a `sleep`
  over 60 s, `gh run watch`, `gh pr checks --watch`, `watch`, a loop that
  polls CI, and the 4th CI-status read by one session within 10 minutes.
  Wait by ending the turn (one send_later, a background run, the merge queue).
  A wait that is really needed carries `# wait-ok: <reason>`, which is logged.
  A subagent started with no model runs on Sonnet
  (`CLAUDE_CODE_SUBAGENT_MODEL` in `.claude/settings.json`); a search or
  log-reading subagent still names `haiku`. **The rule-5a reviewer is not
  changed (Sapir 09/12, «אל תחליף עדיין»):** start it with an explicit
  `model`, the one it ran on before this default existed (`fable` on RED), so
  the default never picks it. Moving it is her decision, not this rule's.
  `scripts/usage/thread_usage_report.py` prints the weekly per-thread report
  from the audit log. All of this runs only where the hooks load. On Sapir's
  PC, Claude Code reads the repo's `.claude/settings.json` itself. In a cloud
  thread nothing loads unless **that account's** environment has this setup
  script (each account has its own environments; set it once per account):
  `[ -f FoodMamkor/scripts/hooks/thread-setup.sh ] && bash FoodMamkor/scripts/hooks/thread-setup.sh; exit 0`.
  **Sapir does not have to remember this:** a session that starts and finds
  no `/etc/claude-code/managed-settings.json` proposes the line itself with
  `update_environment` (she only taps approve), and says so in one line.
  **The script alone is not enough (11/12):** on 11/12 two fresh threads had
  the file and no hooks, so before a guarded step a thread runs the probe in
  `.claude/rules/security.md` «Probe at the start of a thread» (that section
  defines a guarded step), and if the hooks are off it takes no guarded step
  there. The documented fixes (server-managed settings, or a thread on
  Sapir's PC) are listed in «Why it breaks, and what is supported». Sapir
  chose 11/12 (personal account): a guarded step runs in a thread on her PC
  (security.md «Guarded steps run on Sapir's PC»). The
  audit log and the weekly report are per account (each project's own
  files).

## Messages to businesses

The approved wordings, banned phrases, fact sheet and channels are in
`.agents/skills/mehamakor-daily-outreach/references/messages.md` (the skill's
`SKILL.md` holds the workflow); they win over this list.
These are the cross-cutting rules:

- **No «פרסומת» anywhere, no «פרסומת · מהמקור» header (02/12, 03/12).** The
  removal line goes only at the end of the first message, never after the
  business has replied.
- **No emoji, ever (01/12)**, even where a skill allows one.
- **No «!» either (29/11).** She says emoji and exclamation marks make a
  message read as written by AI.
- **Sign as ספיר (30/11).** Messages sent in her name are signed ספיר.
- **Never state link validity** («בתוקף 14 יום» or any expiry) (30/11).
- **WhatsApp outreach only from 09:00 Israel time (30/11).** Not from her
  personal number; use the business channels (WhatsApp Business, Instagram
  mehamakor (meha_makor until 18/12), Facebook page «מהמקור») (02/12).
- **Daily cap of new contacts, shared across all threads (03/12):** up to 10
  a day on Instagram and 10 on Facebook, counted per channel; WhatsApp keeps
  the skill's limit. Ramp up gradually; stop at the first Meta warning.
- **Asking consent for a post: send the post itself (09/12).** The message
  that asks a business to OK a post about it carries the draft post (its
  photos and the caption), not only the question. Sapir approves both first.
- **Open the preview before every offer (01/12):** business name (not a
  person's), food/product main photo (no selfies), a description, no emoji,
  no «שכנות מבשלות מהבית» / «מהמטבח של השכן», no home street address, city + category set.
- **Events go into the draft before outreach (02/12)**, so the business
  approves page and event together. Publishing only after written consent.
- **A business that asks for more:** do it, then send the claim link (draft)
  or dashboard link (owned page) and say they can edit it themselves (03/12).
- **Never delete a business draft (02/12)**, even after a no. Hide it, mark
  the lead «לא מעוניין», stop contacting. Don't write «מחקתי» to a business.
  A privacy deletion demand goes to Sapir.
- **Admin edits on a business's behalf** need the «אישר בכתב» box on every
  save; no stored standing consent (25/11).
- **Back up before removing a photo (30/11).** Removing a photo in the admin
  gallery deletes it from Cloudinary for good. Copy it first to
  `mehamakor/backup/<business>/`.

## Social and brand

- **Posting through Metricool** (connector): Claude drafts, Sapir
  approves, then schedule; 1–2 posts a day, no delete/repost. When
  Metricool's monthly quota is spent (it renews on the 1st), the same
  approved post goes out through the Meta Graph API instead, still only
  after her «כן» (Sapir 09/12, MEH-3324). The brand post about a new
  business is the exception (Sapir 16/12, MEH-3327): she approves it on
  /admin/social-posts and the site publishes it at 12:00 through the Meta
  Graph API, with no Claude in between. No
  Chrome-driven Instagram actions beyond approved DMs (Meta restricted the
  account for "automation" on 22/11). Media goes in Drive folder
  «מהמקור · תמונות לפרסום» (`1-FicIttLCpAoYIWX0HD8NOejivgRg2Vc`), one
  subfolder per post. Reels need a cover frame (they open on an empty frame).
- **Logo:** the five-petal mark from `frontend/public/` only; the old
  grocery-bag "MEHA MEKOR" logo is obsolete.
- **Copy:** generic plural «שלכם» on business surfaces (BRAND §9, ADR-037);
  no badge copy that repeats what the badge says («נבדק ידנית»). What a
  business gets is «חנות», never «אתר», «עמוד» or «מיני אתר»: BRAND §11.
- **Baskets are not the main focus** (25/11): group buys matter equally; no
  extra map prominence for baskets. No emoji in UI that doesn't match the
  design. Solid top bar, no `backdrop-filter` in sticky elements (03/12).

## Switching between accounts (Sapir, 09/12/2026)

**Home account (Sapir 16/12/2026).** Account A (the one that runs the
scheduled checks, «חשבון א׳» in `docs/ops/recurring-checks.md`) is the home:
every scheduled task, the main project, its memory and its environment live
there. Account B («מהמקור של ספיר») is overflow only, for plain threads when
A's quota runs out: no recurring scheduled tasks, nothing kept only there.
The move list is `docs/ops/scheduled-tasks-account-b.md` «Moving to the home
account». Where to look: what runs on a schedule → `recurring-checks.md`;
what is to do → Linear; rules → this file.
No thread creates a recurring Claude scheduled task: a recurring check is
code that runs on a clock and opens an issue only on a finding
(`.claude/rules/workflow.md` rule 49).

Each account has its own project memory, project files, threads, scheduled
tasks, environment and Claude docs. The other account sees none of them.
Shared by both: this repo, Linear, GitHub, Google Drive and the leads sheet.

- **Before she switches,** Sapir writes «עוברת חשבון» in any thread. That
  thread writes one Google Doc in the Drive folder «מהמקור · פניות וסושיאל»,
  titled «איפה עצרנו – <date> <time>». It has one block per open thread:
  what is done, what is open, the next step, and links (PRs, cards, files).
  Every pending rule or decision of hers goes into this file the same day,
  not only into memory.
  The same thread first runs `scripts/ops/memory_rules_sweep.py` on this
  account's memory («Where a rule goes» above).
- **On the other account,** the first session reads the newest «איפה עצרנו»
  doc, this file and `HANDOFF.md` before any work. Task state stays in
  Linear.
- **A rule, protocol or register lives in the repo,** never only in memory
  or project files. Examples: `docs/ops/recurring-checks.md` (every
  recurring check) and `docs/ops/ai-visibility-protocol.md`.
- **Each scheduled task runs on one account only.** The «חשבון» column of
  `docs/ops/recurring-checks.md` says which. A task enabled on both accounts
  runs twice.

## Where things live

- Leads and outreach state: Google Sheet `mehamekor_producers`. Add rows with
  `update_values` on an explicit `A:S` range, never `append_values` (it
  shifts columns).
- Skills ZIP / app backup / handoff docs: Drive folder
  «מהמקור · פניות וסושיאל» (`1L_v3i5_vVG4w_022abpAIpOuNgaFUuvQ`).
- DNS: Cloudflare (not Vercel). Images: never put a CDN in front of
  Cloudinary on a standard plan (AUP §4.2); cut usage at the source.
- Google Cloud project: number `591935721343` (look it up by number, not by
  name); details in `docs/SECRETS.md` «Google Cloud».
- Real traffic numbers: Sentry pageloads (Vercel Analytics is empty);
  real-user CLS per route is in Sentry.
- Linear has room for new issues again (Sapir 21/12; the free plan caps
  non-archived issues at 250, so archive Done cards rather than let it fill).
