# ADR-049: What we build for a business is «אתר», wherever its owner is told what she gets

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
| Any place an owner is told what she gets: /join, the presence check, FAQs, price list, pages by business type, claim and preview pages, the email about a page we prepared, outreach messages, phone scripts, the calls app | «אתר» («האתר שלכם», «האתר בחינם») |
| Dashboard instructions, guides, the other emails | «עמוד». The guides and emails send her to the dashboard, which says «עמוד» |
| Terms and privacy | «עמוד», because «האתר» there is Mehamakor itself |
| Going live | «לאוויר» («האתר עוד לא באוויר»), never «האתר לא באתר» |
| Something not yet sent for review | «טיוטה», and only there |
| A reply to an owner who says «יש לי אתר» | «אתר» is only her own site; ours is «במהמקור» |

The title of the offer says «במהמקור» («נכין לכם אתר במהמקור»), and the address itself is shown next to it.

## Consequences
**Positive:**
- One word everywhere, and it says at once what she gets.

**Negative:**
- An owner may expect a separate site on her own domain. Checked on 23/12/2026 with two AI readers playing a bakery owner, a simulation and not real people: both understood it is a place inside Mehamakor, but «כתובת משלכם» made them think of a private domain.
- «עמוד» in the dashboard and «אתר» in the offer are two words for one thing, split by where they appear.

**Mitigations:**
- «במהמקור» in the title and the address shown in full.
- Not done yet: ask five real owners «מה לדעתך תקבלו?». If two or more expect their own domain, fix the sentence, not the word.

## Alternatives considered
- «עמוד» / «עמוד עם כתובת משלכם». The second was chosen for a few hours and dropped the same day: «עמוד» still says nothing.
- «מיני אתר». Rejected: «אולי פשוט אתר למה מיני».
- «טיוטה». Rejected: it is what we call our stage of the work, not what she receives.
