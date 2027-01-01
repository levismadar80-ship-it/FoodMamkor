# ADR-035: One home per fact. Every other surface points; no surface keeps a copy

**Status:** Accepted
**Date:** 2026-10-26
**Deciders:** Smadar Levi
**Source:** MEH-2344 (the post-migration knowledge audit) · MEH-2345 · MEH-2346

## Context

On 26/10 the project moved to a new Claude account, and the old knowledge came
across as a single export. Cross-checking that export against this repo turned
up the same facts held in five places: the claude.ai project instructions,
Project Knowledge, Drive, userMemories, and the repo. Each copy was synced by
hand, so each had drifted at its own rate. The old project instructions
contradicted the repo on seven points, among them ADR-022, the production
domain, the DoD, and the model names.

The upkeep rules were already written; nothing enforced them:

- `HANDOFF.md` is defined as "rolling 7-day" (CONTEXT §3/§15) and had reached
  13,716 lines and 779 sections.
- `docs/CONTEXT.md` read `Last reviewed: 2026-05-23`.
- CONTEXT §16 told every session to update `userMemories` and to re-check a
  Project Knowledge *copy* of CONTEXT. That instruction is the copy mechanism
  that produced the drift.

Outside evidence points the same way:

- Long agent context files lower task success and raise cost (Gloaguen et al.,
  arXiv 2602.11988, Feb 2026).
- A stale rule breaks nothing, so nobody notices it until an agent acts on it.

## Decision

**Each kind of fact has exactly one home, and every other surface holds a
pointer to it.**

| Kind of fact | Its one home |
|---|---|
| Rules for how work is done | `CLAUDE.md` + `.claude/rules/` |
| Product, DNA, stack, brand | `docs/CONTEXT.md`, `docs/BRAND.md`, `docs/DESIGN.md` |
| Decisions and their reasons | `docs/decisions/` (ADRs) |
| What is open / who owns it | Linear (live state) |
| Where we are right now | `HANDOFF.md` — the last ~7 days, one screen per session |
| What happened | `docs/CHANGELOG.md` (about one month) + git; older CHANGELOG entries in `docs/archive/changelog/`, older HANDOFF sections in `docs/archive/handoff/` |
| Sapir's working preferences | `docs/STANDING_RULES.md` (amended 11/12/2026, MEH-4604) |
| Tool access, account quirks | The Claude project's memory (not in the repo) |
| The claude.ai project instructions | `docs/PROJECT_INSTRUCTIONS.md` — Sapir pastes from it, never edits the pasted copy first |

Drive and Project Knowledge hold **no copies** of repo documents. A Drive file
that duplicates a repo file is a draft or an archive, never a source.

**A rule that sets an upkeep duty gets a check that notices when the duty
lapses.** MEH-2346 adds two warn-only guards under `scripts/checks/`. One flags
`HANDOFF.md` sections past the retention window. The other flags a
`Last reviewed:` date older than 120 days.

## Consequences

**Positive:**
- A new session reads one place per question. A new account or tool starts
  from the repo plus Linear and needs no export.
- Drift becomes visible as a warning in CI instead of surfacing as a
  contradiction months later.

**Negative:**
- The pasted claude.ai instructions can still drift from
  `docs/PROJECT_INSTRUCTIONS.md`, because no tool can read them.
- Archiving HANDOFF moves old line numbers. Citations like `HANDOFF.md:2288`
  now resolve in the snapshot under `docs/archive/handoff/`, not in the live file.

**Mitigations:**
- `docs/PROJECT_INSTRUCTIONS.md` carries its own `Last reviewed:` date, so the
  freshness guard covers it. Keep the pasted text short (pointers only) so
  there is little in it that can go stale.
- The first archive is a verbatim full-file snapshot, so every old line
  citation resolves at the same line number there.

## Alternatives considered

- **Keep the copies and add a sync checklist.** Rejected: that is the
  mechanism that failed, with one more step to forget.
- **Make Drive the brand source of truth.** Rejected, because CONTEXT §3
  already ranks Drive below the repo. **Settled 2026-10-26:** Sapir delegated
  the call, and the evidence decided it. `docs/BRAND.md` was edited through
  09/2026 (#3475), and ADR-022/024/027/030 all postdate the Drive brand files
  (last modified 05–06/2026). Drive `03-Brand-Hub` is an archive with a
  read-first note saying so; only `06-inspiration-swipe-file.md` stays live
  there, because it is inspiration material, not a copy of a repo doc. Reversing
  this is a new ADR, not an edit to this one.
- **Blocking guards.** Rejected: an over-age HANDOFF section is not a reason to
  stop a release. Start warn-only, same path as `shown-failing-guard.sh`.

## Amendment 11/12/2026 — preferences move to the repo (MEH-4604)

Sapir's ruling, 11/12: her rules sat in five places (this repo, the project
instructions, two project memories and the Claude Duet memory) and some
contradicted each other. She approved one home. Her working preferences now
live in `docs/STANDING_RULES.md`, which every Claude account reads; a memory
keeps tool access, account quirks and a pointer to that file.

## Amendment 30/12/2026 — the remaining copies are removed (MEH-4467)

Thirteen contradictions, and most sat between a fact and an old copy of it.
Sapir approved removing the copies instead of comparing them:

- `docs/PROJECT_INSTRUCTIONS.md` holds pointers, plus the few lines that must
  hold before anything is read. Its LOCK list is gone: each line already had its
  home in CONTEXT, BRAND or an ADR (`project-instructions-pointers-guard.sh`).
- A Drive document or a memory note that needs a repo fact links to it.
- Where a copy has to stay, code writes it from the one source (the background
  colour, `scripts/design/brand_colors.py`).
- A PR that replaces a sentence says in `Outside:` what it searched in Drive and
  project memory (`retired-wording-guard.sh`).
