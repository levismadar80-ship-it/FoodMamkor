
ci: the real-clock test guard reads the server tests (MEH-4467)

Before: the guard that stops new tests from depending on the hour looked for the server tests in `backend/tests`, which never existed. Since 19/12 (#6909) it had checked none of the 1,313 files in `tests/`. Its OK line gave one total, so nobody saw that the server half was zero.

After:
- It reads `tests/`, and fails when either half finds no test files. The OK line prints both counts.
- A freeze counts only when a clock is what gets replaced (`setattr(indexnow, …)` used to count), and `guard-ok` only next to the read (comments about made-up passwords had excused whole files).
- `--update-baseline` only removes lines.
- 315 existing files join the list (313 server, 2 screen). They run as before; only new files fail.

Still open: one real freeze excuses its whole file, and a file on the list may gain reads. A line added to the list by hand shows only in the diff.

Shown failing: a scratch tree with one unfrozen server test. Staging's guard: `OK`, exit 0. This one: `tests/test_new.py:2: reads the real clock`, exit 1. The self-test runs first on every run, 11 trees plus two for `--update-baseline`, one of them with tests only in `backend/tests`.
`run-all.sh`: 138 guards, 0 failed, 4 warned.

Existing solution: extends real-clock-test-guard.sh; freezegun and Vitest fake timers are what it points to.
Screenshots: n/a (CI only).
Real data: n/a (CI only).
Big sites: n/a (CI only).
Business types: n/a (CI only).
Privacy: n/a
Skills: none fit (CI and guard scripts).
Reviewer: not needed — a check that only reads files; no money, sign-in, privacy or stored data.

Closes nothing; part of MEH-4467.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2XjTv84WLK6BXkCd3c
