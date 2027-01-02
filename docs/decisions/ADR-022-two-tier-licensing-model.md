# ADR-022: Two-tier licensing model — מאומת / מוצהר

**Status:** Accepted
**Date:** 2026-06-05
**Deciders:** Smadar Levi
**Source:** MEH-742 / the June 2026 brief (private folder, docs/legal/README.md) + נספח א' (PRs #931, #934) / template-05 research 2026-06-05

## Context
The "Licensed businesses only" DNA LOCK (MEH-528 option B) filtered ~30% of potential
registrants, including legally exempt categories (item 4.6ו plant-based <5t/day, farm
own-produce, soaps under the cosmetics regime, candles) that cannot present a license
that does not exist.

## Decision
Two-tier model replaces the blanket license requirement:
- **Tier 1 "מאומת"** — licensing/exemption document submitted and reviewed; gold badge
  + tooltip stating what was checked and when. Badge is free, forever.
- **Tier 2 "מוצהר"** — binding declaration of lawful operation; no document, no badge.
  Never negatively labeled; badge absence is affirmatively explained in consumer copy
  (what IS checked for everyone: identity/story/conversation; why a badge may be
  absent: exempt category).
- **Outside the model** — food production lacking a legally required license stays
  excluded. Home-cook LOCK unchanged. Manual approval for every business unchanged.
- Consumer-facing tier language is מאומת / מוצהר only; "מורשה/מורשים" is
  legal-internal (terms, declaration text) — consumers don't parse regulatory status.

## Consequences
**Positive:** legally exempt businesses can join; badge value peaks exactly at our
stage — new market, sellers without established reputations (Elfenbein/Fisman/McManus,
NBER w20074). Yelp Verified License precedent: +24% engagement (2019 experiment),
+10% calls/clicks 30d.
**Negative:** relative-perception effect on tier 2 is inherent (Saeedi et al., AEJ
Micro 2023); declaration wording is load-bearing for the good-faith defense.
**Mitigations:** affirmative tier-2 explanation copy (gate 1) · lawyer brief Q1–Q5
pending counsel · נספח א' defines tier-2 eligibility per category · audit columns
declared_at / declaration_version (gate 2).

## Alternatives considered
- Blanket license requirement (option B) — rejected: certification acts as entry
  barrier; unjustly excludes exempt categories.
- Open listing without binding declaration — rejected: no good-faith defense.
- Paid badge (Yelp model) — rejected: "monetizing trust" criticism; conflicts ADR-010.

## Amendment 22/10/2026 — case-by-case approval without a license number (MEH-2299)
Sapir's ruling, 22/10: "every business can enter without a license; it just doesn't
get the badge." Chosen form (over opening the gate for everyone, and over counsel
first): the admin may approve a business in a license-required category that has no
license number, **one business at a time**, via «אשרי בלי רישיון» on
`/admin/producers` (the MEH-971 `allow_without_license` override, logged).
- Such a business shows **no badge and no «מוצהר»** (`verification_tier = None`) —
  the tier-2 explainer says the category is exempt, which is false for it.
- **Unchanged, deliberately:** the registration declaration text, the category-edit
  422, and "Outside the model" above as the *default* — the override is an admin
  decision per business, not a rule change for registration.
- **Open, Sapir's:** the declaration every business signs says required licenses
  exist and are valid. A business approved through the override has signed it while
  lacking one. **Replaced:** declaration v3 (MEH-3026, `2026-11-v3`) and v4 (MEH-3721,
  `2026-11-v4`) no longer state that licences exist; the business takes responsibility for them.


## Amendment 21/11/2026 — a missing license no longer blocks approval (MEH-3026)
Sapir's ruling, 21/11: "I still want to bring businesses on; this must not be a
blocker — at most, no verified badge." The case-by-case form above is replaced by the
form it was chosen over: the approve gate no longer refuses a license-required
business with no license number (`services/producer_approval.py`), and logs it.
- The badge rule is unchanged: such a business gets no «מאומת» (`verified_at` is
  only set by the document check) and no «מוצהר».
- **Still unchanged, and not part of this ruling:** the registration-time and
  category-edit 422s (registration passes through «עדיין אין לי מספר רישיון»), and
  the owner-invite gate (`services/invite_gate.py`).

## Amendment 06/11/2026 — no badge-absence line on the business page (MEH-2710)
Sapir's ruling, 06/11: the «ללא תג מאומת · מה זה אומר?» line on a declared
business's page is removed (PR #4032). A tier-2 business page now says nothing about
the badge, the way directories show a badge only when it exists (Yelp Verified
License, Airbnb, Thumbtack).
- **Gate 1 still holds, on one surface:** "badge absence is affirmatively explained
  in consumer copy" names no surface. The explanation lives on /about/process
  (`process.badge.absence_*`, `process.steps.badge_aside_body`), reached from the
  verified badge's «איך אנחנו מאמתים?» link and the footer. The Mitigations line
  above ("affirmative tier-2 explanation copy (gate 1)") is satisfied by that page.
- **Why this also serves "never negatively labeled":** the removed line labelled a
  business by the badge it lacks.
- **Open (counsel, brief Q2.3):** a preliminary, non-binding analysis is in the
  brief's 06/11 addendum. It flags that /about/process says a badge is absent
  because the category is exempt, which is not true for a business approved through
  the MEH-2299 override.

## Amendment 21/11/2026 — a licence number never blocks a save (MEH-3026)

Sapir, 21/11: businesses join and stay listed without a licence number; the only
consequence is no «מאומת» badge. Following the approve change (same card), the
other writes that still refused a business without a number are opened too:
adding a license-required category (`PUT /producers/me`, admin `PUT
/admin/producers/{id}`), blanking a held number, admin create, and the owner
invite (send and accept, `services/invite_gate.py`). `enforce_license_gate_on_update`
(MEH-999 / MEH-2707) is deleted. Registration keeps its `license_pending`
opt-in and public `POST /producers` keeps its guard; both are self-serve forms
whose wording is handled in the copy PR of the same card.

## Amendment 24/11/2026 — cooking to order without a licence (MEH-3743)

Sapir, 17/11, confirmed 24/11: a business that cooks to order is treated like
any other license-required business. Without a licence it is approved and
listed without the «מאומת» badge. This replaces «Home-cook LOCK unchanged» in
the Decision section; the forbidden marketing phrases (BRAND.md) are
unchanged. Recorded here on 11/12 (MEH-4604); CONTEXT.md and BRAND.md carried
it from 24/11.
