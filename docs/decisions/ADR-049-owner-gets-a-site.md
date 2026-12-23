# ADR-049: What we build for a business is «אתר», wherever its owner reads about it

**Status:** Accepted
**Date:** 2026-12-23
**Deciders:** Sapir Schnapp («זה לא עמוד זה אתר», «תגיד אתר זה נשמע יותר טוב», «צריך לשמור על אחידות»; the full lists of sentences approved the same day)
**Source:** MEH-4407

## Context
The offer to a business owner used three words for one thing: «עמוד» on the site, «טיוטה» for a page we prepared, and «דף» in some outreach messages. An owner who hears «נכין לכם עמוד» does not learn what she gets (Sapir: «מה זה עמוד זה לא אומר כלום»), and «טיוטה» sounds unfinished.

What she gets has its own address (`mehamakor.co.il/<name>`), her photos, products, prices, hours and ways to order.

## Decision
| Where | Word |
|---|---|
| Any place an owner reads about hers: the dashboard, signup, the guides, every email and message to an owner, /join, the presence check, FAQs, price list, pages by business type, claim and preview pages, outreach messages, phone scripts, the calls app | «אתר» («האתר שלכם», «האתר בחינם») |
| Mehamakor itself, in any text an owner reads | «מהמקור», so «האתר שלכם» is always hers |
| Another site she already has | «אתר אחר שיש לכם» |
| Terms and privacy | «עמוד», because «האתר» there is defined as Mehamakor. One sentence in the terms ties the two: «"עמוד בית העסק" בתנאים האלה הוא מה שנקרא בלוח הבקרה "האתר שלכם"» |
| Text a customer reads | «עמוד»: for a customer «האתר» is Mehamakor |
| Other pages (orders page, price list, day sheet) | «עמוד» / «דף», they are pages |
| WhatsApp templates approved by Meta | unchanged until a new template is submitted |
| Going live | «לאוויר» («האתר עוד לא באוויר»), never «האתר לא באתר» |
| Something not yet sent for review | «טיוטה», and only there |
| A reply to an owner who says «יש לי אתר» | «אתר» is only her own site; ours is «במהמקור» |

The title of the offer says «במהמקור» («נכין לכם אתר במהמקור»), and the address itself is shown next to it.

The dashboard, guides and emails first stayed «עמוד». Sapir changed that the same evening («לא אמרנו משהו אחיד», «בינתיים תתקן מה שאמרת נלך על אתר»). She is still consulting her partner about the word, so `scripts/checks/owner-word.json` holds the word and where owners read, `owner-word-guard.sh` keeps it one, and `owner_word.py` prepares the sentences when it changes.

## Consequences
**Positive:**
- One word everywhere, and it says at once what she gets.

**Negative:**
- An owner may expect a separate site on her own domain. Checked on 23/12/2026 with two AI readers playing a bakery owner, a simulation and not real people: both understood it is a place inside Mehamakor, but «כתובת משלכם» made them think of a private domain.
- An owner who reads the terms or her own public site as a customer still meets «עמוד».

**Mitigations:**
- «במהמקור» in the title and the address shown in full.
- Not done yet: ask five real owners «מה לדעתך תקבלו?». If two or more expect their own domain, fix the sentence, not the word.

## Alternatives considered
- «עמוד» / «עמוד עם כתובת משלכם». The second was chosen for a few hours and dropped the same day: «עמוד» still says nothing.
- «מיני אתר». Rejected: «אולי פשוט אתר למה מיני».
- «טיוטה». Rejected: it is what we call our stage of the work, not what she receives.
