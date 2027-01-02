---
name: mehamakor-past-bugs
description: "The bugs Mehamakor really had: about 1,500 past fixes in 15 patterns, with how to look for each. Use as a second pass on a bug fix or on a change to orders, sign-ups, permissions, statuses or money, before a fix is called done, and when asked 'איזה באגים כבר היו לנו'. לא בשביל: ניסוח ועיצוב."
---

# Bugs this site already had

Every pattern below came back many times. The numbers are fixes that landed
between April and 26/12/2026, then how many of them since November.

## How to use it on a diff

First review the diff the usual way. This does not replace that review: in the trial of
27/12/2026 a good reviewer without this page found the same 8 of 15 old bugs. It is a
second pass, for what a review of the
diff does not see: the bug is usually in a file that did not change. **Write these three
lists before judging, from a search and not from memory:**

1. **Twins.** Every other place that does the same act or answers the same question:
   owner route, admin route, MCP tool, scheduled job, list, detail page, filter, count,
   dashboard tile, email. One line each: same rule, or different.
2. **Readers.** For each column, status or setting whose meaning or place the diff
   changes: grep every read of it in `backend/app` and `frontend`. One line each: still
   right, or now wrong.
3. **What hangs on it.** The orders, sign-ups, photos, links and messages that depend on
   the thing that changed. One line each: what becomes of it, and who is told.

A line that says "different", "wrong" or "nobody" is a candidate. Then take the patterns
from the table and do their "Check". Report file:line, the exact input or order of events
that breaks it, and what the person sees. No such input means no finding. "Held by" is
already checked by a machine: ask only what that check cannot see.

| The diff touches | Read |
|---|---|
| a route, service or query in `backend/app` | 1, 3, 4, 5, 6 |
| a form, or a schema | 1, 2, 5, 7 |
| a new status, date, or cancel / pause / delete | 1, 3, 9, 10 |
| orders, bags, group buys, sign-ups | 1, 3, 6, 8, 9, 11 |
| a test, new or changed | 15 |
| `fetch`, `.catch`, a loading or empty state | 2, 7, 12 |
| text shown to people, prices, terms | 8, 13 |
| a migration, a model, a delete | 5, 10 |
| only a screen's look or layout | 12, 14 |

## The patterns

### 1. One rule, kept in several places (133, 66 since November)
The rule was fixed or added in one place and an older copy went on answering
differently: filter and card, preview and send, server and browser, admin and owner,
site and MCP tool.
- #7424: "איסוף עצמי" looked only at pickup points, so a business that hands orders
  over at its main address vanished from the filter. #6738: the order preview ran
  fewer checks than the send, so a customer said yes to an order that was refused.
- **Check:** say the rule in one sentence ("who can be ordered from today"). Search for
  every place that answers it: list, detail page, filter, count, sitemap, email, MCP
  tool, admin. Do they call one function? For each place, find an input on which the
  two disagree. `python3 scripts/code_index.py <words>` finds the existing owner.
- **Also look for the twin the diff did not touch:** the owner route changed, so read the
  admin route for the same act (lock, allowed moves, email). #4250: the admin could
  still reopen a cancelled group buy that the owner's route protected.
- Held by: `one-owner-per-job.sh` and `docs/DATA_OWNERSHIP.md`, for listed jobs only
  (the first one reads `frontend/` alone).

### 2. A failed read treated as an answer (62, 30)
A network error, a 500 or a timeout became "does not exist", "signed out", "empty"
or a default value. Worst form: the form then saves that default over real data.
- #7597: nine pages said a business does not exist when the connection was weak.
  #7297: a failed load followed by a save wiped stored choices.
- **Check:** for each `catch`, `.catch`, `?? []`, `|| null` and non-200 branch: what is
  shown, stored or sent next? Only a real 404 means missing, only a 401 means signed
  out. Can Save be pressed when the read did not succeed?
- Held by: ESLint `structural/failed-is-not-missing`, `failed-read-then-save-guard.sh`.
  They do not see a failure that a helper two files away already turned into `[]`.

### 3. A state or date nobody thought of (73, 54)
The code handles the usual status. The bug was in a combination: paused business with
an open order, recurring workshop after its first date, rejected and then edited.
- #3747: group buys of a business that was not approved stayed public. #5235: a
  business taken off the site left orders waiting and the buyers were not told.
- **Check:** list the values of every status in the diff from `docs/STATE_MACHINES.md`
  and walk each one, also: recurring, no end date, vacation, Shabbat, already started,
  cancelled, zero left. When a parent changes (pause, block, delete), what happens to
  each open child, and who is told? What does an **edit** take from people already in
  (fewer places, another date, another way to sign up: #4638)? A rule checked when
  something was created or proved: is it still true after a later change of phone,
  email, owner or category (#4593, #4585)? Is there a side door (toggle, resubmit, bulk
  action, MCP tool) that reaches the new state without the gate? (#4487, #3010)

### 4. Who may see or do it (95, 39)
- Record ids taken from the request without checking whose they are, a secret or
  private field in a public answer, a code or link that works twice, a limit that one
  caller can use up for everybody.
- **Check:** for each route: which line proves the record is the caller's? Which test
  calls it as another owner? A url, photo or id that arrives from the client: could it
  belong to someone else, and what does the code then delete or show? Is the same
  protection on the sibling routes and on the MCP tool?
- Held by: `test_meh4454_route_access_map.py` for who may call, not for whose record.

### 5. A field lost between form, schema and table (50, 9)
One side has the field and the other drops it in silence. Zod and Pydantic strip what
they do not know, with no error.
- #5395: the admin note was saved but never sent back, so the next save erased it.
  #2694: sign-up wrote three of four delivery fields.
- **Check:** follow each new or changed field through six places: form, request schema,
  the write, the column, the response schema, the browser's schema. Then reopen and
  save without touching it: is it still there? `0`, `""`, `false` and `null` are four
  different answers.
- Held by: `openapi-codegen-drift-guard.sh`, `length-cap-sync-guard.sh`, the `*Parity` tests.

### 6. Two at once, or twice (23, 13)
- #7318: two people editing one business erased each other. #7683: a decision from an
  old list undid a newer one. #7678: sending again after a lost answer made a second order.
- **Check:** for each write: two tabs, a double tap, a retry after the answer was lost,
  a list opened an hour ago. Read-then-write needs a lock or a conditional UPDATE. A
  form that sends the whole record needs `seen` (`services/edit_conflict.py`,
  `lib/use-seen.js`). A create needs a key that stays the same on retry (`lib/send-once.js`).

### 7. It said it worked and it did not (60, 28)
A swallowed exception, a button that does nothing, a message printed where nobody
sees it, a job that stopped with no alert.
- #7536: a refused order printed its reason under the sheet's footer. #4688: a
  scheduled check failed to report for weeks and nobody knew.
- **Check:** force each step to fail. Does the person see it, on the part of the screen
  they are looking at? Is the success text shown only after the answer? A background
  job: who learns that it did not run? After a step that cannot be undone, what is
  left if the next step fails?

### 8. The text promises what the code does not do (81, 37)
Often true when written, then the code changed. Also the opposite: a new rule with no
line that tells people.
- #4577: the privacy page promised immediate deletion and rows keyed by email stayed.
  #7696: sentences on prices and checks that were no longer true.
- **Check:** search `messages/he.json`, `en.json`, the emails, the FAQ, the terms and
  `llms.txt` for the behaviour the diff changes. For each sentence, name the line of
  code that makes it true. Look for numbers, "תמיד", "מיד", "כל", "חינם".
- Held by: `SiteClaimsEnforced.test.js`, `PricingCopyGuard.test.js`, for listed claims.

### 9. The wrong person hears, or nobody does (36, 19)
- #7698: a business was not told what became of an order it waited on.
- **Check:** for each change of status, write who should hear, by which channel, and
  when. Then what happens with no phone, no account, WhatsApp off, a staff member, an
  owner who left. Can the same change send twice? Is the row in `docs/NOTIFICATIONS.md`?

### 10. Data deleted, orphaned or not there yet (61 with privacy, 33)
- #3765: deleting a business with a group buy returned a 500. #4577: rows keyed by
  phone or email survived an account deletion.
- **Check:** a new table: what happens to it when the user or the business is deleted,
  and in the nightly purge? A deleted file: does another row still use it? A migration:
  does the old code run on the new schema and the new code on the old one, during the
  minutes of a deploy? Does it hold on rows that already exist?
- Held by: `alembic-head-guard.sh`, `test_alembic_roundtrip.py`.

### 11. Money (22, 20 since November)
Few, all costly, nearly all new. Price in one place and a different total in another,
a price on something not on sale, free text read as a number.
- **Check:** one function computes, everything else shows its result. Try: a size with
  its own price, a gram price, quantity 0, no price, delivery fee 0 against none, a
  change after the order was sent, a refund. Load `israeli-billing-receipts` as well.

### 12. The screen's memory is wrong (222 with the first frame and lost typing, 137)
Back, a second tab, a cached page or the server's first drawing shows an old state.
- #7594: Back on a phone left the page instead of closing the sheet. #5345: the
  browser's clock redrew a page that the server had drawn.
- **Check:** open, act, Back, Forward, reload, sign out, sign in as another person. Is
  anything drawn first and then replaced or moved? Is anything typed or tapped before
  the page woke up kept? Does it depend on `window`, the time or storage during render?
- Held by: `clock/no-clock-in-render`, `KeptTextGuard.test.js`, `docs/BUG_PATTERNS.md`.

### 13. The time in Israel (35, 20)
- #7012: an event time was read in the server's zone.
- **Check:** use `utils/clock.py` and `lib/israel-date.js`. Try 23:30, the night the clock
  changes, Friday afternoon, and a deadline against the start of the thing it is for.
- Held by: `israel-clock-guard.sh`, `utc-owner-guard.sh`.

### 14. Screens and typing (564 together)
Machines hold much of it. Look only for what they miss:

| Kind | Fixes | Held by | Look for |
|---|---|---|---|
| Narrow phone, iPhone | 163 | `viewport-unit-guard`, `text-wrap-guard`, E2E at 390 px | the longest real Hebrew value, larger text |
| Layers | 76 | `z-index-tokens`, `structural/dialog-contract` | cookie banner, map, keyboard open |
| Accessibility | 77 | axe E2E | focus after close, what is read aloud |
| English and direction | 105 | `structural/locale-router`, `rtl-logical-props-guard` | links that drop `/en`, numbers and phones inside Hebrew |
| What people type | 49 | `length-cap-sync-guard`, `maxlength-literal-ratchet` | only spaces, a pasted phone with dashes, the longest text, a value that was valid when saved |
| Search engines | 48 | sitemap and metadata tests | a page that is empty, hidden or 500 and still in the sitemap |
| Speed | 46 | `page-weight-gate` | a query per row, code loaded and not used |

### 15. A test that keeps the bug in place
The test was written together with the code and repeats its assumption, so it goes red
only when someone fixes the bug. Two tests expected no email when a group buy reached
its goal, while the joining email promised one (27/12/2026).
- **Check:** for each test in the diff, and each one the fix turned red, that expects
  "nobody is told", "nothing changes", "only once" or "refused": say in one sentence what
  the person was promised on the screen or in the email for this exact state. The promise
  and the test disagree: the test is the bug. No reason in its comment is also a finding.
- **The other way round finds more:** take the sentence that promises, name the code that
  keeps it, then walk paused and back on the site, moved date, under way, admin instead of
  owner, and the second time.
- Held by: `tests/test_*_sequences.py`, for orders, bags, group buys and sign-ups only.

## Traps of this codebase

A good reviewer who does not know this repo misses these. Each one was a real bug.

- **The database session does not flush by itself** (`autoflush=False`). A count or a
  query after an in-memory change still sees the old rows. Look for `db.flush()` (#4813).
- **A row loaded earlier in the request is stale.** `with_for_update()` on it returns the
  old values too, unless the query has `populate_existing()`. Then the check under the
  lock checks nothing (#4249). Refresh the row before judging it (#4306).
- **`Producer.products` hides drafts and products an admin hid. `db.query(Product)` does
  not.** A query whose result reaches a customer uses `Product.on_public_page()` or
  `menu_product_clause()` (#4811).
- **Dates leave the server as UTC without a `Z`.** `new Date(value)` reads them as local
  time, 2 to 3 hours off. Use `parseNaiveUtc` in `lib/dates.js` (#4582). No check holds this.
- **A child row with a NOT NULL parent** makes deleting the parent a 500 when the
  relationship has no cascade or `passive_deletes` (#946, #3765). Held by the scan in
  `test_meh2503_delete_with_group_buys.py`.
- **An error's `detail` is a string, an object or a list.** Rendering it as it is crashes
  the page. Use `errorMessage` in `lib/errors.js` (#6736).
- **Next keeps the page just left alive** (`cacheComponents`). State, open sheets and
  timers are still there on the way back.
- **A lenient sign-in check turns an expired session into a guest in silence** (#2281, #4820).
  Held by `prose-rules-guard.sh` R2.

## After every fix

The history is only as good as its last row. In the fix PR:
1. Add one line to the body: `Pattern: <key>`, with a key from the third column of
   `docs/bug-history.tsv` (for example `Pattern: state-gap`), or `Pattern: new, <a few words>`.
2. Second bug of a kind that is not above: add a pattern here in the same PR, with how
   it looks, one PR number and one check. A pattern that a new guard now holds
   completely: shorten it to its "Held by" line.
3. Prefer a test or a guard to a line here (Bug Protocol step 3).

`python3 scripts/pr/bug-history.py` adds the rows of the fixes that merged since the
last one. Run it in a docs-only PR, about once a release. With `--returned` it writes
nothing and lists the types that came back although a check holds them; the monthly
issue of `recurring-checks.yml` carries that list.

## Bugs with a written recipe

`docs/BUG_PATTERNS.md` holds the cause and the fix to copy. Read only the section that
fits: `grep -n '^## ' docs/BUG_PATTERNS.md`, then those lines.

| You touch | Sections whose title starts with |
|---|---|
| a map, popup, dialog, bottom bar | Leaflet; A dropdown; Full-screen; A full-screen overlay; A bottom layer |
| first load, a provider, a field typed in early | A root provider; A hydration error |
| lazy code, prefetch, the error screen | A lazy add-on; "נסו שוב"; A tap on a card |
| the business page, cards in a grid | Duplicate; Same fact; Grid card |
| Google sign-in or profile, the AI client | GSI; A dead Google Place ID; Anthropic |
| a check that a page returns 404 | The MEH-1398 |
| an email address or password field on a phone | An email address; RTL eye |

## More

- `docs/bug-history.tsv`: every fix, by pattern. Do not read it whole. Search it:
  `grep -P '\tstate-gap\t' docs/bug-history.tsv | grep -i 'order'`.
- `docs/audits/past-bugs-2026-12-27.md`: how the list was collected, what it cannot
  contain, the trial on old bugs and what it missed, and the checks worth building.

## Gotchas

- **Do not write an open bug here or in the history.** The repo is public. Only fixes
  that merged.
- **The PR title says where the bug was seen, not where it lives.** "Flaky" E2E tests
  were often a real bug on the first frame (#5993).
