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

Two questions about where new code was put, for every diff, both sides
(MEH-4467, Sapir 25/12/2026: code that works but was added without looking at
how the rest is built):
- **Is it in the right place?** A rule about money, dates or permissions belongs
  in `backend/app/services`, not in a route; what two screens share belongs in
  `lib/` or `components/ui/`, not in one of the pages. A WARNING from
  `scripts/checks/import-direction.sh` on this PR is a finding.
- **Does it go through what already exists?** Name the function, service or
  component that already does the nearest thing (`scripts/code_index.py <words>`),
  and say why the diff does not use or extend it. No reason is a finding.

For a diff that adds a screen state only the browser knows (an empty list, an
error, a closed sheet), ask if it has a row in `docs/checks/rows/`: no guard
can see it (`docs/checks/README.md`).
Three questions for every diff. Each is a kind of bug a review here ran on and
let through (measured 24/12/2026, `docs/evals/reviewer.md`):
- **What cannot be undone, and what comes after it?** For a cancel, delete,
  payment or send followed by another step (storage, navigation, a second
  request): what is left when that later step throws, or returns false without
  throwing? The step that can fail goes first, or its failure is handled.
- **Where else can the same failure happen?** List the other routes, sign-in
  ways, roles or screens that do the same thing. One the diff left with the
  failure it fixes elsewhere is a finding with its own number, also when the
  code is older than the diff or the author calls it out of scope.
- **Does the longest value fit?** For a control or cell with a fixed width
  (`w-*`, `max-w-*`, `truncate`): take the longest text it can hold from
  `messages/he.json`, with its padding and arrow, at 390 px.

For a bug fix, repeat the search its `Siblings:` line names (rule 50) and add
one of your own, by the cause and not by the words of the report. Check two of
the places it left. A place it missed is a finding.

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

---
Extra step for PRs that touch a page, a form, a sheet or a fixed bar. Each line
is a state in which a real bug sat on this site until 23/12/2026 because every
test began one step after it (Sapir asked for a fixed list, so it is not found
again by chance). For each line that fits the diff, say what the code does and
cite it; «not checked» is an answer, a guess is not:
- **The cookie question is still unanswered.** Most specs answer it first. Open
  every sheet and bar the diff touches: can its lowest button be pressed? A bar
  at the bottom edge adds `--cookie-banner-h`; a sheet that covers the page
  sits above `cookie-banner` in `Z_INDEX` (`frontend/tailwind.config.js`). The
  map's sheet is the exception: the banner hides while it is open.
- **Back to a form after sending it.** Next keeps the page just left mounted,
  so what was typed, a «sent» message or a disabled button is still there.
- **Sign-out on a shared device.** What the first person typed, searched or
  opened is not shown to the next one, also after Back.
- **Back and Forward in the middle of a process**, and again after it ended.
- **The connection drops between the press and the answer.** The screen says so
  and what was typed is kept.
- **One request fails while the server is up** (a 500, a time-out). Count the
  retries: a retry on render can loop.
- **The browser says it is offline and the server answers.** `navigator.onLine`
  is a hint; it must not block sign-in, a payment step or a delete.
- **Keyboard and screen reader after a link to another page, or after a sheet
  closes.** Focus lands on the new content
  or returns to the button that opened the sheet, not on something hidden.

---
Extra step for every PR: the rules no check can hold (the full list, with what
holds each rule, is `docs/audits/rules-enforcement.md`). Answer each line that
fits the diff, with file and line:
- **Ownership.** For every route in the diff that reads or changes one record
  by its id: which line proves the record belongs to the signed-in user, or
  that the user is an admin? `tests/test_meh4454_route_access_map.py` checks
  who may call a route, not whose record it returns. Name the test that calls
  it as another owner and gets 403 or 404; if there is none, that is a finding.
- **A guard that still runs but checks less.** `guardrail-shrink-guard.sh` sees
  a protection that was removed, not one rewritten; a rule replaced by
  other text as long is not seen either. In a diff under
  `scripts/checks/`, `.claude/hooks/` or a `*-baseline*` file: what did the old
  version fail that the new one passes? Each new baseline row needs its reason.
- **`Guardrail change:` is a claim.** Open the message it names. No
  message from Sapir about this change means it is not approved.
- **`CVE check:` is a claim.** Does it name the libraries this diff uses?
- **A new status, service, limit or notification.** Is it in
  `docs/STATE_MACHINES.md` or `docs/SYSTEM_MAP.md`, and does a notification
  follow the channel rules (admin email urgency included)?
- **A warning is not a pass.** Read the `WARNING` lines in «Repo guards»:
  `Skills:`, `Reuse:` and the VRT baseline check warn and do not block.
