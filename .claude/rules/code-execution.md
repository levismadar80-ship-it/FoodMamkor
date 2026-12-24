---
paths:
  - "**/*.py"
  - "**/*.jsx"
  - "**/*.js"
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.sh"
---

# Code execution principles

> Workflow rules 1–20 cover *structure*. These cover *execution*. When
> referencing by number, use "exec §N" to avoid collision with workflow
> rule N.

Sources: Cursor · Devin · V0 · Manus · Windsurf (2026).

---

## Principles (exec §7–13)

7. **Lazy Edit (Cursor)** — changed lines + `// ... existing code ...`
   markers only. Never return a full file.
8. **Atomic Edits (Cursor)** — 3 changes in one file = 1 edit call,
   not 3. All-or-nothing. When a refactor moves an import + its usage,
   batch them, or the `lint-feedback` hook sees a transient `no-undef`.
9. **Skeptic Mode (Devin)** — "Haven't verified X" > "X probably
   works". Declare uncertainty explicitly.
10. **File:Line Evidence (Devin)** — every code claim needs
    `file:line`. No citation = guess, not fact.
11. **Numbered Plan First (Manus)** — numbered steps before any code,
    even "small" tasks. Whether to wait for `go` is workflow rule 4 (a
    queue card's description is already the approved plan).
12. **Narrated Actions (Windsurf)** — one-line per action:
    "Reading X… Found Y… Fixing Z…" No black-box turns.
13. **Real Imports Only (V0)** — verify file exists before writing
    `import`. Never import imaginary modules.

---

## Linter-enforced reinforcement (MEH-443)

The 5 core ESLint rules in `frontend/eslint.config.mjs` (warn mode) are
the runtime enforcement of exec §7 (Lazy Edit) and exec §8 (Atomic Edits).
They surface concretely the same patterns these principles guard against:

| Linter rule | Stack | Reinforces |
|---|---|---|
| `max-lines: 250`, `max-lines-per-function: 50` | ESLint (frontend) | exec §7 — small, lazy edits over rewriting whole files |
| `max-params: 2`, `complexity: 10`, `max-depth: 4` | ESLint (frontend) | exec §8 — atomic, all-or-nothing changes are easier when functions are simple |
| `no-magic-numbers` | ESLint (frontend) | exec §10 — named constants give every value a `file:line` anchor |
| `PLR0913 max-args=5`, `C901 max-complexity=10`, `PLR0911 max-returns=6` | Ruff (backend) | exec §8 — same intent at the Python layer |
| `PLR0915 max-statements=50`, `PLR0912 max-branches=12` | Ruff (backend) | exec §7 — keeps Python functions small enough to lazy-edit |

The frontend rows above are warnings that no gate holds. What is held is how
hard a function is to read: `sonarjs/cognitive-complexity`, limit 15, whose
points over the limit may only go down (`npm run lint:ratchet`, blocking from
30/12/2026, MEH-4467). Backend Ruff PL rules are errors with
`per-file-ignores` naming their refactor ticket (MEH-444).

The same ratchet (`scripts/checks/eslint-ratchet.mjs`, GATED list) also holds
the design-system rules (MEH-3829): a raw `<button>`, `<select>`, `<textarea>`,
checkbox, radio, `<h1>`–`<h3>` or `<a>` outside `components/ui/`
(`design-system/no-html-*`, local plugin `frontend/eslint-rules/design-system.mjs`),
a colour in the `style` prop that is not a CSS variable or `COLOR.*`
(`design-system/no-raw-color-style`, MEH-4474),
a field named only by its placeholder, a read-only or always-disabled field,
and the whole `jsx-a11y` recommended set. Their totals may only go down.
It also holds `react-runtime/ref-needs-forward-ref` (MEH-4133, local plugin
`frontend/eslint-rules/react-runtime.mjs`): `ref=` on a repo component whose
module never calls `forwardRef`, the shape of the MEH-4129 blank «אודות». Total 0.
And `clock/no-clock-in-render` (MEH-4100, local plugin `frontend/eslint-rules/clock.mjs`):
`new Date()` / `Date.now()`, or a repo function whose `now` falls back to it,
while a public client component renders. Pass `useNow()`. Total 0.
And `one-owner/no-second-owner` (MEH-4467, local plugin
`frontend/eslint-rules/one-owner.mjs`): a file doing a UI job another file
owns, read from `scripts/checks/one-owner-per-job.json`. Total 0.
The MEH-3531 `structural/*` rules (local plugin `frontend/eslint-rules/structural.mjs`)
supplement the existing source guards. Their ratchet starts at zero; these
checks do not retire the legacy guards or authorize new baseline findings.
Since MEH-4467 (15/12) the ratchet also scans `frontend/__tests__/` and gates
the test-quality plugins there: `vitest/*` (a test with no assert, a hollow
`expect`, a conditional `expect`) and `testing-library/*` (node access, manual
cleanup, `waitFor` around a `getBy`). A helper that asserts is named
`expect…` / `assert…` so `vitest/expect-expect` sees it
(`assertFunctionNames` in `frontend/eslint.config.mjs`).

---

## Execution order per task

- **Before:** read CLAUDE.md + HANDOFF → numbered plan → grep siblings
  → `go` per workflow rule 4
- **During:** lazy edit (1 call / file / turn) → narrate each action →
  real imports only
- **After:** file:line evidence per claim → build + tests → preview
  URL. HANDOFF is updated in a separate docs-only PR (workflow rule 31).

---

## §14 — File-header contract

Forward-only convention for new files with non-trivial logic (>50 LOC,
central-component, or security-sensitive). Existing files retrofit only
when otherwise edited. 6 fields, omit lines that don't apply:

```
"""
Module:   <filename, no path/ext — pure label>
Purpose:  <1-2 sentence outcome, not implementation>
Touches:  <DB tables / Cloudinary / Resend / Twilio / Anthropic — side
          effects invisible from imports>
Does NOT: <inverse responsibility — point at the sibling file>
Related:  <file:line refs, not whole-file refs>
History:  <MEH-XX (creation); MEH-YY (revision); MEH-ZZ (incident)>
"""
```

**Does NOT** is the highest-value field — anti-knowledge ("not here,
see `producer_me.py`") saves more grep cycles than positive description.
**History** updates in the same PR that meaningfully revises the file
(cross-link: workflow rule 11).

Canonical exemplars, one per language style:

1. `backend/app/rate_limit.py:1-46` — Python `"""..."""` with full
   MEH-256 incident trail (Railway `X-Real-IP` discovery), Touches
   (slowapi limiter), Related (`config.py`).
2. `frontend/components/Footer.jsx:1-40` — JSDoc `/** ... */`:
   top→bottom structure, scope guarantees (`POST /newsletter`
   untouched), about-decision (WCAG contrast vs brand-token).

New files mirror whichever style matches the language.

**The header feeds the code index (MEH-3604).** `python3 scripts/code_index.py
<word>` lists each module's `Purpose:` line (or first sentence), computed from
the code and not kept in git (MEH-4440; how to search: `docs/CODE_INDEX.md`), and `tests/test_meh3604_code_index.py`
fails on a new module with no header at the top of the file (a tool pragma such
as `// eslint-disable` is not a header). Before writing a helper or component,
search the index.

---

## §15 — Sentinel markers (grep-able anchors)

Three inline-comment conventions that make `grep` precise. CC's primary
navigation is grep (Cherny, Anthropic, March 2026), not a vector index.

**1. `# MEH-XXX:` — history anchor.** Near any non-trivial decision, drop
`# MEH-XXX:` (or `// MEH-XXX:` for JS/JSX). Marks the Linear issue that
introduced or last touched the line. Exemplars: `backend/app/rate_limit.py:31`
(MEH-256 real-client-IP), `frontend/components/Header.jsx:11` (MEH-29
sticky). Every PR adding non-trivial logic drops at least one anchor.

**2. `# DO NOT:` — anti-pattern anchor.** Format:
`# DO NOT <action> — <reason / MEH-XXX>`. For code that LOOKS editable
but is structurally locked. Example:

```python
# DO NOT add column changes here — Alembic only since MEH-267
# (root cause of MEH-265 incident).
```

The anti-knowledge is more valuable than the positive code next to it.
Prose sibling: `.claude/rules/backend.md` "Never add PostGIS".

**3. `# REUSES: <file:line>` — pattern provenance.** When copying a pattern
from another file: `# REUSES: backend/app/routers/producers.py:142 —
slowapi limit + Hebrew error`. `<examples>` blocks in prompts are
ephemeral; REUSES anchors are permanent — they give the next CC session
the provenance for free.

**4. A "temporary" carries its expiry (MEH-3144).** A comment with `TODO`,
`FIXME`, `HACK`, `@deprecated`, "strangler" or "DELETE THIS FILE" needs
`LEGACY(YYYY-MM-DD, MEH-1234)` on that line or a neighbour.
`scripts/checks/temporary-marker-guard.sh` fails without it, and
`legacy-expiry-check.sh` fails when the date passes. Prefer finishing it now.

**Discovery recipe:**

```
grep -rE "# (MEH-[0-9]+|DO NOT|REUSES):" backend/ frontend/
```

Forward-only — existing files retrofit only when otherwise edited.

---

## §16 — File size: read-whole is the target (13/11/2026)

An agent reads a big file in slices and misses what is outside the slice.

- **New source file ≤ 1,500 lines** — `scripts/checks/file-size-ratchet.sh`
  fails above that (scans `backend/app`, `frontend/{app,components,lib,hooks}`, and
  since 20/11 also `tests/`, `frontend/__tests__/`, `frontend/e2e/`, `scripts/`,
  `backend/scripts/`; only `lib/generated/` excluded).
- **A PR adds at most 20 lines to a source file that ends over 1,000** (the same
  guard; warns until 30/12/2026, then fails; Sapir 23/12). More goes in a file of
  its own; a revert adds a `growth-ok: <why>` comment, which counts for that PR only.
- **A file in `scripts/checks/file-size-baseline.txt` does not grow.** When a
  task touches one, put the new or changed part in its own module and import it
  (a router helper → `backend/app/services/`, a dashboard card → its own file).
  Growth prints a warning now; lower the baseline number when the file shrinks,
  never raise it.
- Don't split a big file you aren't otherwise changing — no refactor-only PRs
  before launch. **Exception (Sapir 20/11):** the 11 test/script files that were
  over the cap when tests joined the scan are split on purpose, mechanically
  (move whole groups, prove the same test IDs collect before and after).
  **And (Sapir 23/12)** the five backend files that sat at the limit.
- **How a test file was split (MEH-3540).** pytest: `tests/<stem>.py` imports
  its tests from `tests/_<stem>__pNN.py` (node ids unchanged; a test missing
  from that import list never runs, and `tests/test_meh3540_split_parts_collected.py`
  catches it). Playwright: `<name>-NN.spec.ts` + `_<name>-shared.ts`. vitest:
  `<name>-NN.test.jsx`, with the `vi.mock` header repeated in each file.
  Scripts (MEH-3542): `seed_demo_business.py` and `action_map.py` keep their
  entry file and re-export every name from `_<name>_pNN.py` parts; code that
  reads a name a test patches on the module (`utc_now`, `engine`,
  `SessionLocal`) stays in the entry file, or the patch would miss it.

---

## §17 — New files are type-checked (13/11/2026)

Types are the fastest feedback an agent gets. No TypeScript conversion — only
new files opt in. The legacy list in
`scripts/checks/typed-new-modules-baseline.txt` was drained on 09/12/2026
(628 files on 14/11, MEH-3158): it holds only its header, and nothing is
ever added back to it.

- **New `backend/app/**/*.py`** → add it to `[tool.mypy].files` in
  `backend/pyproject.toml` in the same PR. The `Backend mypy (ratchet)` job
  then holds it to `--strict` (`backend/scripts/mypy_baseline.py` reads that
  list).
- **New frontend `.js`/`.jsx`** under `app/`, `components/`, `lib/` → first
  line `// @ts-check`. `frontend/__tests__/ts-check-files.test.js` type-checks
  every opted-in file (gentle mode: no implicit-any demand). Add JSDoc
  (`/** @param {{ producer: object, limit?: number }} props */`) where it flags
  a missing optional prop.
- `scripts/checks/typed-new-modules.sh` fails a new file that skips either.
  Escape: `guard-ok: <reason>` in its first 3 lines.
