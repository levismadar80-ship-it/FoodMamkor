# .claude/rules/ci-and-merge.md: notes

## CI, PRs and merging: the full text

- The full text of the rules that `workflow.md` and `testing.md` only name.

## /loop — usage patterns

- Each iteration costs quota.

## Rule 26: verify PR scope

- (16/12: «אל תסגור pr סתם»)

## Rule 29: Linear auto-reopen guard

- The CI job is warn-only and fires after the damage.
- Measured: (`Refs` closed 2/5).

## Rule 38: full self-check before the queue

- `Visual review`: It is paid, so it runs only with the `merge-queue` label or by hand.
- `Visual review`, a floating button over a row: a `Screenshot state: … show <the row>` gives the reader the other shot that clears it. Each answer line is sent whole up to 4,000 characters; until 30/12 it was cut at 500 with no sign (21 of 57 PRs).

## Rule 39: red E2E gate

- Flake with no card: #4316.

## Rule 40: full E2E once per batch

- Skipped run is not evidence: MEH-2956.

## Rule 41: no merge into a red staging

- `fixes-staging-red` without asking: (Sapir 22/12, card «כן, מעכשיו בלי לשאול»).

## Rule 46: draft first, ready once

- Every label, unlabel and body edit on a ready PR starts its own `PR Checks` run, and a late `run-e2e` cancels the E2E run already going.

## Required status checks + docs-only merge (MEH-716)

- `Full checks` is a queue condition, so the light green never queues a PR.
- `E2E gate` has no ruleset vote: ADR-028, amendment 27/07.
- Drafts copy the `Env drift` run: MEH-4178.
- Nightly skip: MEH-3507.
- VRT bot App token starts CI: (measured 21/12: commit f3a840f got 17 check runs).
