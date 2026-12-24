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

Moved verbatim from `workflow.md` on 20/12/2026 (same reason as
[ci-and-merge.md](./ci-and-merge.md)). Loads when product code is read.
**Read it before the first edit to product code if it has not loaded.**

---

## Architectural smell detection (MEH-271)

### Smell #1 — Two parallel mechanisms for one job

Two paths owning the same state (schema, config, auth, cache, a doc fact) →
one authority; the other is deleted, not disabled. Grep for a second owner
before touching `models/`, `schemas/` or shared state
(`grep -r "create_all\|metadata.create\|_migrate" backend/`).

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
    Reason: a probe under a glob that can't be deleted (rule 32b) leaves a
    permanent local `1 failed` and a blocking Stop hook (12/11).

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
    declined and why>` or `Existing solution: n/a — <reason>`;
    `scripts/checks/existing-solution-guard.sh` (Repo guards, blocking for
    PR #5577 and later, a warning before) fails a PR that changes product
    code without it. Whether the search was good no machine can tell, so
    the rule-5a reviewer reads the line against the diff. The reply to
    Sapir says in one line what was checked. Precedent, 30/11: a private
    in-view hook was half written for MEH-3987 before the search showed the
    installed framer-motion has a documented `useInView`, and that motion
    14.9 has an undocumented switch for the same case.
    **The same holds for a check, a checklist, a review or a process (Sapir
    15/12/2026).** Before building one, look for a ready-made skill first:
    github.com/vercel-labs/agent-skills, github.com/anthropics/skills,
    skills.sh, claude-plugins.dev. A fitting one is read and vetted under
    [skills.md](./skills.md) and used or proposed to Sapir; the PR's
    `Existing solution:` line names what was searched. Precedent: Vercel's
    web-design-guidelines and react-best-practices skills were public
    while the repo grew its own page checks, and nobody recommended them
    (PR #6646). A monthly scan for new skills is in
    `docs/ops/recurring-checks.md`.

---

47. **A feature is tried on real data before it is called done (Sapir 10/12,
    MEH-4124 follow-up).** A PR that changes what a user gets (frontend
    `app`/`components`/`lib`, backend `services`/`routers`) carries a
    `## Real data` section. It needs at least 3 real businesses or real texts
    from the live site, what the feature produced for each, and what
    reality is (the price they charge, what their page says, what an owner
    actually wrote). The other option is `Real data: n/a — <reason>` (copy
    only, internal). Test inputs the author wrote are not real data. Precedent,
    10/12: the pricing calculator's text fill passed every test, and dropped
    «שעה וחצי» on the first real owner text, because the test text had been
    given «שעה 2.5» to pass. `scripts/checks/real-data-guard.sh` (Repo
    guards; warns until 17/12, blocks from then) checks that the section is
    there. Whether the cases are real and the comparison honest, the rule-5a
    reviewer reads.

---

48. **A PR that adds something a user can meet says where users hear about
    it (Sapir 09/12, MEH-4506).** A new page, component or API router, or a
    change to `frontend/lib/business-features.js`, carries `Announced:
    <where>` in the PR body: the /join tool list (owners), a
    `docs/release/whats-new-pending.md` line («מה חדש»), the FAQ, the /about
    block «מה אפשר לעשות כאן» (customers, `components/about/WhatYouCanDo.jsx`),
    the footer or an email; or `Announced: n/a — <reason>`.
    `scripts/checks/announced-guard.sh` (Repo guards, blocking from PR #6557)
    fails without it; whether the place is right, the rule-5a reviewer reads.
    Precedent: standing orders, deposits, staff accounts, restock alerts and
    the weekly summary shipped, every PR declared «Whats-new: none» or tier
    ג׳, and no page said they exist until the 09/12 audit. A monthly
    features-vs-copy check (`docs/audits/announce-check.md`) catches what a
    PR line cannot: a tool whose line said «later».

---

50. **A bug fix is proven, and says what prevents the next one (Sapir
    23/12/2026: «איך אני יודעת אם באמת תיקנת מהשורש או שמת פלסטר», then «כן
    ותאמץ את מה שגוגל עושה»).** A PR whose title starts with `fix` or `hotfix`
    and changes product code carries three lines:
    - `Fix proof:` what `python scripts/pr/fix-proof.py` prints. It runs the
      PR's own tests with the fix taken out; a test that stays green does not
      hold the fix, so write one that goes red. A text-only fix says `n/a, <why>`. Where only an e2e spec can show
      it, revert the fix by hand, run the spec, and write `by hand: <what went red>`.
    - `Prevents:` the test, guard or default that stops this **kind** of bug,
      not only this case. A fix that only limits the damage says `mitigation
      only, <MEH-N or PR>` and links the real fix.
    - `Siblings:` what `python scripts/pr/variant-hunt.py '<regex>'` prints:
      every other place with the same wrong shape. The regex describes the
      wrong code, not the file you happened to be in, and the script first
      checks that it hits the bug you fixed. A bug that is something missing
      takes `--without '<regex>'`. Places in the same class are fixed in the
      same PR; one left says why, or names its card or PR. A case that cannot
      repeat says `one of a kind, <why>`.

    **The order for a fix (Sapir 24/12/2026: «לאמץ את השילוב של מיקרוסופט
    וגיטהאב ואת גוגל»):** a test that fails, the cause, the fix, the search for
    the same shape everywhere, then a guard so it cannot be written again.
    Prefer a lint rule or a type over a sentence in a rule file. The PR reports
    found, fixed and left, and what the guard cannot see; it never says «there
    are no more». Sources, read through search excerpts on 24/12: Microsoft
    («root cause, then find and patch all variants together»,
    msrc.microsoft.com/blog/2018/08/vulnerability-hunting-with-semmle-ql-part-1;
    in the product and then across products,
    azure.microsoft.com/blog/microsoft-azure-security-expands-variant-hunting-capacity-at-a-cloud-tempo)
    and GitHub (a known bug as the seed of a search, then a standing query for
    it, github.blog/engineering/how-github-uses-codeql-to-secure-github).
    Precedent: smooth scrolling that ignored the reduced-motion setting was
    fixed in single files; one search on 24/12 found it in 22 more places.

    **The same failure a second time means the first fix was a plaster:** the
    second PR changes what allowed it (a default, a type, a generated file)
    and says so. Precedent: a new environment variable missing from
    `docs/env-registry.toml` threw PRs out of the merge queue on 21/12 (#7094)
    and again on 22/12 (#7142).

    **A post-mortem** ([docs/INCIDENTS/TEMPLATE.md](../../docs/INCIDENTS/TEMPLATE.md))
    is written the same day when users saw it on production: the site or
    sign-in down, data lost or shown to the wrong person, an order or a
    message lost, or a release rolled back or hotfixed. Its actions are sorted
    into Mitigate, Repair, Prevent and Detect, each with an owner and a card or PR.
    Source: Google SRE, sre.google/workbook/postmortem-culture («mostly
    mitigative» actions are named there as the flaw to fix) and «Postmortem
    Action Items», research.google/pubs/pub45906; read through search excerpts
    on 23/12, not in full. The list of triggers above is ours.
    `scripts/checks/fix-proof-guard.sh` (Repo guards) warns until 29/12/2026
    and blocks from 30/12 (`Siblings:` from 06/01/2027). It reads the lines;
    whether the cause is the real one and the search wide enough, the rule-5a
    reviewer reads.
