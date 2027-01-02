---
paths:
  - "backend/app/**"
  - "frontend/app/**"
  - "frontend/components/**"
  - "frontend/lib/**"
  - "frontend/hooks/**"
  - "frontend/messages/**"
  - "scripts/**"
  - "tests/**"
  - "frontend/e2e/**"
  - "frontend/__tests__/**"
---

# Changing product code: the full text

The full text of rules `workflow.md` only names. **Read it before the first edit
to product code if it has not loaded.** Stories and precedents:
[history](../../docs/rules-history/2026-12-24/code-change.md).

---

## Architectural smell detection (MEH-271)

### Smell #1 — Two parallel mechanisms for one job

Two paths owning the same state (schema, config, auth, cache, a doc fact) →
one authority; the other is deleted, not disabled. Grep for a second owner
before touching `models/`, `schemas/` or shared state
(`grep -r "create_all\|metadata.create\|_migrate" backend/`).

**A rule computed in both the browser and the server gets one case file**
(25/12/2026): inputs and expected results in `tests/fixtures/<rule>_cases.json`,
read by a pytest and by a vitest, so a change on one side fails on the other
(`next_handover_cases`). **A business's price, hours, vacation, stock, delivery
or kashrut is never worked out from the raw field:** the owner of each is in
`scripts/checks/business-facts.json`. A new rule on one (a sale, a closed date)
gets a row in `business_now_cases` or `product_compare_price_cases`.
First ask if one side can stop computing it and read the other's answer.

### Smell #2 — "Remember to update X when you change Y" in docs

Such a sentence is a docs patch over missing enforcement. Don't fix it inline:
open a Linear ticket naming both surfaces and the intended SoT, and leave the
note until it ships.

### When to run this check

Before any PR touching `backend/app/models/`, `backend/app/routers/`,
`backend/app/auth.py` or `lib/schemas.js`: scan CLAUDE.md + `.claude/rules/`
for "remember to update" / "keep.*in sync" / "also update"; report in the PR.

---

## Vibe Coding Guardrails (MEH-128)

`.claude/pre-edit-guard.js` warns on central-component edits. Follow
[docs/CENTRAL_COMPONENTS.md](../../docs/CENTRAL_COMPONENTS.md); log emergency
skips per [docs/EMERGENCY_OVERRIDE.md](../../docs/EMERGENCY_OVERRIDE.md).

---

42. **A probe or scratch test is never written inside a test glob (Sapir
    12/11).** Not `frontend/__tests__/**`, not `frontend/e2e/**`, not
    `tests/**`. One-off probes, DOM dumps and throwaway harnesses go in a
    scratch directory outside every glob the runners scan; if one must run
    under vitest, invoke it by explicit path from there and do not save it in
    the tree.
    A probe under a glob that can't be deleted (rule 32b) blocks the Stop hook.

---

45. **Look for an existing solution before writing code, in a fix as much
    as in a feature (Sapir 30/11, MEH-4064).** Before code that works around
    a library, re-implements something a library could do, or adds a
    mechanism of its own: (1) read the docs, the source and the changelog of
    the library involved, at the installed version and at the newest one;
    (2) web-search the behaviour or the need; (3) prefer, in this order, a
    documented API of something already installed, a maintained free
    package (license, size and RTL support named, rule 43), own code. An
    undocumented API is named and declined unless nothing else fits.
    **The first places to look (Sapir 15/12):** for a new accessible
    primitive (menu, combobox, dialog, date picker, listbox), React Aria
    (Adobe, Apache-2.0, RTL-aware behaviour and he-IL strings; no styling, so the RTL look is ours) before any other library
    or own code; for how a local-food discovery screen should work (a
    producer list, a shop page, order cycles, pickup), the open-source Open
    Food Network (github.com/openfoodfoundation/openfoodnetwork) — ideas
    only, it is AGPL-3.0, so no code is copied. The PR
    body carries `Existing solution: <what was checked, what was used or
    declined and why>` or `Existing solution: n/a — <reason>`
    (`scripts/checks/existing-solution-guard.sh`, blocking); the rule-5a reviewer
    reads the line against the diff. The reply to Sapir says in one line what was
    checked.
    **The same holds for a check, a checklist, a review or a process (Sapir
    15/12/2026).** Before building one, look for a ready-made skill:
    github.com/vercel-labs/agent-skills, github.com/anthropics/skills,
    skills.sh, claude-plugins.dev. A fitting one is vetted under
    [skills.md](./skills.md) and used or proposed to Sapir, unasked; the PR's
    `Existing solution:` line names what was searched.

---

47. **A feature is tried on real data before it is called done (Sapir 10/12,
    MEH-4124 follow-up).** A PR that changes what a user gets (frontend
    `app`/`components`/`lib`, backend `services`/`routers`) carries a
    `## Real data` section. It needs at least 3 real businesses or real texts
    from the live site, what the feature produced for each, and what
    reality is (the price they charge, what their page says, what an owner
    actually wrote). The other option is `Real data: n/a — <reason>` (copy
    only, internal). Test inputs the author wrote are not real data.
    `scripts/checks/real-data-guard.sh` (blocking) checks that the section is
    there; the rule-5a reviewer reads whether the cases are real and the
    comparison honest.

---

48. **A PR that adds something a user can meet says where users hear about
    it (Sapir 09/12, MEH-4506).** A new page, component or API router, or a
    change to `frontend/lib/business-features.js`, carries `Announced:
    <where>` in the PR body: the /join tool list (owners), a
    `docs/release/whats-new-pending.md` line ("מה חדש"), the FAQ, the /about
    block "מה אפשר לעשות כאן" (customers, `components/about/WhatYouCanDo.jsx`),
    the footer or an email; or `Announced: n/a — <reason>`.
    `scripts/checks/announced-guard.sh` (blocking) fails without it; whether the
    place is right, the rule-5a reviewer reads. A monthly features-vs-copy check
    (`docs/audits/announce-check.md`) catches a tool whose line said "later".

---

50. **A bug fix is proven, and says what prevents the next one (Sapir
    23/12/2026).** A PR whose title starts with `fix` or `hotfix`
    and changes product code carries four lines:
    - `Fix proof:` what `python scripts/pr/fix-proof.py` prints. It runs the
      PR's own tests with the fix taken out; a test that stays green does not
      hold the fix, so write one that goes red. A text-only fix says `n/a, <why>`. Where only an e2e spec can show
      it, revert the fix by hand, run the spec, and write `by hand: <what went red>`.
    - `Prevents:` the test, guard or default that stops this **kind** of bug,
      not only this case. In 3+ places: a shared part or site-wide check. Only damage limited: `mitigation only, <MEH-N or PR>`.
    - `Siblings:` what `python scripts/pr/variant-hunt.py '<regex>'` prints:
      every other place with the same wrong shape. The regex describes the
      wrong code, not the file you happened to be in, and the script first
      checks that it hits the bug you fixed. A bug that is something missing
      takes `--without '<regex>'`. Places in the same class are fixed in the
      same PR; one left says why, or names its card or PR. **A design or
      wording fault gets the same search, unasked (Sapir's card, 24/12):**
      where no regex finds it, look at every screen, or every string in
      `messages/*.json`, and write `looked at N of M screens (states after an
      action included), found X, fixed Y, left Z: <why or #PR>, not seen:
      <which, or none>`. A case that cannot repeat says `one of a kind, <why>`.
    - `Pattern:` the type of bug: a key from the third column of
      `docs/bug-history.tsv`, or `new, <a few words>` (blocking).

    **The order for a fix (Sapir 24/12/2026):** a test that fails, the cause, the fix, the search for
    the same shape everywhere, then a guard so it cannot be written again.
    Prefer a lint rule or a type over a sentence in a rule file. The PR reports
    found, fixed and left, and what the guard cannot see, never "there are no
    more". [Sources](../../docs/rules-notes/code-change.md).

    **The same failure a second time means the first fix was a plaster:** the
    second PR changes what allowed it (a default, a type, a generated file)
    and says so.

    **A post-mortem** ([docs/INCIDENTS/TEMPLATE.md](../../docs/INCIDENTS/TEMPLATE.md))
    is written the same day when users saw it on production: the site or
    sign-in down, data lost or shown to the wrong person, an order, a
    message or money lost, or a release rolled back or hotfixed; also when it was
    stopped just before it reached anyone. How to get in, or whose data it was,
    goes only in Sapir's private Drive folder. Its actions are sorted
    into Mitigate, Repair, Prevent and Detect, each with an owner and a card or PR.
    `scripts/checks/fix-proof-guard.sh` (Repo guards) reads the lines; the rule-5a reviewer judges the
    cause and the search.

---

51. **Changed code is simplified before each commit (Sapir 26/12/2026).** Run the
    `simplify` skill on the changed files, except in a commit of docs or tests
    only. It changes no behaviour. Claude Code asks for it by itself because the
    skill sits in the repo (code.claude.com/docs/en/skills, "Run your checks
    before each commit"); no check here proves that it ran.

52. **A change to orders, prices or stock is tested with what it touches,
    and every review finding ends in a fix, a card or a reason.**
    - Such a diff gets a test that runs it with each place that reads the same
      value (cart, order sheet, dashboard, emails, MCP quote, repeat orders,
      rescue bags, group buys); the rule-5a reviewer names it.
    - A review or audit finding is fixed in the PR, gets a Linear card (full:
      a GitHub issue labelled `needs-card`), a row in `docs/TECH_DEBT.md`, or
      its reason in the PR body.
