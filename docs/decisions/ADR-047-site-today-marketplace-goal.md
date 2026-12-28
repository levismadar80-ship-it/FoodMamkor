# ADR-047: Mehamakor is a site for finding local food today, and a marketplace is the goal

**Status:** Accepted (amends the «Magazine, not marketplace» LOCK in CONTEXT.md §2 and BRAND.md §1, its mention in ADR-042 §7, and the sentences of ADR-043; the roles of ADR-043 stand)
**Date:** 2026-12-22
**Deciders:** Sapir Schnapp (asked for a marketplace as the future goal and delegated the wording: «תתייעץ עם פייבל ותכריע»)
**Source:** MEH-4777

## Context
The LOCK said the product is not a marketplace, while ADR-042 allows commissions and the direction chosen on 06/12/2026 is payment on the site through a regulated provider. So the documents described one product and the plan another.

Measured on the live site on 22/12/2026: 34 businesses across the country, 3 of them take orders on the site, no payment on the site.

## Decision
Say what is true today, and name the marketplace as the goal.

| For | Sentence |
|---|---|
| Everyone: the site, Google and AI tools, conversation, documents | «במהמקור מוצאים אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.» |
| A partner or an investor, added after it | how many businesses are listed and how many take orders, that payment goes straight to the business, and then: «המטרה היא להפוך למרקטפלייס לאוכל מקומי: למצוא, להזמין ולשלם במקום אחד. את המשלוחים עושים בתי העסק, לא אנחנו.» |

- The word «מרקטפלייס» is used outward only as the goal, never as a description of today, and not in UI copy.
- It becomes the description when both hold: a buyer can pay on the site through the regulated provider, once the conditions of stage ג׳ in [PRICING.md](../PRICING.md) are met (amended 24/12/2026, MEH-4467; was: after a lawyer cleared it); and at least half of the listed businesses, and no fewer than 30, take orders on the site. The numbers are a house threshold, not an industry rule. The switch itself needs a new ADR.
- What does not change at any stage: a person approves every business, and money never buys ranking, exposure, a badge or verification (ADR-042 §7). **(Amended 23/12/2026, [ADR-030](./ADR-030-premium-tools-not-ranking.md) «Amendment»: a paid place is not sold today and may come later, marked «ממומן», after a new decision; badges, verification, approval and editorial choice stay never for money.)**
- «מגזין» stays an internal word.
- The sentence above is also the site's descriptor (`SITE_DESCRIPTION`), and the brand sentence drops «אישית»: «אוכל מבתי עסק מקומיים שבחרנו, קרוב לבית, בלי לחפש שעות.» Sapir approved both word for word on 22/12/2026 (MEH-4779); the comma after «שבחרנו», in place of a long dash, the same evening (MEH-3652).
- Sapir is the only founder (22/12/2026); «שתי המייסדות» (MEH-3323) is retired. The operator named in the terms and the privacy policy is a separate, legal question and is not changed here.

## Consequences
**Positive:**
- One answer to «what is this», true for every listed business, and it does not have to be taken back when ordering grows.
- Work on ordering and payment no longer contradicts a LOCK.

**Negative:**
- «ההזמנה והתשלום ישירות מול בית העסק» also covers phone and WhatsApp, which are never charged, so growth in finding does not by itself bring income.

**Mitigations:**
- Watch the share of orders made on the site for each business that takes orders there.
- `docs/MAP.md` §2 lists every place that describes the site, so the change can be walked through in one pass.

## Alternatives considered
- «…, וקונים ישירות מהם» (the first wording, 22/12). In a cold read by simulated readers it left open whom you pay; «משלמים לו ישירות» was clear, and Sapir did not like how it sounded.
- Call it a marketplace now. Rejected because a visitor would expect to order and pay everywhere, and 31 of 34 businesses do not take orders on the site.
- Never a marketplace. Rejected because the income in ADR-042 comes from what is booked and ordered with the site's tools, and that is the direction.
- «פלטפורמה לגילוי אוכל מקומי». Rejected because it says little to a person outside the technology world.
- «קרוב לבית» and «פונים אליהם» in the sentence. Left out: 34 businesses across the country are not near most visitors, and in a cold read «פונים» sounded like contacting an office.
