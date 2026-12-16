# REVIEW.md

Rules for code review only (/code-review and the Code Review service). Project
rules stay in CLAUDE.md and .claude/rules/; this file does not replace rule 5a.
Each rule names the past bug it comes from; the test set is in
.claude/code-review/eval/.

## Important

1. **A check has to be able to fail.** When a diff adds or changes a guard, a
   floor, an assertion or a pre-flight check, ask what input should make it
   fail and whether it still does. Flag as important any change that feeds the
   checked value from a source that always passes (an API payload, a constant,
   a fallback). Page text read with `textContent` includes inline `<script>`,
   and Next inlines the RSC payload there, so a length or "has text" check on
   `textContent('body')` passes on an empty page; visible text is `innerText`.
   (pr-4145, fixed in #4152.)

2. **When the server narrows what it accepts, check its callers.** A diff that
   limits transitions, statuses, enum values or required fields on an endpoint
   must leave every caller sending only what is now accepted (buttons offered,
   fields sent such as `expected_status`). Same for a count or cap whose unit
   changes (per hour becomes per hour and place): every place that counts it
   must change too. (pr-4250 fixed in #4258; pr-5708 fixed in #5720.)

## Nit

- Wording of comments, docs and log lines, import grouping, and duplicated
  comments are nits, never important.
