# Mehamakor — Project Context

**Single source of truth for AI assistants and human contributors.**
**Last reviewed:** 2026-12-31 (MEH-4467 — §1–2 checked against ADR-048…050: the owner's word «חנות אונליין» added to §2 from ADR-049; ADR-048 touches only sign-in and ADR-050 was already in §5) · previously 2026-12-22 (MEH-4777 — §1–2 brought in line with ADR-047) · previously 2026-12-08 (MEH-4412 — §1–2 checked against ADR-044: catalog sync carries catalog and stock only, never orders, so «Magazine, not marketplace» stands unchanged) · previously 2026-11-18 (MEH-3407 — §2 checked against ADR-036…042; who-joins and licence lines brought in line with ADR-040 and the ADR-022 amendment) · **Format:** AGENTS.md / CONTEXT.md pattern (PrestaShop, March 2026)

> Tool-specific files (`CLAUDE.md`, the Claude project instructions in [`PROJECT_INSTRUCTIONS.md`](./PROJECT_INSTRUCTIONS.md), IDE-specific configs) are thin pointers to this file. When they disagree with this file, this file wins (see Truth Hierarchy below).

---

## 1 · What Mehamakor is

Mehamakor (`mehamakor.co.il` — the canonical production origin, MEH-1322; staging is `staging.mehamakor.co.il` since MEH-3405) is a Hebrew-RTL editorial directory for Israeli local food businesses. In one sentence: «במהמקור מוצאים אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.» A marketplace is the goal, not the description of today (ADR-047). Licensing is two-tier (ADR-022, §2): the license decides the badge, not entry.

**Founder + developer:** Sapir Schnapp (ספיר שנפ), the only founder (Sapir, 22/12/2026).

**B2B or B2C: both, as a two-sided platform (B2B2C) (Sapir, 25/12/2026, MEH-4814).** Two sides, and the usual way platforms such as Wolt or Etsy split them:
- **Businesses are the paying customers (B2B).** They join free, and any revenue is billed to them (commission or tools subscription, ADR-042). Their terms, pricing and outreach are business-to-business.
- **Buyers use the site free (B2C).** They find a business and order from it. The sale is between the buyer and the business: Mehamakor is not the seller and money never passes through it (`/terms` §1, §12). Consumer-protection duties toward the buyer fall on the business as the seller.
- **A business can also be the buyer** (a restaurant or a kindergarten ordering in bulk, MEH-4439; MEH-1292). That sale is B2B between two businesses; it does not change the platform's model.

A form that allows one answer: **B2B** for billing, payments, tax, CRM, contracts and anything about who pays Mehamakor; **B2C** for consumer advertising, social, app stores and audience analytics; **B2B2C** or «marketplace / two-sided» wherever offered (investors, startup directories). The word «marketplace» stays out of site copy until ADR-047 allows it.

**Site descriptor (locked, see ADR-043)** — what the site is, for search engines and AI (the shared-link card and the footer carry the brand sentence, the tagline has no site surface; table in BRAND.md §1b):
> במהמקור מוצאים אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.

**Tagline (locked, see ADR-011):**
> מהמקור — הבית הראשון של העסק שלך. המקום שבו הסיפור מתחיל.

## 2 · DNA — locked, cannot change without formal discussion

These rules pass through every product decision. If a design choice violates one, STOP and ask.

- **Editorial choice, never bought.** A person decides who appears; money and sales volume never do. Every design decision passes through this test. Mehamakor is not a marketplace yet; becoming one (find, order and pay in one place) is the goal, and ADR-047 says when the word is used. «מגזין» is an internal word.
- **Base page free; no place is sold today** (a paid one, if ever, is marked «ממומן»; badges and verification never, ADR-030 Amendment 23/12/2026). Prices are published from day one, a business is billed only after a results threshold, and booking commissions are allowed; no checkout — customer money does not pass through the site. (See ADR-042 and docs/PRICING.md.)
- **Manual approval for every business.** No auto-approve at any scale.
- **Who joins: making or growing what you sell is a preference, not an entry gate (ADR-040, BRAND.md §10).** Level 1 makes or grows what it sells; level 2 also sells others' products; level 3 sells only others' products (a shop, a deli, a restaurant) and joins case by case at Sapir's manual approval. Every level: no industrial brands, and never present others' products as the business's own. Never say or write "only producers / only businesses that make their own food" — a session did, 18/11 (MEH-3407).
- **Two-tier licensing (ADR-022).** מאומת (license verified, gold badge, free forever) / מוצהר (binding declaration, legally exempt categories only — never negatively labeled). The license decides the badge, not entry: a business in a license-required category joins, is approved and stays listed without a license number, with the plain approve (ADR-022 amendments 22/10 and 21/11, MEH-3026); it shows without the מאומת badge. The same holds for a business that cooks to order: without a license it is approved without the מאומת badge (Sapir 17/11, confirmed 24/11, MEH-3743).
- **No "שכנות מבשלות מהבית" / "מהמטבח של השכן"** in marketing copy. Ever. («אוכל ביתי» is allowed since 27/11/2026, Sapir, MEH-3951.)
- **No "יצרן" / "יצרנית"** in UI — always "בית עסק" / "בעלת עסק".
- **What we build for a business is «חנות אונליין» / «החנות שלכם» wherever its owner reads about it;** customers, the terms and a workshop host or organizer read «עמוד» (ADR-049, held by `owner-word-guard.sh`).
- **Reader address is gender-neutral on every surface (ADR-037).**

## 3 · Truth Hierarchy

When two documents disagree, resolve in this order (highest authority first):

```
1. ADRs (docs/decisions/)
2. .claude/rules/ (path-scoped operating rules)
3. docs/CONTEXT.md (this file)
4. docs/BRAND.md, docs/DESIGN.md (domain SoTs)
5. docs/* (general technical references)
6. HANDOFF.md (rolling 7-day active state; older sections in docs/archive/handoff/)
7. Drive (working drafts, archive — never a copy of a repo document)
8. Claude project memory (tool access, account quirks — no rules, no preferences, no product facts; preferences are in `docs/STANDING_RULES.md`)
```

The Claude project instructions are not on this list: they hold pointers only, and their source is [`PROJECT_INSTRUCTIONS.md`](./PROJECT_INSTRUCTIONS.md). Which fact lives where: [ADR-035](./decisions/ADR-035-one-home-per-fact.md).

When two documents at the same level own the same fact, **one is deleted, not disabled** (this extends the MEH-271 "two parallel mechanisms" rule to docs; the corresponding `.claude/rules/workflow.md` 1-line append lands in Phase η of MEH-686).

## 4 · Stack

Next.js + Tailwind → Vercel (frontend) · FastAPI + Python → Railway (backend) · PostgreSQL with **Alembic as sole schema authority** (post-MEH-265, see ADR-003 + ADR-007) · Cloudinary (images) · Leaflet + our own pre-drawn background from OpenStreetMap data (maps) · JWT + Google OAuth (auth) · Linear (MEH-XX issues) · GitHub (CI/CD) · Claude Code (file execution). Anthropic SDK — the model ids live in code (`backend/app/config.py` + the `backend/app/services/*_moderation.py` constants), not here.

## 5 · Brand locks (summary — full version in docs/BRAND.md)

- **Colors:** primary `#2e6853` · background `#FBF8F2` (light warm cream, ADR-050 — NEVER pure white) · text `#1C1A17`. Full token table in `docs/DESIGN.md`.
- **Fonts:** Rubik for every text role, headlines at 700 (Sapir 15/12/2026, MEH-3080; it replaced Frank Ruhl Libre 900 headlines · DM Sans body). Full font stack (Latin accents, Hebrew fallback, weights, loading) in `docs/DESIGN.md`.
- **Voice:** Hebrew RTL — gerund/plural for UI; the reader is addressed gender-neutrally on every surface, brand narrative included (ADR-037, which superseded the feminine-for-narrative half of ADR-014 and ADR-024 §1; ADR-024 §2 owner-noun gender still stands)
- **Hero direction:** Direction A canonical · Direction B campaign-only with 3 preconditions (see ADR-018)
- **Component state tokens:** opacity-on-cream + `--fg-muted` only; no new state-color tokens (see ADR-019)
- **Icons:** three-tier — Phosphor for functional UI, one geometric set for category glyphs (`CategoryIcons.jsx`, ADR-013 amendment), custom illustration for editorial (see ADR-013). **Lucide FORBIDDEN.**
- **No emoji on any surface**, WhatsApp, share strings and email included (BRAND.md §3; Sapir 22/11/2026).

## 6 · Working model

### Authority model (ADR-016: GREEN / YELLOW / RED)

- **GREEN (low risk):** docs-only, copy, i18n, single-file deps, tests, CI YAML without behavior change. Claude Code end-to-end authority. Sapir reviews PR only.
- **YELLOW (medium risk):** multi-file refactor (3–7 files) non-central, non-shared components, copy-with-logic, CI workflow YAML with behavior change. A queue card runs end-to-end; without a card, a plan and her `go` first.
- **RED (high risk):** auth, schema, security, central components (`CLAUDE.md`, `tailwind.config.js`, `main.py`, `frontend/messages/he.json`), production deploys, brand-level decisions. A queue card runs autonomously with the proof obligations of ADR-032 §2 and inside its hard stops (§3); without a card, chunk by chunk, each waiting for her `go` (`.claude/rules/workflow.md`). Exception (Sapir 24/12/2026): a migration that only adds waits for its CI checks and not for her; one that deletes or changes existing data waits for her (`.claude/rules/db.md`).

Default when uncertain: ask before granting authority. Never silently upgrade GREEN → YELLOW or YELLOW → RED.

### Communication style

Terse Hebrew. `"go"` / `"merge"` / `"מאשרת הכל"` / `"כן"` = approval. No verbose acknowledgments back. Sapir uses feminine self-reference; Claude addresses Sapir in feminine.

### Description = source of truth

Linear issue descriptions are the authoritative scope. Fixes after a prompt is sent → edit the description, never add a comment. Description-vs-comment is a "two parallel mechanisms" violation.

## 7 · Skeptic Mode (always on)

**What:** file:line evidence for every code claim. "Haven't checked X yet" beats "X probably works."
**Why:** untested assertions cost more debug time than admitting uncertainty.
**How:** stop after 2 failed attempts on the same problem. Surface the problem to Sapir. Never silently try a 3rd workaround.

Block merges of untested PRs. Where a review is owed (money, sign-in, privacy, data), it is one fresh reviewer subagent at the end, after CI (testing.md rule 5a).

## 8 · Connector verification (4-layer)

Before any action on Drive, Slack, Linear, Gmail, Sentry, Vercel, Notion, Canva, Cloudinary, Jotform:

- **L1 — Tool load:** `tool_search` to confirm the connector is loaded.
- **L2 — Live probe:** cheap action (`search_files` for Drive, `list_issues` for Linear, etc.). Auth error → fail loud and suggest re-connect. Empty results → ask "expected X, didn't find — wrong folder?" Expected data → proceed.
- **L3 — Mid-task failure:** STOP. No silent retries, no workarounds. Surface options to Sapir: (a) reconnect, (b) skip, (c) different approach.
- **L4 — Long sessions (>30 messages):** re-verify connector access before the next action burst. Auth tokens drift; never assume.

## 8.5 · Claude Design ↔ Claude Code (/design-sync)

The `/design-sync` MCP imports the design system from the codebase into Claude Design as a **snapshot — not a live watcher**. Re-run `/design-sync` after any brand/token change in code, or the Canva DS goes stale (like rebuilding a snapshot test after a schema change).

- **Truth direction:** the Canva DS is a *derivative* of code. `docs/BRAND.md` + `docs/DESIGN.md` + code tokens stay SoT (per §3). The Canva DS never overrides them; on conflict, code wins. Do NOT treat a Canva edit as a brand decision — that path is ADR-014/BRAND.md, not the canvas.
- **Use the MCP for components + tokens only**, never "implement the designs in this project" (the handoff button opens a fresh CC session and batch-builds whole projects — bypasses the YELLOW chunk plan + WAIT gates). Scope always comes from the Linear issue, chunk-by-chunk. The DS is reference, not orchestrator.
- **`/design-sync` permission prompts = RED-tier (§6).** If the sync requests access beyond the tokens/components being synced, STOP and surface — Sapir approves. Never approve a broad scope reflexively.
- **Executor never verifies its own sync.** The session that ran `/design-sync` does not validate its own output; the orchestrator (or a separate surface) diffs source tokens vs synced result (per §9).

## 9 · Skeptic Mode applied to orchestrator claims

When Claude Code finds disagreement with file:line evidence against an orchestrator (Claude.ai chat) claim, the orchestrator is **wrong by default**. Claude.ai memory and inferred facts CAN be wrong (proven 3x on 2026-05-23 alone). Pattern: CC Phase 0 disagreement → STOP, orchestrator verifies against UI before "go".

## 10 · DB migrations — Alembic only

Every schema change goes through an Alembic revision. Risky changes (DROP COLUMN, RENAME, type change, NOT NULL on existing, FK reversal) use the 4-phase Expand-Contract pattern. Full operational checklist in ADR-007.

**Forbidden:** `_migrate_columns()` in `main.py` — deleted in MEH-267, was root cause of the MEH-265 incident. If Claude Code proposes editing it, STOP — that function does not exist.

## 11 · CC prompt style

- Numbered plan + file:line evidence required BEFORE any edits.
- Lazy edits with `// ... existing code ...` markers; no full-file returns.
- Atomic edits per file (one edit per file per turn).
- Build verification BEFORE push.
- Push/merge authority follows the risk tier (§6, ADR-016 + ADR-032) — RED without a queue card waits for `go` per chunk.
- PR descriptions end with `Closes MEH-XX`.
- Branch: `feature/meh-XXX-slug` off `staging`.

## 12 · Templates (v2.1) — in `docs/templates/`

Canonical location: `docs/templates/` (per ADR-020). No copies elsewhere (ADR-035) — the Drive `02-Templates` folder is archived.

The canonical, enumerated index (all templates + recommended models) lives in [`docs/templates/README.md`](./templates/README.md) — the single source for the set; not duplicated here to avoid drift. Template 09 (Council Mode) status under reconciliation in MEH-690.

Every Linear issue uses 8 sections + XML positive framing in the prompt: `<role>` · `<intent>` · `<acceptance_criteria>` · `<file_locations>` · `<scope>` · `<constraints>` · `<examples>` · `<confidence_calibration>` · `<over_engineering_guard>` · `<verification_step>`. If task type is unclear → ask, don't guess.

## 13 · Decision capture (proactive — ADR-009)

When a conversation produces an architectural decision, Claude offers:

> `"זה ADR-worthy. רוצה שאכתוב ל-docs/decisions/?"`

Trigger phrases: *defer · adopt · abandon · "decision is" · "we'll go with" · trade-off resolved · pattern X selected · "going forward we'll" · "rejected because" · spike outcome*.

## 14 · Definition of Done

- ✅ `CI gate (required)` + `Deploy gate (required)` green on the current head (lint, types, API contract), and `Full checks` green once `merge-queue` is on (build, vitest, backend tests; MEH-4782).
- ✅ UI change: Playwright screenshots at 375 and 1440, compressed, **read by CC**, uploaded to the card's evidence folder and linked from the PR with a `Screenshots:` line — never committed (MEH-3534). There is no human mobile pass (MEH-2302, workflow.md rule 23); a feature-branch Vercel preview exists only for a `[preview]` commit (MEH-2845) — say which evidence the PR carries.
- ✅ An owed rule-5a review ran, every finding fixed or answered (testing.md rule 5a).
- ✅ CHANGELOG.md + HANDOFF.md updated **in a separate docs-only PR**, never in the code PR (workflow.md rule 31), and not armed before the code it describes has merged (rule 31b).

## 15 · Living vs frozen documents

- **Frozen** (versioned via ADR supersedence): ADRs, this file (`docs/CONTEXT.md`), `docs/BRAND.md`, `docs/DESIGN.md`.
- **Living** (overwritten in place): `HANDOFF.md` (rolling 7-day; older sections move to `docs/archive/handoff/`), Linear issue state, Drive working drafts.
- **Versioned** (append-only): `docs/CHANGELOG.md`.

A change to a frozen document requires a new ADR superseding the prior decision. Living documents change every session.

## 16 · End-of-session protocol

Before a session or thread that shipped work or made a decision ends, write each new fact to its **one** home (ADR-035) — never to several:

1. **Where we are now** → a new top section in `HANDOFF.md` (what shipped, what's pending, what waits on Sapir), via a docs-only PR (rule 31).
2. **A decision** → an ADR (§13), or the rule file it changes.
3. **Task state** → the Linear card's description (rule 34), not only a comment.
4. **Tool access, account quirks** → the Claude project memory. **Sapir's preferences** → `docs/STANDING_RULES.md` (ADR-035 amendment 11/12). Rules and product facts go to the repo.

If the session ends mid-task, `/session-save` writes a local `session-state.md` (not committed) for the next session to resume from.

## 17 · Reference files (request on demand)

`HANDOFF.md` · `DEPLOYMENT.md` · `CHANGELOG.md` · `RELEASE_CHECKLIST.md` · `SECURITY.md` · `ROADMAP.md` · `MIGRATIONS.md` · `BRAND.md` · `DESIGN.md` · `decisions/ADR-NNN-*.md`

### Strategy & inspiration
- Competitive landscape → [research/2026-05-competitive-discovery-research.md](./research/2026-05-competitive-discovery-research.md) (dated May 2026; the Drive file is retired)
- Design swipe file → Drive 03-Brand-Hub/06-inspiration-swipe-file.md (the one live Drive file, ADR-035)

## 18 · Workflow integrity (lessons learned)

- **Doc-vs-merge integrity:** CHANGELOG entries are NOT proof a PR merged. Verify via lockfile + git log + Linear `completedAt` + attached PR state.
- **PR title scope:** `"docs:"` in title ≠ docs-only diff. Run `gh pr view #N --json files` before approving.
- **Pre-go scope match:** before approving "go" on a plan, scope-match against live Linear description. Surface gaps. Never assume scope reduction.
- **CI trigger split:** direct push to `staging` triggers only `deploy.yml` + `e2e.yml`. PR-only workflows (Frontend build, pytest, adversarial review, dep audits) do NOT run on staging push.
- **Symptom vs root cause:** before opening a "fix systemic bug X" epic from a PR/issue snapshot, verify the suspected config/file on staging directly (proven MEH-681).
- **Mid-task scope extension:** when CC discovers drift in a file already in scope (e.g. README row missing while editing same file), prefer +1 same-file fix in same PR over a follow-up PR.

## 19 · Architecture smells (flag proactively)

- "Remember to update X when you change Y" in CLAUDE.md → brittle mechanism. Replace with a real tool (Alembic, Zod, Pydantic, CI gate).
- Subagents are LLMs, not shell executors. Externalize complex bash to `.claude/scripts/*.sh` (MEH-373 lesson).
- Two documents owning the same fact is the original sin. One is deleted, the other becomes canonical.

## 20 · Environment (Sapir's machine)

Windows 11 + Git Bash. Python 3.14 at `/c/Users/topaz/AppData/Local/Python/pythoncore-3.14-64/`. PostgreSQL 18 CLI at `/c/Program Files/PostgreSQL/18/bin/` (not on PATH; re-export per session). One command at a time — no `&&` chains. No `pytest | tail` (blocks on Windows). Sapir works frequently from mobile; responses should be 1–2 mobile screens.

Branch convention: `feature/meh-XXX-slug` off `staging`. Never commit to `main` or `staging` directly. Hebrew characters in branch names break git on Windows — always use the ASCII branch name from the Linear issue's Branch section.

## 21 · Memory hygiene

The right home for a piece of information depends on its half-life:

| Half-life | Home |
|---|---|
| ≥ 6 months (DNA, stack, brand) | This file (`docs/CONTEXT.md`), `BRAND.md`, `DESIGN.md` |
| How work is done | `CLAUDE.md` + `.claude/rules/` |
| Permanent decisions | `docs/decisions/ADR-NNN-*.md` |
| Open work, owners, status | Linear |
| Days–weeks (what shipped, what's pending) | `HANDOFF.md`, last ~7 days; older → `docs/archive/handoff/` |
| Sapir's preferences | `docs/STANDING_RULES.md` |
| Tool access, account quirks | Claude project memory |

Full map and rationale: [ADR-035](./decisions/ADR-035-one-home-per-fact.md).

**Never put volatile state in this file.** When in doubt, default down the table (shorter half-life). Promotion is cheap; demotion is expensive (requires deletion or supersedence).

---

*This document is the AI-agnostic apex source of truth. Update it on every strategic shift, and bump `Last reviewed:` when you re-check it — `doc-freshness-guard.sh` warns after 120 days (MEH-2346). Tool-specific files (CLAUDE.md, the Claude project instructions, IDE configs) are thin pointers to this file.*
