---
name: simplify
description: "Tidy the code changed since the last commit: reuse what exists, cut what is not needed, drop repeated work, with no change in behaviour. Use before each commit that touches code; not for commits of docs or tests only. For bugs, see code-review."
---

# simplify: tidy the changed code before it is committed

This file replaces Claude Code's built-in `/simplify` in this repo. Being here is
also what makes Claude Code run it before each commit; the built-in one does not
count for that.

## What to read

`git diff HEAD`, plus new files you are about to add. If someone names a branch,
a PR or a file, read that instead. Skip docs and tests, generated files
(`openapi.json`, snapshots, lockfiles) and Alembic revisions.

## How much to spend

- Up to about 400 changed lines: read it yourself, once. No subagents.
- More than that: split by area, one Sonnet subagent for each area, at most four.
  They report and do not edit; you check each finding and make the change.

## Four questions

1. **Reuse.** Does this exist already? Search with
   `python3 scripts/code_index.py <words>` and in the files next to the change.
   Use the helper only if it gives the same answer for empty, missing, zero and
   time-zone cases.
2. **Simplification.** Is there code nobody reads, state that can be computed, a
   block copied with a small change, a wrapper that does nothing?
3. **Efficiency.** Is there a query inside a loop, the same fetch twice, or calls
   that wait for each other with no need?
4. **Depth.** Is this a special case where one small change underneath would do?

## What must stay the same

- Behaviour, visible text, markup and ARIA, API answers, the order of errors, logs.
- Comments that explain a decision, and every guard or check (workflow rule 32).
- Files that the change did not touch. Name a finding there in the PR; don't fix it here.

Removing lines is better than adding a layer. Two short similar blocks may stay.
If you are not sure a change is safe, leave the code as it is.

## At the end

If you changed something, run `python scripts/test_related.py`. Say in one line
what was simplified, or that nothing needed it. A real bug found on the way is
fixed in its own commit, with its own test (workflow rule 50).
