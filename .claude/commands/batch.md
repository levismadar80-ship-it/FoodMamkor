---
description: Run a batch of Linear MEH-XXX tasks autonomously with auto-fix CI failures. Use when user says "run batch", "execute batch", "ship batch", or asks to work through multiple PRs sequentially from the cc-queue. Do NOT use for single-PR work, design tasks, or Linear issue creation.
---

Run a batch of Linear MEH-XXX tasks end-to-end: branch → implement → push → PR → post-merge verification. Authority is **ADR-032** — GREEN/YELLOW and RED are all autonomous, RED subject to the proof obligations in ADR-032 §2 and the hard stops in §3. Closes the loop with Vercel + Sentry MCP verification once merged.

Industry-rationale (preserved from MEH-344 spec): Boris Cherny uses slash commands for inner-loop workflows; "Scaling Claude Code 2026" warns that long lists of bespoke commands are an anti-pattern — keep this file as a single execution playbook, not a framework.

---

## Section 1 — Pre-flight checks

Run these once at the top of every `/batch` invocation. Abort the batch if any check fails.

1. **Build the queue from Linear, not from a file.** `list_issues` with `state = In Progress · team = Mehamakor · labeled cc-queue`, worked in priority order (Urgent → High → Normal → Low). The label is the **only** signal — an unlabeled card is not in the batch even if it looks actionable, and an **empty queue is the expected steady state**, not a pre-flight failure: say so and stop. Opt-in, not opt-out (MEH-1760): forgetting to label causes inaction, never unintended work.
2. **Verify local settings.** `.claude/settings.local.json` must exist with `Bash(*)` allow + the 30 deny patterns from Section 11. If missing → STOP and ask Smadar to restore (gitignored, not recoverable from the repo).
3. **Linear MCP authenticated.** Run a no-op `mcp__6bc1cb1a-…__get_issue` to confirm; on auth error → tell Smadar to run `/mcp auth linear` interactively.
4. **Vercel + Sentry MCPs authenticated.** Run `/mcp` and confirm both servers are connected (HTTP transport, OAuth token live). Section 9 depends on both.
5. **Pre-merge Sentry snapshot.** Capture `search_issues(query="is:unresolved", limit=10)` before any branch is pushed; this is the comparison baseline for Step 2 of post-merge verification.

---

## Section 2 — Per-task workflow (10 steps)

For each MEH-XXX in the batch list, execute in order. On a STOP condition, apply Section 5 — most park the **item** and the batch continues.

1. `get_issue(MEH-XXX)` — full description from Linear.
2. **Authority gate (ADR-032 §1).** The card carries `cc-queue`, so it is in the envelope; classify the *work* to know which obligations attach. GREEN/YELLOW (frontend, copy, docs, tests, single-file) → straight through. RED (auth, security, business logic, additive Alembic) → also autonomous, but only with ADR-032 §2's proof obligations met: an exploit-proving test that **fails before and passes after**, an industry-standard solution cited as `Decision: … — Source: …`, additive-only Alembic with a tested downgrade, and one PR per RED fix. §2.5: a RED item that owes a review (money, sign-in, privacy, data) **stops before merge** until the reviewer has run. §2.6: the proving test asserts **behaviour**, never that the prescribed change was applied. Hit a §3 hard stop → Section 5, condition (e).
3. **Branch.** `git fetch origin staging && git checkout -b feature/meh-XX-<slug> origin/staging`.
4. **Implement** per task spec. Skeptic Mode (MEH-450) — surface scope mismatches before editing.
5. **Pre-commit.** `cd frontend && npm run lint` then `pytest tests/test_api.py` — both must pass before commit.
6. **Commit.** Conventional commit with `Closes MEH-XX` in the message body so Linear auto-closes on merge.
7. **Push.** `git push -u origin feature/meh-XX-<slug>`.
8. **Open PR.** Auto-generate description from Linear ticket + diffstat. Base = `staging`. Draft mode by default.
9. **Wait for Vercel READY** (only when a commit says `[preview]`). Poll `list_deployments(projectId, since=<push_timestamp>)` until `state === "READY"` or `ERROR`/`CANCELED`. Cap at 10 minutes.
10. **Linear comment.** `save_comment(issueId=MEH-XXX, body=<PR URL + CI status + Vercel URL>)`.

---

## Section 3 — Auto-fix patterns

Three specific CI failures we have seen repeatedly. Fix autonomously; escalate after 1 failed attempt per pattern per PR.

🔧 **Pattern 1 — `package-lock.json` drift** (e.g., `@swc/helpers` 0.5.15 → 0.5.21).
- Trigger: CI fails with `npm error Missing: <pkg>@<version> from lock file`.
- Fix: `cd frontend && npm install && git add package-lock.json && git commit -m "chore(MEH-XX): sync package-lock <pkg> (preempt CI drift)" && git push`.
- **Preemptive**: if any branch in the batch is older than 24h relative to `origin/staging`, run lock-sync **before** opening CI to avoid the cache time-bomb (lesson 6 from the 2026-05-10 batch).

🔧 **Pattern 2 — ESLint fails.**
- Trigger: `npm run lint` fails on the pre-commit hook.
- Fix: `npm run lint -- --fix` first; if not auto-fixable → STOP and surface to Smadar (manual judgment required for stylistic warnings).

🔧 **Pattern 3 — Pre-commit ESLint filename bug** (MEH-518 reference).
- Symptom: hook scans ALL frontend files instead of staged ones.
- Root cause: `bash -c '…'` with `pass_filenames: true` forwards staged filenames to bash positional params (`$0/$1`), not to ESLint.
- Fix in `.pre-commit-config.yaml`: use the `"${@#frontend/}"` pattern to forward filenames with the `frontend/` prefix stripped. If a branch reverted the fix → re-apply.

---

## Section 4 — Brand voice reminder (CRITICAL — MEH-472 hybrid)

⚠️ Mehamakor brand voice = **HYBRID**, NOT pure feminine, per MEH-472 (May 2026):

| Context | Use | Don't use |
|---|---|---|
| Functional UI (loading, errors) | Gerund: `בטעינה...`, `מתעדכן...` | `טוענת...`, `מתעדכנת...` |
| CTAs (call-to-action) | Plural imperative: `הוסיפו`, `הצטרפו` | `הוסיפי`, `הצטרפי` |
| 2nd-person brand voice | `שלך` (gender-flexible) | (already correct) |
| Producer term | `בית עסק` | `יצרן` — לעולם לא! |

**Pre-commit grep guard** before pushing:
```bash
git diff --staged | grep -E "(הוסיפי|הצטרפי|בואי|הזיני)" && echo "STOP — feminine imperative detected" && exit 1 || true
```
Any hit on a copy file → STOP and ask Smadar before proceeding.

**Bucket-A error/loading canary (MEH-846).** ADR-014 locks UI error/loading
to plural/gerund. This guard catches *re-introduced* feminine error/loading
copy. It is anchored to **added** lines (`^\+`) so a future cleanup that
*removes* feminine strings does not block itself, and ellipsis-anchored
(ASCII `...` **and** Unicode `…`) on the loading participles so it skips
prose mentions (legal/FAQ). The list covers the feminine participles plus
the masculine/neutral strays that occur as loading labels (`טוען`, `שומר`,
`בודק`, `מעדכן`, `מייבא`); any *other* gendered loading participle is still
non-compliant under ADR-014 even if absent here — convert it to gerund:
```bash
git diff --staged | grep -E "^\+.*((טוענת|שולחת|שומרת|מוחקת|יוצרת|בודקת|נרשמת|מאמתת|מחפשת|מפרסמת|מתנתקת|מצרפת|מבטלת|מוסיפה|מעלה|טוען|שומר|בודק|מעדכן|מייבא)(\.\.\.|…)|נסי שוב)" && echo "STOP — Bucket-A non-compliant error/loading detected (ADR-014, MEH-846)" && exit 1 || true
```
Any hit → switch to plural/gerund (`נסו שוב`, `בטעינה…`, `טעינת X…`) before proceeding.

**Bucket-A imperative canary (MEH-872).** Extends the MEH-846 guard to the
feminine-singular *imperatives* swept to plural in the MEH-872 voice pass
(register CTAs, filters, errors, modals, reviews, favorites, map, group-buys,
experiences). Same `^\+` added-lines anchor (a removal-sweep can't self-block).
Each verb is wrapped in leading+trailing word-boundary char-classes
(`[ ">]…[ ",.<—\)]`) so substrings don't false-fire (e.g. `גלילה`/`רגלי`/
`נסיעה`/`מצרים`). **Exempt (not in the list, will not fire):** `הצטרפי` (Q3
entry-CTA, feminine ALLOWED), `admin/settings/dashboard` backoffice, and
`/about` + `/about/for-businesses` narrative (`about_business.*`) — those keep
feminine by policy; a hit there is a false positive, eyeball and proceed.
**Imperatives only** — the 2nd-person pronoun/possessive + future class
(`את`/`שלך`/`אלייך`/`תוכלי`/`קיבלת`/non-CTA `ספרי`/hero) is **deferred to
MEH-885**, so those are intentionally NOT in this list and stay feminine for
now. Also out: `הזמיני` (HOLD — producer share CTA), and `נקי` (collides with
the adjective "clean", e.g. `about.consumer.values.safety` "מקום הכנה נקי" — its
3 imperative occurrences were swept by line, but it's too noisy to guard).
**Several of the newer verbs (`סגרי`/`הסירי`/`הציגי`/`הסתירי`/`הזיני`/`הפעילי`)
also live legitimately in HOLD backoffice + producer-form namespaces**
(`admin/settings/dashboard/recipes/experiences`) where they stay feminine by
policy — a hit there is a false positive, eyeball the namespace and proceed:
```bash
git diff --staged | grep -E "^\+.*[ \">](גלי|בחרי|שמרי|חזרי|צרי|עדכני|שלחי|פתחי|הגישי|נסי|צפי|עקבי|בטלי|סנני|סנן|גלגלי|לחצי|דרגי|השלימי|דברי|שתפי|המשיכי|הוסיפי|כתבי|מצאי|פרסמי|הציעי|הירשמי|הודיעי|חפשי|חיפשי|מרכזי|התחברי|הצגי|הציגי|הסתירי|הסירי|סגרי|בקשי|הקלידי|היכנסי|דלגי|הזיני|המתיני|הגדרי|הגדלי|הודעי|הפעילי|שאלי|היי)[ \",.<—\)]" && echo "STOP — feminine-singular UI imperative re-introduced (ADR-014, MEH-872)" && exit 1 || true
```
Any hit on a customer-facing string → switch to plural (`גלו`, `בחרו`, `שלחו`,
`חזרו`, `צרו`, …) before proceeding.

**Bucket-A feminine-PLURAL canary (MEH-1758).** The two guards above cover
feminine *singular* only — `מחפשת`, `בודקת`, `הוסיפי`, `הצטרפי`. Feminine
**plural** was never covered, so `מחפשות`/`בודקות`/`שולחות` passed every canary
without a word. That is how «מחפשות עכשיו:» reached production on the homepage
filter row (`home.hero.chips_prefix`) despite ADR-014 / MEH-872 / MEH-940 /
ADR-024 all locking neutral-plural voice. Same `^\+` added-lines anchor as its
siblings, so a future removal sweep cannot self-block.

**The left boundary deliberately admits Hebrew clitic prefixes and excludes `מ`.**
Hebrew attaches `ש`/`ה`/`ו`/`ל`/`ב`/`כ` directly to the word, so a plain
whitespace boundary would silently miss real hits — `שמחפשות` in
`admin.outreach.*` is exactly that shape. `מ` is left OUT on purpose: admitting
it makes `מרוצות` ("satisfied", fem. pl. — `reviews.owner_empty_title`) fire as
a false `רוצות`, and a `מ`-prefixed participle is vanishingly rare in UI copy.
The cost is documented rather than hidden: a genuine `מ`-prefixed feminine
plural will not fire.

**Exempt (hits there are false positives — eyeball the namespace and proceed):**
`admin/settings/dashboard` backoffice, `/about` + `/about/for-businesses`
narrative (`about_business.*`, `about.consumer.*`), and `process.*` /
`privacy.*` **first-person team self-reference** — `אנחנו בודקות`, `אנו שומרות`.
That last class is the important one and is NOT a voice violation: the brand
describing *itself* in feminine plural assumes nothing about the reader's
gender, which is the only thing ADR-014 actually prohibits. Do not "fix" it.
Third-party description (`הלקוחות שולחות`, `רשתות לא יכולות`) is likewise fine —
it describes a group, it does not address the reader.
```bash
git diff --staged | grep -E "^\+.*[ \">'(שהולבכ-](מחפשות|בודקות|שולחות|שומרות|טוענות|רוצות|מגלות|מוצאות|יכולות|צריכות|בוחרות|מזמינות)[ \",.<—)?!:]" && echo "STOP — feminine-PLURAL UI copy detected (ADR-014, MEH-1758)" && exit 1 || true
```
Any hit addressing the reader → neutral phrasing that removes the verb entirely
where possible (`פופולרי עכשיו:` rather than `מחפשים/מחפשות עכשיו:`) — no verb,
no gender, no guard to maintain.

---

## Section 5 — STOP conditions

⛔ Stop — do not silently work around — if any of:

- (a) Phase 0/discovery reveals the problem is bigger than the ticket scope.
- (b) The fix needs to touch a production component outside the declared scope.
- (c) >2 failed attempts on the same root cause.
- (d) Cumulative runtime exceeds 30 minutes for the current task.
- (e) An **ADR-032 §3 hard stop** — LOCK, destructive data, `main`/production deploy, a new env var or secret, the same failure ×3, or Vercel red on a code diff.
- (f) Brand voice violation detected (Section 4 grep guard).
- (g) Sentry MCP returns auth error → tell Smadar to run `/mcp auth sentry`.
- (h) Vercel deployment FAILED twice → escalate, do not retry blindly.

**(a)–(f) stop the item, not the batch.** Per ADR-032 §3/§4: record the state on the card, move it back to **Backlog** with a one-paragraph *why*, and take the next item — never idle waiting for a message. (g) and (h) are infrastructure and do halt the batch, since every remaining item would hit the same wall.

---

## Section 6 — Hebrew RTL terminal warning

⚠️ Windows Git Bash terminals render Hebrew RTL **visually reversed**. The file content on disk is correct — what you see in `cat`/terminal output is not authoritative.

- **Always verify with `git diff <file>`** before declaring a copy bug.
- Lesson 3 from the 2026-05-10 batch: Smadar reported a "bug" that was actually a terminal display artifact — wasted ~20 minutes.

---

## Section 7 — Linear MEH-XXX integration

- After a PR is opened: `save_comment(issueId=MEH-XXX, body=<PR URL + CI/Vercel status>)`.
- After merge: `save_issue(id=MEH-XXX, status="Done")` — defensive, in case the `Closes MEH-XX` auto-close didn't fire.
- The `Closes MEH-XX` line in the commit message is the primary mechanism; the `save_issue` is the safety net.

---

## Section 8 — 3-Tier Verification reference (MEH-498 — do NOT duplicate)

After merge, the verification ladder is split across three actors. `/batch` runs Tier 2 only.

- **Tier 1 — Claude.ai** (project-side): content/structure verification via `web_fetch` + Vercel URL fetches. Today (pre-MCP) this is where layout regressions are caught.
- **Tier 2 — Claude Code (this command)**: build/test/Playwright/grep automation, **post-merge autonomous verification via Vercel + Sentry MCPs** (Section 9).
- **Tier 3 — real-device-only items**: the few lines in `docs/RELEASE_CHECKLIST.md` § ד׳, performed by the thread (WebKit simulation, a connector, Claude in Chrome) and never by Sapir (workflow rule 10). Nothing else.

Canonical checklist: `docs/RELEASE_CHECKLIST.md` (MEH-2796; `docs/MANUAL_TESTING.md` archived). Do not re-implement the checklist here.

---

## Section 9 — Post-merge autonomous verification (Vercel + Sentry MCPs)

After OAuth to Vercel + Sentry MCPs is live, `/batch` runs verification with **no Smadar in the loop**.

**Step 1 — Vercel deployment health.**
- Tool: `list_deployments(projectId, since=<merge_timestamp>)`.
- Verify: `state === "READY"`. ERROR / CANCELED → fetch build logs → match against Section 3 patterns → 1 auto-fix attempt → STOP if still failing.

**Step 2 — Sentry error baseline.**
- Pre-merge snapshot was captured in Section 1, Step 5.
- Post-merge (15 minutes after Vercel READY): re-run `search_issues(query="is:unresolved", limit=10)`.
- Compare snapshots. New issues only → `analyze_issue_with_seer(<issue_id>)`. Actionable fix → apply + commit. Not actionable → STOP and surface.

**Step 3 — Linear status sync.**
- `get_issue(MEH-XXX)` and confirm status auto-moved to Done (from the `Closes MEH-XX` line). Drift → `save_issue` to fix manually.

**Step 4 — Auth-token expiry handling (KNOWN issue).**
- Per Sentry MCP docs: tokens can expire silently between runs. Detection: any MCP call returning an auth error mid-batch → halt the batch (do not retry). Action: tell Smadar to run `/mcp auth <server>` interactively (~30s, roughly monthly).

---

## Section 10 — Where the authority comes from

Two documents, in this order:

| Question | Answer lives in |
|---|---|
| **Which cards are in the batch?** | [`.claude/rules/workflow.md`](../rules/workflow.md) → *"Working the queue"* — `state = In Progress · team = Mehamakor · labeled cc-queue`, priority order |
| **How far may CC take one?** | [ADR-032](../../docs/decisions/ADR-032-autonomous-remediation-mode.md) — §1 envelope, §2 proof obligations for RED, §3 hard stops, §4 reporting |

Nothing else gates a card. There is **no per-task lookup table** to consult and no
classification step that can come back "unknown": the label decides membership and
ADR-032 decides authority, so a card either carries `cc-queue` or it is not this
command's business.

> **Deliberately not decided here:** the fate of `.claude/autonomy-cache.json`.
> This section used to gate every card on a `jq` lookup in that file, treating a
> missing entry as RED → STOP. Its entries stop at **MEH-545** while everything in
> flight is MEH-784+, so that path halted on *every* live card while the same
> queue ran fine by hand. ADR-032's *Consequences* explicitly defers the file's
> fate to **MEH-1756**. This change removes its **veto**, not the file — do not
> edit or delete it (MEH-1763).

**Why the veto had to go rather than be repaired.** A staleness guard would have
made the gate *announce* that it was out of date; it would still have been a second
authority for a question ADR-032 already answers, and two mechanisms owning one
decision is the MEH-271 smell — either path can succeed while the other drifts, and
neither surface shows an error. One authority, one answer.

---

## Section 11 — `.claude/settings.local.json` (gitignored, critical)

**What it is.** Local config (gitignored) that allows CC to run compound bash patterns (`cd frontend && npm install`) and applies 30 strict deny patterns.

**Deny patterns (the 30 critical entries):**

- `git push origin main` / `git push origin staging` — direct push, must go through PR.
- `git push --force` — any force push.
- `alembic upgrade` / `downgrade` / `stamp` / `revision` — schema changes go through reviewed migrations only.
- `railway up` / `redeploy` / `run` / `delete` — infra mutations are Smadar-only.
- `vercel --prod` / `deploy` / `rollback` / `promote` — production deploys are Smadar-only.
- `gh pr merge` / `gh pr close` — merge / close decisions are Smadar-only.
- `rm -rf` / `sudo` — filesystem and privilege escalation guards.
- `npm publish` / `pip install --break-system-packages` — package mutations.
- `curl -X DELETE` — destructive HTTP.
- SQL: `DROP TABLE` / `DROP DATABASE` / `DELETE FROM` (no WHERE) / `TRUNCATE`.

**If the file is missing or corrupted:** `/batch` will crash on the first compound command (`cd frontend && npm install`). Pre-flight check (Section 1, Step 2) catches this before any task starts. STOP and ask Smadar to restore — the file is gitignored and cannot be reconstructed from the repo.

---

End of `/batch` playbook. Cross-references: MEH-450 (Risk-Tier Authority), MEH-472 (brand voice hybrid), MEH-498 (3-Tier Verification), MEH-385 (pr-reviewer subagent), MEH-428 (adversarial-review variants).
