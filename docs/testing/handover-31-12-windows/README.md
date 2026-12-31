# Every window, every night: handover to the other account, 31/12/2026

This branch only carries files and is never merged. Delete it when the patch below is in.
From the thread «Improve button placement across the site». Nothing else of it is open.

## Already with you, nothing to do
- Button placement (#8462) and the lone buttons (#8584): #8462 is in group 1, #8584 is on staging.
- The «* שדה חובה» line and the email that changes only after a click: both in group 2.

## 1. `every-window.patch`: after the three groups are on staging
Every window of the site (a dialog, a sheet, a question before a delete) is opened every night on the
example site, on a phone and a computer. Approved by Sapir 30/12/2026. PR text: `every-window.md`.

It is a patch and not a branch, because it is built on group 3 (`feature/meh-4467-next-3`, 34b2b6ad6),
and a branch that far from staging is refused at the commit.

```
git fetch origin staging feature/meh-4467-every-window-handover
git checkout -b feature/meh-4467-every-window origin/staging
git show origin/feature/meh-4467-every-window-handover:docs/testing/handover-31-12-windows/every-window.patch | git apply --3way --index
cd frontend && npx vitest run __tests__/WindowListCoverage.test.js
```

- `WindowListCoverage.test.js` names each window that was added since: give it a line in
  `frontend/e2e/window-list.ts` (who opens it, what is pressed, what proves it is the one).
- It needs fresh example rows (`backend/scripts/example_windows.py`) before the site is built. A site built
  on an older example database keeps its pages: clear `frontend/.next/cache/fetch-cache` and build again.
- Not after `97-every-form` on the same database: that one deletes rows the windows need. In GitHub the
  windows run first.
- A `reads` address in the list must not also match the page's own path (write `/api/…`).

## 2. After it is on staging
1. Read the first nightly run once («Every form (nightly)», step «Open every window and take its picture»).
   A window that failed: open its picture in the gallery, fix the window or its line, never skip it.
2. Mark the windows in the checks tracker (`docs/checks/rows/windows.tsv`), `BillingPayments` too.

## 3. Waits for something else
- Order, payment, sign-in and cancel on a real iPhone and Galaxy, without sending anything: waits for the
  BrowserStack details in GitHub (already on Sapir's list in the merge handover).
- Storybook (#8465) waits for Sapir's look at its pictures. After it lands: stories for windows with several
  states, first the order, the payment and the cancel (Sapir 30/12/2026).

## What was checked, and what was not
On group 3 (34b2b6ad6) with the patch, on a local example site, 31/12/2026:
- Every window, phone and computer: all pass (205, and 5 more exist on one size only and are skipped on the other).
- Every form on a phone: 143 of 143. 141 passed in one run on a fresh database; two group-buy entries failed there,
  the step of the first was corrected and both passed in a run of their own.
- `100-assistant`, `80-small-targets-phone`, `103-every-window`: pass. The build and the TypeScript of the e2e files: pass.
- Unit tests of 186 related files: 2,449 pass, one of them (`GroupBuyPickupList`, the note) only when run again. It was not
  reproduced, on a loaded machine. If it fails for you, look for the cause.
- `scripts/checks/run-all.sh`: 139 of 140. `live-site-contract-guard` needs the PR body. The guards that read commits did
  not see the change, because it was not committed.
- The patch was applied to a clean copy of group 3 and gave the same files.

Not checked: the job in GitHub, and the patch on staging after the groups land (it may conflict there).

The patch also takes away a second arrow beside «קודי איסוף» in the owner's group buys. It is in groups 1 to 3 and not on
staging, so until the patch is in, two arrows show there.
