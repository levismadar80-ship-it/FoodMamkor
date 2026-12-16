Run adversarial review on all changed files in this PR before we merge.

Find the real bugs, edge cases and regressions in the changed files. Check
each one against the code before you list it; leave out what you could not
confirm. (The FINDER → ADVERSARY → REFEREE script was dropped 10/12/2026:
the model checks its own findings, and a scripted reasoning pass only costs
tokens — claude.dev «Unhobbling agent harnesses».)

Also check reuse, for any diff under `frontend/`: does it hand-write
something that has an owner in the «Shared components» table of
`frontend/components/CLAUDE.md` (a button, field, dialog, message, heading,
toggle, empty state, tooltip, loading state, back link, date print)? A new
component file that duplicates an owner, or a copy of an owner's classes, is a
real issue: the fix is to use or extend the owner. A new primitive in
`components/ui/` without a row in that table is one too.

Output: numbered list of real issues only, with file + line number.

---
Extra step for PRs touching `backend/app/auth.py`, `backend/app/routers/upload.py`, or any permissions/role-check code:
- Web-search CVEs for the libraries involved (fastapi, python-jose, slowapi, httpx versions in requirements.txt)
- Add any applicable CVEs to the findings, checked like the rest

---
Extra step for PRs that add a shared test helper, change a test setup file
or patch a library in tests (`frontend/__tests__/setup.js`,
`frontend/__tests__/helpers/**`, `tests/conftest.py`). It runs for every test
in the suite, so ask (MEH-4431, 16/12/2026: a fresh review found 3 of these
after the code was written):
- Can it turn a failing test green without anyone seeing? A rescue, retry or
  fallback must print or count what it saved.
- Does it run the test's callback, request or fixture more times than before?
  Name a test that has a side effect there (a click inside a `waitFor`).
- Fake timers, a mocked clock, a failing test's error message and its cost:
  does each still behave as before?
- Does its guard test go red with the helper switched off (run it), and does
  each case in it? A case that is green either way is removed, not kept.
