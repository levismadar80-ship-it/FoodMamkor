# ADR-049: What we build for a business is «חנות אונליין», wherever its owner reads about it

**Status:** Accepted
**Date:** 2026-12-23
**Deciders:** Sapir Schnapp («מאשרת סופית תשנה בכל המקומות שצריך», 23/12/2026 21:12 UTC, after her partner's comment and a check of other platforms)
**Source:** MEH-4407

## Context
The offer to a business owner used three words for one thing: «עמוד» on the site, «טיוטה» for a page we prepared, and «דף» in some outreach messages. An owner who hears «נכין לכם עמוד» does not learn what she gets (Sapir: «מה זה עמוד זה לא אומר כלום»), and «טיוטה» sounds unfinished.

For a few hours the word was «אתר». Sapir's partner objected: a place inside Mehamakor is not a site of its own, and an owner would expect her own domain. She asked for one more check before deciding:
- 18 platforms, by search summaries, not all pages read in full: 9 call the seller's place a shop or store, 8 a page, profile or listing, 2 of the 18 also say «mini site», and none plainly «website».
- Google Trends, Israel, last 12 months (average interest): חנות אונליין 60, חנות אינטרנטית 5, חנות וירטואלית 2, חנות דיגיטלית 0, חנות מקוונת 0.

## Decision
| Where | Word |
|---|---|
| The first offer, a headline that offers it, the first message to a business | «חנות אונליין במהמקור» («נפתח לכם חנות אונליין במהמקור») |
| Everywhere else an owner reads about hers: the dashboard, signup, guides, emails, price list, FAQs, claim and preview pages, outreach messages after the offer, the calls app | «החנות שלכם», feminine («החנות שלכם מוכנה») |
| A text only a workshop host or a market or event organizer reads | «העמוד שלכם»: they have no shop. A text shared by every kind of business says «החנות שלכם» |
| Mehamakor itself, in any text an owner reads | «מהמקור», or «האתר» where it can only mean Mehamakor («הזמנות מהאתר») |
| A site or shop she has elsewhere | «אתר אחר שיש לכם», «חנות באתר אחר» |
| Her physical shop | «החנות הפיזית», where the sentence could be read both ways |
| Terms and privacy | «עמוד», because «האתר» there is defined as Mehamakor. One sentence in the terms ties the two: «"עמוד בית העסק" בתנאים האלה הוא מה שנקרא בלוח הבקרה "החנות שלכם"» |
| Text a customer reads | «עמוד» |
| Other pages (orders page, price list, day sheet) | «עמוד» / «דף», they are pages |
| WhatsApp templates approved by Meta | unchanged until a new template is submitted |
| Going live | «לאוויר» («החנות עוד לא באוויר») |
| Something not yet sent for review | «טיוטה», and only there |

The offer's title says «במהמקור», and the address itself (`mehamakor.co.il/<name>`) is shown next to it.

`scripts/checks/owner-word.json` holds the word, the old words and where owners read. `owner-word-guard.sh` keeps it one, and `owner_word.py` prepares the sentences if it changes again.

## Consequences
**Positive:**
- One word everywhere, it says at once what she gets, and it does not promise a separate domain.

**Negative:**
- A workshop host or an organizer meets «החנות שלכם» on the shared dashboard screens.
- An owner with a physical shop has two things called «חנות».
- An owner who reads the terms or her own public page as a customer still meets «עמוד».

**Mitigations:**
- «במהמקור» in the title and the address shown in full.
- Not done yet: ask five real owners «מה לדעתך תקבלו?».

## Alternatives considered
- «אתר». Chosen on the afternoon of 23/12/2026 and dropped the same evening, see Context.
- «חנות דיגיטלית» (the partner's first idea), «חנות וירטואלית», «חנות אינטרנטית», «חנות מקוונת». People in Israel search for «חנות אונליין».
- «עמוד» / «עמוד עם כתובת משלכם». «עמוד» says nothing to an owner.
- «מיני אתר». Rejected: «אולי פשוט אתר למה מיני».
- «טיוטה». Rejected: it is what we call our stage of the work, not what she receives.
