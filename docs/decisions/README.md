# Architecture Decision Records (ADRs)

Permanent architectural decisions recorded once, never re-litigated.

> Why: Claude Code re-proposes alternatives every session unless told a
> decision is locked. Each ADR below is a "decision is locked, here's
> why" record so future sessions don't waste tokens re-debating it.

## How to use
- **Reading:** scan the index below before proposing alternatives that
  touch auth, email, DB schema, or skills tooling.
- **Adding:** copy `_TEMPLATE.md` → `ADR-NNN-kebab-title.md`, fill in,
  link from this index. Use the next free NNN.
- **Superseding:** never edit an Accepted ADR. Write a new one with
  `Status: Supersedes ADR-NNN`, then change the old one's status to
  `Superseded by ADR-MMM` (one-line edit only).
- **Format:** Status / Date / Deciders / Source / Context / Decision /
  Consequences / Alternatives. ≤30 lines.

## When a decision changes

A new decision that changes what Mehamakor is, promises or charges, how the work
is done or how the site looks is done only when every place says it. In this order:

1. **Decision.** Write the ADR; mark the old one `Superseded by`.
2. **Old wording.** Add each replaced sentence to
   [`scripts/checks/retired-wording.tsv`](../../scripts/checks/retired-wording.tsv)
   and run `bash scripts/checks/retired-wording-guard.sh`: its red list is the
   to-do list. A paraphrase is not caught, so also search for the subject by its
   names in Hebrew and in English, by its number or old value, and by the names
   of the files and labels in it, read what comes up, and give the PR's cold read
   the question «does any sentence contradict this decision?».
   A second copy of a rule becomes a link to its one home; it is not updated.
   The PR body says `Replaces: <row id>`, or `Replaces: nothing — <why>`
   (`retired-wording-guard.sh`). An edited text of the site is looked up without
   a row: `scripts/checks/replaced_wording.py` lists who still says its old words. A new name
   for a thing, or a fact that changed (a price, a number of days): change its row in
   `scripts/checks/concepts.tsv` first, and the same script lists every text that says it in any of its names.
   Tried on 30/12/2026 on 35 known contradictions, not worth another try as is:
   nearest paragraph by words found 3 of 35 from the new rule and 39% from the
   old one; a small model that read everything found none; the shared-paragraph
   check gave 65 pairs, most of them pointers.
3. **Code first, then text.** A number lives in a constant; the sentence follows
   (`frontend/__tests__/TextFactsMatchCode.test.js`).
4. **Outside the repo.** Walk [MAP.md §2](../MAP.md) from top to bottom, and write
   the month in «Last checked» for the outside places.
5. **Drive and project memory.** Search both for the old wording and the old value.
   In a document or a note still in use, the fact becomes a link to its home in
   the repo, not a corrected copy (ADR-035). An old document's title starts with
   «ישן, לא לשימוש ·». The PR body says `Outside: <what was searched and changed>`
   next to a `Replaces:` line that names a row (`retired-wording-guard.sh`).
6. **Pasted copies.** The project settings hold a pasted copy of
   [PROJECT_INSTRUCTIONS.md](../PROJECT_INSTRUCTIONS.md): when that file changed,
   ask the project's main chat to update the settings from it.
7. **Promises already made.** A message or terms a business already got under the
   old wording are not changed by an edit: decide if the promise stands or a
   notice goes out.

The weekly repo health scan asks to walk the outside places again on this date:

Re-check: 03/2027

## Index

| # | Title | Status | Date | Source |
|---|---|---|---|---|
| [001](./ADR-001-jwt-httponly-cookie.md) | JWT in HttpOnly cookie, not localStorage | Superseded by ADR-017 | 2026-04-26 | MEH-326 |
| [002](./ADR-002-email-resend-http.md) | Email via Resend HTTP API, not SMTP | Accepted | 2026-04-21 | Railway SMTP block |
| [003](./ADR-003-alembic-migrations-only.md) | DB schema via Alembic only | Accepted | 2026-04-24 | MEH-265 |
| [004](./ADR-004-skills-lockdown-5-layers.md) | Skills supply chain — 5-layer defense | Accepted | 2026-04-30 | MEH-397 |
| [005](./ADR-005-adversarial-review-local-extension.md) | `/adversarial-review` local extension vs plugin | Accepted | 2026-05-01 | MEH-428 |
| [006](./ADR-006-schema-parity-discipline.md) | Schema parity discipline — 5 enforcement rules | Accepted | 2026-05-05 | MEH-433 |
| [007](./ADR-007-expand-contract-schema-changes.md) | Schema changes use Expand-Contract pattern | Accepted | 2026-05-07 | MEH-486 |
| [008](./ADR-008-autodream-defer.md) | Defer AutoDream activation on Claude Code | Accepted | 2026-05-16 | MEH-501 |
| [009](./ADR-009-decision-capture-proactive.md) | Decision capture (proactive instruction) | Accepted | 2026-05-23 | MEH-678 |
| [010](./ADR-010-pricing-model-v2.md) | Pricing model v2.0 — six LOCKs and four hypothesis options | Accepted | 2026-05-23 | MEH-686 |
| [011](./ADR-011-tagline-locked.md) | Tagline locked — 14-word canonical version | Accepted | 2026-05-23 | MEH-686 |
| [012](./ADR-012-logo-watt-4phase.md) | Logo design — Watt 4-phase method | Accepted | 2026-05-23 | MEH-686 |
| [013](./ADR-013-icon-strategy-three-tier.md) | Icon strategy — three-tier (Phosphor exclusive for Tier 1) | Accepted | 2026-05-23 | MEH-686 |
| [014](./ADR-014-voice-rules-hebrew-hybrid.md) | Voice rules — Hebrew Hybrid (UI gerund / brand feminine) | Accepted | 2026-05-23 | MEH-686 |
| [015](./ADR-015-strategic-cancellations-pattern.md) | Strategic-framework cancellation pattern (2026-05-14 cohort) | Accepted | 2026-05-23 | MEH-686 |
| [016](./ADR-016-risk-tier-nomenclature.md) | Risk-tier nomenclature — GREEN/YELLOW/RED (3-tier) | Accepted | 2026-05-23 | MEH-686 |
| [017](./ADR-017-jwt-access-token-localStorage.md) | JWT access token in localStorage (refresh in HttpOnly cookie) | Superseded by ADR-048 | 2026-05-23 | MEH-686 |
| [018](./ADR-018-hero-direction-hierarchy.md) | Hero direction hierarchy — Direction A canonical, Direction B secondary | Accepted | 2026-05-23 | MEH-686 |
| [019](./ADR-019-component-state-tokens.md) | Component state tokens — opacity-on-cream + --fg-muted only | Accepted | 2026-05-23 | MEH-686 |
| [020](./ADR-020-templates-in-repo.md) | Prompt templates promoted to repo (docs/templates/) | Accepted | 2026-05-24 | MEH-689 |
| [021](./ADR-021-personal-prefs-dual-surface.md) | Personal-preferences dual-surface architecture (PK pointer vs Settings full) | Accepted | 2026-06-03 | MEH-691 |
| [022](./ADR-022-two-tier-licensing-model.md) | Two-tier licensing model — מאומת / מוצהר | Accepted | 2026-06-05 | MEH-742 |
| [023](./ADR-023-motion-nav-indicator-spring.md) | Motion — restrained spring for bottom-nav indicator | Accepted | 2026-06-16 | MEH-789 |
| [024](./ADR-024-voice-surface-function.md) | Voice — surface-function taxonomy + owner-noun gender (refines ADR-014) | Accepted · §1 partly superseded by 037 | 2026-06-25 | MEH-944 |
| [025](./ADR-025-loop-tiers.md) | Loop-primitive authority by risk tier — /goal, /loop, /schedule (extends ADR-016) | Accepted | 2026-07-09 | MEH-1052 |
| [026](./ADR-026-error-color-token.md) | Error color token — AA-passing cream + on-dark pair (narrows ADR-019) | Accepted | 2026-07-09 | MEH-1073 |
| [027](./ADR-027-revenue-model.md) | Revenue model — base free forever, no transaction fees, trigger-gated premium | Accepted | 2026-07-12 | MEH-1147 |
| [028](./ADR-028-qa-gates-per-tier.md) | QA gates per-tier — CI replaces manual mobile QA for GREEN/YELLOW (amends ADR-016 DoD) | Accepted | 2026-07-13 | MEH-1185 |
| [029](./ADR-029-demo-data-staging-only.md) | Demo data lives on staging only; production holds real, approved businesses | Accepted | 2026-07-13 | MEH-1199 |
| [031](./ADR-031-outbound-contact-unobservable.md) | Outbound contact is unobservable — copy constraint + CI lexicon gate | Accepted | 2026-07-28 | MEH-1652 |
| [032](./ADR-032-autonomous-remediation-mode.md) | Autonomous remediation mode — CC finds → fixes → proves → merges; Sapir sees exceptions only | Accepted | 2026-07-28 | MEH-1741 |
| [033](./ADR-033-analytics-single-writer.md) | One choke point for every analytics write, enforced by an AST test | Accepted | 2026-08-23 | MEH-2160 |
| [034](./ADR-034-data-gate-in-code.md) | A data gate lives in the code as a render threshold, not in Linear as a waiting card | Accepted | 2026-09-04 | MEH-2250 |
| [035](./ADR-035-one-home-per-fact.md) | One home per fact — every other surface points, none keeps a copy; upkeep rules get a staleness guard | Accepted | 2026-10-26 | MEH-2344 |
| [036](./ADR-036-organizer-kind.md) | An event organizer is a `Producer` row with `kind='organizer'`, hidden from every business surface by one shared predicate | Accepted | 2026-10-28 | MEH-2459 |
| [037](./ADR-037-neutral-reader-address.md) | Reader address is gender-neutral on every surface; feminine only for the founder's own voice and admin (supersedes ADR-024 §1 feminine half) | Accepted | 2026-11-04 | MEH-2661 |
| [038](./ADR-038-status-color-scales.md) | Status colours are tokens — `danger-*` / `warning-*` scales at Tailwind red/amber values (narrows ADR-019, extends ADR-026) | Accepted | 2026-11-06 | MEH-1687 |
| [039](./ADR-039-display-numerals.md) | The event price token is upright bold (Rubik since 15/12, MEH-3080; Cormorant italic retired) (narrows MEH-2488; band fact row rejected 07/11) | Accepted (amended) | 2026-11-07 | MEH-2804 |
| [040](./ADR-040-who-joins-preference-not-gate.md) | Making or growing what you sell is a preference, not an entry gate — three levels, level 3 case by case at manual approval (licensing unchanged, ADR-022) | Accepted | 2026-11-11 | MEH-2953 |
| [041](./ADR-041-home-meta-description-canonical-sentence.md) | The Hebrew meta description carries the canonical sentence, not the tagline (amends ADR-011's surface list) | Accepted | 2026-11-12 | MEH-2968 |
| [043](./ADR-043-site-descriptor.md) | Each brand sentence has one job: the descriptor for search and AI, the brand sentence for shared links, the tagline for businesses (amends ADR-011 and ADR-041 surface lists) | Accepted | 2026-11-18 | MEH-3424 |
| [042](./ADR-042-revenue-model-v3.md) | Revenue model v3 — base page free, prices published from day one, billing per business after a results threshold, booking commissions allowed; money never buys ranking (amended 23/12/2026 in ADR-030: no place is sold today) (supersedes parts of ADR-010/027/030) | Accepted | 2026-11-14 | MEH-3163 |
| [044](./ADR-044-catalog-sync-open-api.md) | One catalog ingest pipeline for every source, with an open Catalog API (OpenAPI spec in `docs/api/catalog-v1.openapi.yaml`) as one of its doors; catalog and stock only, never orders | Accepted | 2026-12-08 | MEH-4412 |
| [045](./ADR-045-order-delivery-routes.md) | A new order reaches the business on every route it works with (destinations per business: WhatsApp, email; later push, webhook, SMS), with a fallback ladder; the dashboard stays the one place an order is answered | Proposed | 2026-12-08 | MEH-4424 |
| [046](./ADR-046-home-section-order.md) | The home page section order, one visitor question per section, each place with its reason; `HomeSectionOrderAdr.test.js` holds the code to the table | Accepted | 2026-12-12 | MEH-3080 |
| [047](./ADR-047-site-today-marketplace-goal.md) | Mehamakor is a site for finding local food today; a marketplace is the goal, with a stated condition for using the word | Accepted | 2026-12-22 | MEH-4777 |
| [048](./ADR-048-access-token-bound-to-cookie.md) | The access token stays in localStorage because it is useless without an HttpOnly cookie; the session does not move to a cookie | Accepted | 2026-12-23 | MEH-1641 |
| [049](./ADR-049-owner-gets-a-site.md) | What we build for a business is «חנות אונליין», «החנות שלכם», wherever its owner reads about it; where «עמוד» stays | Accepted | 2026-12-23 | MEH-4407 |
| [050](./ADR-050-lighter-page-background.md) | The page background is a lighter warm cream, `#FBF8F2`, not `#F5F0E8`; the emails and the logo's cream seed do not change | Accepted | 2026-12-28 | MEH-4467 |

## Rulings logs
- [`rulings-2026-11-17.md`](./rulings-2026-11-17.md) — every decision that was waiting on Sapir on 17/11 (reports + 58 Linear cards), ruled by CC on her instruction; execution still goes through the RED / Alembic / `.github` gates.

## Related
- `docs/LOCKED_DECISIONS.md` — older free-form decisions; being migrated
  into ADRs incrementally. Still authoritative until each entry is
  promoted.
- `CLAUDE.md` — one-line pointer back here.
