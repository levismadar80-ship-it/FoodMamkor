# ADR-047: Mehamakor is a site for finding local food today, and a marketplace is the goal

**Status:** Accepted (amends the «Magazine, not marketplace» LOCK in CONTEXT.md §2 and BRAND.md §1, and its mention in ADR-042 §7; the rest of ADR-042 and ADR-043 stands)
**Date:** 2026-12-22
**Deciders:** Sapir Levi (asked for a marketplace as the future goal and delegated the wording: «תתייעץ עם פייבל ותכריע»)
**Source:** MEH-4777

## Context
The LOCK said the product is not a marketplace, while ADR-042 allows commissions and the direction chosen on 06/12/2026 is payment on the site through a regulated provider. So the documents described one product and the plan another.

Measured on the live site on 22/12/2026: 34 businesses across the country, 3 of them take orders on the site, no payment on the site.

## Decision
Say what is true today, and name the marketplace as the goal.

| For | Sentence |
|---|---|
| Everyone, in conversation and in documents | «מהמקור הוא אתר שבו מוצאים אוכל מבתי עסק מקומיים, וקונים ישירות מהם.» |
| A partner or an investor, added after it | how many businesses are listed and how many take orders, that payment goes straight to the business, and then: «המטרה היא להפוך למרקטפלייס לאוכל מקומי: למצוא, להזמין ולשלם במקום אחד. את המשלוחים עושים בתי העסק, לא אנחנו.» |

- The word «מרקטפלייס» is used outward only as the goal, never as a description of today, and not in UI copy.
- It becomes the description when both hold: a buyer can pay on the site through the regulated provider, after a lawyer cleared it; and at least half of the listed businesses, and no fewer than 30, take orders on the site. The numbers are a house threshold, not an industry rule. The switch itself needs a new ADR.
- What does not change at any stage: a person approves every business, and money never buys ranking, exposure, a badge or verification (ADR-042 §7).
- «מגזין» stays an internal word.
- The site's own sentences (ADR-043) are not changed here. New copy on the site needs Sapir's word-for-word OK.

## Consequences
**Positive:**
- One answer to «what is this», true for every listed business, and it does not have to be taken back when ordering grows.
- Work on ordering and payment no longer contradicts a LOCK.

**Negative:**
- The spoken sentence and the ADR-043 descriptor differ («קרוב לבית», «במקום אחד») until Sapir decides on the site copy.
- «Buy directly from them» also covers phone and WhatsApp, which are never charged, so growth in finding does not by itself bring income.

**Mitigations:**
- Watch the share of orders made on the site for each business that takes orders there.
- `docs/MAP.md` §2 lists every place that describes the site, so the change can be walked through in one pass.

## Alternatives considered
- Call it a marketplace now. Rejected because a visitor would expect to order and pay everywhere, and 31 of 34 businesses do not take orders on the site.
- Never a marketplace. Rejected because the income in ADR-042 comes from what is booked and ordered with the site's tools, and that is the direction.
- «פלטפורמה לגילוי אוכל מקומי». Rejected because it says little to a person outside the technology world.
- «קרוב לבית» and «פונים אליהם» in the sentence. Left out: 34 businesses across the country are not near most visitors, and in a cold read «פונים» sounded like contacting an office.
