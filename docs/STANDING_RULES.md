# Sapir's standing rules — for every Claude account and session

Sapir works from more than one Claude account, and project memory and project
files belong to one account. **This file is where her standing working rules
live**, read by any session on any account. Why each rule exists, with her words:
[history](./rules-history/2026-12-24/root/STANDING_RULES.md).

- New standing rule → add it here, in a docs-only PR, the same day. Memory may
  keep a pointer, never the only copy.
- What a specific business is waiting for (page offers, drafts, replies) is
  state, not a rule: it lives in the leads sheet `mehamekor_producers`, never
  here.
- Skills live only in `.agents/skills/` (read through `.claude/skills/`).
  Never upload a skill ZIP to an account: an uploaded copy goes stale and
  shadows the repo one. Both accounts work in a project connected to this repo.

## Where the rules live (Sapir 11/12/2026, MEH-4604)

She approved one home: the repo, in the order of `docs/CONTEXT.md` §3 «Truth
Hierarchy» (ADR-035), with her standing rules in this file.

- **A contradiction is removed, not ranked:** the older line is deleted where it
  lives.
- **The project instructions are a paste of
  [PROJECT_INSTRUCTIONS.md](./PROJECT_INSTRUCTIONS.md).** Change that file in a
  PR, then paste it into the project.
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
| Who merges | one thread runs a merge train (30/11) | the merge queue (08/12, below), after workflow rule 38's self-check: once 1.5.54 is live each small PR enters alone when it is ready, and only PRs that conflict with each other are joined, about 10 at most (Sapir 29/12, skill `merge-train`). A `do-not-merge` label or copy she has not approved still waits for her; so does an Alembic revision that deletes or changes existing data, while an addition waits only for its two CI checks (24/12, db.md); `main` only with her word |
| A business without a licence | «licensed businesses only», «home cooking without a licence stays out» | listed, approved, no «מאומת» badge (ADR-022 amendments 21/11 and 24/11; Sapir 17/11, 24/11, MEH-3743) |
| Fees | «no fees, no commissions» | a commission on bookings and site orders is allowed (ADR-042, 14/11) |
| «אוכל ביתי» | banned in all marketing | allowed since 27/11; «שכנות מבשלות מהבית» and «מהמטבח של השכן» still banned |
| Brand rules | Drive «03-Brand-Hub», Project Knowledge | `docs/BRAND.md`, `docs/DESIGN.md` (Drive keeps drafts and the inspiration file, CONTEXT.md §17) |
| Done | preview to her, she checks on her phone, CHANGELOG in the PR | the session checks phone and desktop itself; CHANGELOG/HANDOFF in a separate docs PR (workflow rules 23, 31, 38) |
| The site | mehamakor.online | mehamakor.co.il |
| The name on messages sent for her | the account name | ספיר (30/11, «Messages» below) |

## Where a rule goes (Sapir 16/12/2026, MEH-4604)

**Pick the narrowest file that is read when the rule matters:**

| The rule is about… | It goes in | Loaded when |
|---|---|---|
| how a session works with Sapir (asking, research, tokens, approvals, screenshots) | this file, «How to work with Sapir» | read at session start (CLAUDE.md «Documentation map» and `PROJECT_INSTRUCTIONS.md` point here) |
| messages to businesses, posts, outreach wording | the skill under `.agents/skills/<skill>/` (wording in its `references/`); a rule that cuts across skills goes in «Messages to businesses» below | the skill runs |
| code, tests, review, CI, model choice | `.claude/rules/<topic>.md` | that topic's files are touched |
| one product decision (what a screen shows) | `docs/features/<slug>.md`, or an ADR when it binds the whole site | someone works on that feature |
| a recurring check | `docs/ops/recurring-checks.md` | the scheduled task runs |
| what was checked on the site, and what was not (Sapir 25/12: one place, no second list) | `docs/checks/README.md`; record with `scripts/ops/check_tracker.py mark` | `checks-tracker-guard.sh` |

- **Shape of a rule:** a bold name, when it applies, what to do, and the check
  that holds it (a guard, a test) or «no check». Nothing else. The date, her
  words, the incident, measurements and sources go in
  `docs/rules-notes/<file>.md` under the same heading, which nothing loads.
  A date stays only when it changes what to do («blocks from 30/12»). A rule
  with a blocking CI check is one line that names the check.
- **No room, no rule.** Every rules file has a size cap
  (`scripts/checks/rules-size-caps.tsv`) and the total may not go up:
  shorten another rule in the same PR
  (what every session loads stays within 200 lines; a new rules file starts
  with `paths:` and a line in CLAUDE.md that says when to read it;
  `always-loaded-rules-cap-guard.sh`; raising the total is Sapir's call).
  A new safety rule is never paid for by cutting a safety rule: `security.md`
  and `core.md` keep free room for it.
- **Same day, docs-only PR.** Memory then keeps one line that ends with
  `Repo: <path>`, or nothing. What a thread is waiting for is state: it goes
  in memory, Linear or the «איפה עצרנו» doc, never here.
- **The catch net:** `scripts/ops/memory_rules_sweep.py` reads an export of an
  account's project memory (each document from `memory_list` + `memory_read` in
  one scratch folder, one `.md` per document) and lists every line that names
  Sapir with a rule word and has no `Repo:` pointer to a file that exists. It
  also fails when `MEMORY.md` is over 12,000 bytes (from PR 7623). It runs (1) when Sapir writes
  «עוברת חשבון», on the account she is leaving, before the «איפה עצרנו» doc is
  written; and (2) in the weekly maintenance task
  (`docs/ops/recurring-checks.md`). What it finds moves here in a docs-only PR.

---

## How to work with Sapir

- **Research before proposing (02/12).** Before any fix, plan or list of
  risks: web-search how others solved it, and say what was found with sources
  in the first reply, with the opening step (workflow.md rule 4). Don't wait
  to be asked.
- **Check what Israel calls it before naming it (08/12).** Before a Hebrew
  term or feature name reaches Sapir or the site, search what Israeli sites
  and shops actually call it (e.g. the Hebrew Shopify app store, the big food
  sites, the leading Israeli shops in that field). Never coin a term. With
  each term, say where it was found.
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
  `Business types:` line (`business-types-guard.sh`).
- **The privacy page follows the code (08/12).** A new column, a new outside
  service (env var, SDK) or a new use of personal data updates /privacy in the
  same PR. Held by `tests/test_privacy_column_ledger.py`,
  `tests/test_privacy_recipients.py` and the PR's `Privacy:` line; a quarterly
  comparison with Wolt, Etsy and Airbnb catches clauses nobody wrote. How:
  `docs/privacy/README.md`. The same holds for every text that describes how
  the site works (terms, cookies, owner guides, the outreach facts sheet): one
  map, `docs/text-map.tsv`, and one PR line per text (`text-map-guard.sh`).
- **Fix at the root (25/11).** One shared fix plus a guard test: the opening
  step, workflow.md rule 4.
- **Flaky tests are fixed at once, unasked (06/12):** testing.md «E2E flake
  prevention», in their own PR.
- **Nothing is done by hand (25/11, 26/12).** No feature or promise may rest
  on a manual step, hers or ours (a deletion on request, a flag): build it
  automatic in the same change. Only her approvals (core.md 7) stay hers. No check.
- **Look for an existing skill or checklist before building one (16/12)**, and
  recommend it unasked: code-change.md rule 45.
- **What was checked comes from a list the code gives, never from memory
  (28/12).** Before a sweep: `check_tracker.py report`, a row per page, shared
  part, window and state (docs/checks/README.md). Tell her how many of how many
  and name what was not covered, also for «we have what big sites have».
  `checks-tracker-guard.sh`.
- **Check every state, not only the page load (15/12):** after an action too (a
  filter open, a scroll, Back). No example on the test site is no reason to skip
  one: make it, on a local copy when needed (docs/SEED_COVERAGE.md).
  Sapir checks nothing by hand.
- **Every screenshot is reviewed whole (15/12),** not only the changed part,
  anything shown twice too, by a reviewer who did not write the code.
- **A page is not photographed twice (24/12).** Before staging pages, `node scripts/qa/screens.mjs
  check` says which have a current picture in `/mnt/project-files/screens/`;
  shoot the rest, open only pictures that look different.
- **One search per screen, the one that fits the page (23/12).** A page with a search of its own is listed in
  `frontend/lib/page-search.js` and the header leaves the site search out;
  a list or business page keeps the header's field and
  scopes it. A filter over a list already on the page (a long menu, the
  orders, the category picker) may stay next to the header's search. `Search shown twice` in `frontend/e2e/_screen-checks.mjs` measures it.
- **Generic UI copy does not wait for her (09/12).** Labels, buttons, empty
  states, field names and errors in the wording big sites use for the same
  thing are approved without her, after the Hebrew skills and a cold read;
  the PR says «approved under the 09/12 generic-copy rule». Still hers: new
  terms or feature names, marketing, messages to businesses or customers,
  anything about money, fees or the law, anything unusual. Workflow rules 22,
  38 and 43 carry this exception.
- **Free first (30/11).** Prefer the free option, and say before building anything that would spend money
  (an API call past a free tier, a paid plan).
- **Documents for her go to Google Drive (07/12).** Put a document meant for her in her Drive, or copy it there.
- **Thread model (30/11).** New threads start on Opus. A light thread that
  will not commit to the repo (a message draft, a photo swap, an admin edit
  of a business page, Linear cleanup, screenshots, research) may start on
  Sonnet. Simple commits too (25/12); else Opus. Subagents:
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
- **Token efficiency (18/11, 02/12, 09/12):** don't poll CI; end the turn and
  come back, one CI check at the time the run should end. Green PRs go into the
  merge queue (below), not merged one by one. Open PRs as drafts with the full
  body and labels, mark ready once (workflow rule 46). A light model (Haiku)
  reads CI logs and collects files, and hands back the conclusion. Only the tests
  the change touches, then one full run before the PR.
- **The same change in more than 5 files starts with a script (Sapir
  16/12/2026).**
  1. Before the plan, count the blast radius: `grep` the call sites and the
     tests that touch them, and write the number in the plan.
  2. A transform that can come back goes in `scripts/codemods/` (house style:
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
     `pr-checks.yml`), or the run fails on env validation.
- **Merge queue (MEH-4440; Sapir 13/12, 16/12):** prepare fixes in parallel.
  Group only dependent changes in a small integration PR and record its member
  PRs and heads. The `merge-queue` label goes on last, after rule 38's
  self-check and with the PR's required checks green on its head. Mergify tests
  up to 10 queued PRs together (`.mergify.yml`; ci-and-merge.md rules 38 and 40). A red batch is split until the PR that broke it leaves the queue; that
  thread quotes the failing run and fixes it. On a conflict the owning thread
  merges the new base in, pushes once and verifies the new checks before
  requeueing. Keep all approval holds above. Verify each member landed before
  closing it. Releases to main stay manual.
- **Stale CI runs are cancelled without asking (Sapir 15/12/2026, every
  account).** When the Actions queue is slowing merges, a thread cancels queued
  runs whose commit is no longer the head of its branch (`PR Checks`, `Deploy`,
  `E2E Tests`), and queued runs whose branch belongs to a draft PR
  (`POST actions/runs/<id>/cancel`), and says in one line how many. Never a run
  on the current head of a ready PR, a staging push or the nightly.
- **Long runs go in the cloud (08/12).** Full test suites, long builds and
  mutation runs run in the cloud thread. Ask her again on 8/1/2027.
- **Waiting for CI costs no tokens (Sapir 15/12/2026, every account).** A thread
  that waits for CI sets one `send_later` check for when the run should end, and
  no more. It does not subscribe to PR activity just to wait. No duplicate
  reminders.
- **GitHub auto-merge does not reach staging (since 18/12/2026):** only the
  Mergify queue can write there, so use the `merge-queue` label
  ([DEPLOYMENT.md](./DEPLOYMENT.md) «only the merge queue writes to `staging`»).
  A PR that fixes a red staging also gets the label `fixes-staging-red`.
- **Token rules held in code (09/12, MEH-4467).** `scripts/hooks/token_guard.py`
  refuses a wait inside the turn (security.md «Runtime guardrails in threads»).
  Wait by ending the turn. A subagent started with no model runs on Sonnet where
  the settings loaded; name the model on every call
  ([model-routing.md](../.claude/rules/model-routing.md)). The rule-5a reviewer
  is started with an explicit `model`; moving it is her decision.
  `scripts/usage/thread_usage_report.py` prints the weekly per-thread report from
  the audit log, which is per account.
- **The setup script of a cloud environment** (each account has its own; set it
  once per account):
  `[ -f FoodMamkor/scripts/hooks/thread-setup.sh ] && bash FoodMamkor/scripts/hooks/thread-setup.sh; exit 0`.
  A session that starts and finds no
  `/etc/claude-code/managed-settings.json` proposes the line itself with
  `update_environment` (she only taps approve), and says so in one line. The file
  alone proves nothing: before a guarded step a thread runs the probe in
  security.md, and guarded steps run in a thread on her PC.

## Messages to businesses

The approved wordings, banned phrases, fact sheet and channels are in
`.agents/skills/mehamakor-daily-outreach/references/messages.md` (the skill's
`SKILL.md` holds the workflow); they win over this list.
These are the cross-cutting rules:

- **No «פרסומת» anywhere, no «פרסומת · מהמקור» header (02/12, 03/12).** The
  removal line goes only at the end of the first message, never after the
  business has replied.
- **No emoji, ever (01/12)**, even where a skill allows one.
- **No «!» either (29/11).**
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
  Chrome-driven Instagram actions beyond approved DMs. Media goes in Drive folder
  «מהמקור · תמונות לפרסום» (`1-FicIttLCpAoYIWX0HD8NOejivgRg2Vc`), one
  subfolder per post. Reels need a cover frame.
- **Never open another ad account (24/11).**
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
