# Product Marketing Context

*Last updated: 2026-12-22 (MEH-4777: licensing, ordering, fees and launch state brought in line with ADR-022, ADR-037, ADR-042 and the live site)*

> Bootstrapped for MEH-1062 (Chunk A). Derived from `docs/BRAND.md`,
> `docs/CONTEXT.md`, `docs/COPY_BANK.md`, `docs/PRICING.md` and the ADRs named below. No metrics, testimonials, or claims are invented: where a fact does
> not yet exist, the field says so. On any conflict, the Truth
> Hierarchy in `docs/CONTEXT.md` §3 wins (ADRs > CONTEXT.md > BRAND.md/DESIGN.md).
> Other marketing skills read this file automatically; run `/product-marketing-context`
> to update it.

## Product Overview
**One-liner:** A Hebrew site (with an English version) where people find food from small local food businesses in Israel.
**Public one-liner (Hebrew, ADR-047, approved 22/12/2026):** «במהמקור מוצאים אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.» Use it where a machine reads (meta description, structured data, llms.txt). For a consumer, the brand sentence «אוכל מבתי עסק מקומיים שבחרנו, קרוב לבית, בלי לחפש שעות.»; for a business, the tagline «מהמקור — הבית הראשון של העסק שלך. המקום שבו הסיפור מתחיל.» (docs/BRAND.md §1b). Do not invent a new one.
**What it does:** Helps readers discover and trust local food businesses near them, and gives each business its own page. Every business is reviewed and approved by a person. Contact is direct — WhatsApp, phone, or Instagram. A business that turns ordering on also takes orders on its page: the buyer has a cart per business, the business confirms the order (some confirm automatically), and payment goes straight to the business. Most businesses do not take orders on the site, so never write that everything can be ordered there.
**Product category:** Local food discovery, positioned against the marketplace category that dominates Israeli food discovery.
**Product type:** A site for finding local food; a marketplace (find, order and pay in one place) is the goal, never the description of today (ADR-047). In conversation: «במהמקור מוצאים אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.» A person decides who appears, and money never buys a place. «מגזין» is internal only.
**Business model:** The base page is free for every business. A price list is published from day one; a business pays only after its paid bookings through the site cross a results threshold, and only on bookings recorded in the site's tools (paid events, workshops, group buys, rescue bags, product orders), as a commission or a tools subscription with a reduced commission. Customer money never passes through Mehamakor. Numbers live only in `docs/PRICING.md`; the model is ADR-042. Never promise "no fees" or "ever". Two-tier licensing: מאומת (license verified — gold badge, free forever) and מוצהר (binding declaration for legally-exempt categories, never labeled negatively).

## Target Audience
Mehamakor is two-sided (B2B2C: businesses pay, buyers use it free; which label to use where: `docs/CONTEXT.md` §1). Two primary audiences:

**Readers (consumers):** Israeli shoppers who want real, local, healthy food close to home and don't know where to find it. Frame the reader as a *reader*, not a wallet.
**Businesses:** Local food businesses. The license decides the מאומת badge, not entry: a business without one is approved by a person and listed without the badge (ADR-022). Making or growing what you sell is a preference, not a condition (ADR-040). The business is the *subject of editorial*, not "supply."

**Primary use case (reader):** Find and contact a trustworthy local food business nearby without searching for hours.
**Primary use case (business):** Get a curated editorial page and a direct line to local customers, at no cost.

**Jobs to be done:**
- (Reader) "Find real, local food near me without spending hours hunting across WhatsApp groups, Google, and Instagram."
- (Business) "Give my business a real home and a direct line to customers — not another channel that treats me as supply."
- (Business) "Be found by local customers who are looking for exactly the kind of food I make."

## Personas
| Persona | Cares about | Challenge | Value we promise |
|---------|-------------|-----------|------------------|
| Reader / local shopper | Real, local, healthy food close to home; knowing where it comes from | Quality local food isn't discoverable — it's scattered across groups, Google, Instagram | «אוכל מבתי עסק מקומיים שבחרנו, קרוב לבית, בלי לחפש שעות.» |
| Business owner | An editorial home, direct customer contact, keeping the customer relationship | Buried on marketplaces that take a cut and flatten their story | Own page with photos + story, direct WhatsApp line, a free base page — every business chosen by hand |

## Problems & Pain Points
**Core problem (reader):** "הבעיה היא לא שאין אוכל טוב. הבעיה שלא יודעים איפה למצוא אותו." Good local food exists but is hard to discover; finding it means searching for hours across WhatsApp groups, Google, and Instagram.
**Core problem (business):** No editorial home. On marketplaces the business is treated as supply, pays a take rate, and loses its story and its direct customer relationship.
**Why alternatives fall short:**
- Marketplaces optimize for the transaction (take rate / GMV / conversion), not discovery or trust.
- Fragmented discovery (WhatsApp groups, Instagram, Google) is high-effort and unreliable.
**What it costs them:** Reader — hours of searching, settling for the supermarket "not because it's best, but because it's convenient." Business — commissions, lost story, no ownership of the customer relationship.
**Emotional tension:** Reader wants to know where food comes from and buy better, but the effort is discouraging. Business wants to be seen and trusted without being commoditized.

## Competitive Landscape
**Direct / secondary:** Marketplace food discovery (Wolt, 10bis, Cherry, Yad2 food) — same discovery need, opposite model: optimize for transaction, treat the producer as supply and the consumer as a wallet, auto-onboard for scale.
**Indirect:** Fragmented self-serve discovery — WhatsApp groups, Instagram, Google searching — solves the same problem with high effort and no curation or trust layer.
**How each falls short:** None offers curation-plus-trust with a story-led editorial page, manual approval of every business, and a free base page. A marketplace that ranks by money or sales volume is opposed to Mehamakor's DNA; ordering and payment on the site are not (ADR-047).

## Differentiation
**Key differentiators:**
- Editorial choice, never bought. Discovery and trust first; ordering on the site is the direction (ADR-047).
- Manual approval for every business, at any scale — no auto-approve.
- The base page is free; a business pays only on results it can see (ADR-042), and no place or exposure is sold today (ADR-030 Amendment, 23/12/2026).
- Two-tier licensing transparency (מאומת / מוצהר) with honest, non-negative framing of both tiers.
- Story-led editorial business pages — the business is the subject, not a listing.
**How we do it differently:** Each business gets an editorial page (photos, story, direct contact) after a personal introduction — identity, story, and a conversation.
**Why that's better:** Readers get curated discovery and trust; businesses get a real home and keep the customer relationship.
**Why customers choose us:** "אוכל אמיתי, מאנשים אמיתיים, ממש ליד הבית." — curated, local, and free of the marketplace's incentives.

## Objections
| Objection | Response |
|-----------|----------|
| (Business) "What if you shut down — who owns my customers?" | The customer relationship is yours: contact is direct (WhatsApp/phone/Instagram), Mehamakor does not sit between the business and its customers. |
| (Business) "How much does it cost?" | The page is free. Paid bookings through the site carry a small commission, or a subscription with a reduced one, and only after a results threshold. Quote the numbers from `docs/PRICING.md`, never from memory. |
| (Reader / business) "Does every business have a license?" | Not necessarily. A person approves every business before it goes up. A business whose license or official exemption was checked carries the מאומת badge; without it, the badge is not shown (ADR-022). Never say that all businesses are licensed or verified. |

**Anti-persona:** Industrial brands, and sellers who present others' products as their own (ADR-040). A business that wants to buy a higher place in the results is also not a fit: no place is sold today, and a paid one, if it ever comes, is marked «ממומן» (ADR-030 Amendment).

## Switching Dynamics
**Push:** Buried on marketplaces; paying high marketplace commissions; story flattened into a listing; discovery scattered across groups and search.
**Pull:** Own editorial page with photos and story; a direct line to local customers; a free base page; every business approved by a person.
**Habit:** Continuing to rely on Instagram, WhatsApp groups, and the supermarket out of convenience.
**Anxiety:** "Will the customers who arrive through this be mine?" — answered directly: yes, the relationship is yours.

## Customer Language
**How they describe the problem:**
- "לא ידעת איפה" (you just didn't know where)
- "בלי לחפש שעות" (without searching for hours)
**How they describe us:**
- "אוכל אמיתי, מאנשים אמיתיים, ממש ליד הבית."
- "אוכל טוב לא שומרים לעצמנו."
**Words to use:** בית עסק · בעלי עסקים · בעלת/בעל עסק · מאומת · מוצהר · אוכל אמיתי · מקומי · קרוב לבית (only in the brand sentence).
**Words to avoid:** the producer-noun forms and the unlicensed / home-production framings that `BRAND.md` §7 and the `COPY_BANK.md` anti-patterns forbid (use "בית עסק" / "בעלי עסקים" / "בעלת/בעל עסק" instead) · "marketplace" / "פלטפורמת מסחר" · "מגזין" in UI (internal thesis only) · "מורשה" / "מורשים" in consumer copy (tier language is מאומת / מוצהר only; legal surfaces excepted) · time-stamped editorial framing ("ISSUE 01", "SPRING 2026"). See `BRAND.md` §7 and `COPY_BANK.md` for the exact banned strings — kept in one place there to avoid drift.
**Glossary:**
| Term | Meaning |
|------|---------|
| מאומת | License or official exemption document submitted and reviewed — gold badge, free forever. |
| מוצהר | Business in a legally-exempt category that signed a binding declaration it operates lawfully; no document to show because none is required — never labeled as "less". |

## Brand Voice
**Tone:** Editorial premium — Kinfolk lineage, not marketplace lineage. Warm, restrained, curated. No hype, no over-claim.
**Style:** Hebrew RTL, hybrid grammar per surface (ADR-014/ADR-024): functional UI uses gerund/plural ("גלו", "הוסיפו"). The reader is addressed gender-neutrally on every surface; feminine stays only in the founders' own voice and on admin screens (ADR-037). Customer-subject on narrative surfaces (say what the reader gets, not what we do). No slash forms, no masculine address to the reader.
**Personality:** Trustworthy · curated · warm · local · honest.

## Proof Points
**Metrics:** Read the number of live businesses from `/api/stats` (`producers_count`) on the day it is quoted; do not copy a number from this file. Do not invent numbers or trust claims (over-claim guard, COPY_BANK / MEH-579).
**Customers:** Local food businesses are live on the site. Name one only with its consent.
**Testimonials:** None locked yet. Real testimonials arrive verbatim, with speaker approval, via the testimonial intake guardrail (COPY_BANK §8); never invented.
**Value themes:**
| Theme | Proof |
|-------|-------|
| Discovery without effort | One place; "בלי לחפש שעות" |
| Trust through curation | Personal introduction + manual approval of every business |
| Free base page | Free to join and appear; pay only on paid bookings made through the site, after a threshold (`docs/PRICING.md`) |
| Story-led | Each business gets an editorial page — photos, story, direct contact |

## Goals
**Business goal:** A marketplace for local food (ADR-047). Until then: more businesses on the site, and more of them taking orders on it.
**Conversion action (reader):** Find a business and contact it directly (WhatsApp / phone / Instagram), or order on its page where the business takes orders.
**Conversion action (business):** Register a business at `/register/producer`.
**Current metrics:** `/api/stats`, PostHog (events: `docs/analytics-events.tsv`).

## Tagline (locked — ADR-011)
> מהמקור — הבית הראשון של העסק שלך. המקום שבו הסיפור מתחיל.

Clause 1 (`מהמקור — הבית הראשון של העסק שלך`) — promise to businesses: this is your home, not your channel. Clause 2 (`המקום שבו הסיפור מתחיל`) — promise to readers: curated origin, not an aggregator. Clause 1 may stand alone where space forbids the full line; clause 2 must never appear alone.

---

**Sources:** `docs/BRAND.md`, `docs/CONTEXT.md`, `docs/COPY_BANK.md`, `docs/PRICING.md`, `docs/decisions/`. Any change to positioning must trace back to those sources (a brand decision lands as an ADR first, then BRAND.md, per BRAND.md §8).
