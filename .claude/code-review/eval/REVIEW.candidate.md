# REVIEW.md candidate (not active)

Not read by any reviewer until it is copied to the repo root as `REVIEW.md`.
The 2026-12-18 eval (results-2026-12-18.md) did not yet prove it: every gain
was on a case the rules were written from.

Rules for code review only (/code-review and the Code Review service). Project
rules stay in CLAUDE.md and .claude/rules/; this file does not replace rule 5a.
The test set is in .claude/code-review/eval/.

## Important

1. **A check has to be able to fail.** When a diff adds or changes a guard, a
   floor, an assertion or a pre-flight check, ask what input should make it
   fail and whether it still does. Flag as important any change that feeds the
   checked value from a source that always passes (an API payload, a constant,
   a fallback). Page text read with `textContent` includes inline `<script>`,
   and Next inlines the RSC payload there, so a length or "has text" check on
   `textContent('body')` passes on an empty page; visible text is `innerText`.

2. **When the server narrows what it accepts, check its callers.** A diff that
   limits transitions, statuses, enum values or required fields on an endpoint
   must leave every caller sending only what is now accepted (buttons offered,
   fields sent such as `expected_status`). Same for a count or cap whose unit
   changes (per hour becomes per hour and place): every place that counts it
   must change too.

3. **A failure path that changes what is stored or shown is important, not a
   nit.** When a diff adds a fallback, a fail-open default, an early `return`
   on error or a `.catch`, follow what happens next: if the fallback value is
   saved as if it were a real result (a verdict, a status, a cache entry), or
   a follow-up step that the success path runs is skipped so the user sees a
   wrong or empty state, raise it as important and name the input that takes
   that path.

## Nit

- Wording of comments, docs and log lines, import grouping, and duplicated
  comments are nits, never important.
