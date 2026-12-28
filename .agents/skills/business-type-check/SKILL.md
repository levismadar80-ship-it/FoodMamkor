---
name: business-type-check
description: "Walk a Mehamakor feature, plan or card through the ten business types (farm, bakery, cakes to order, home cook, shop, workshop host, market…) with real values. Use for any feature an owner uses or a customer sees on a business page, before code, in review, and for the PR's «Business types:» line."
---

# business-type-check — every feature, every kind of business

A feature built with one business in mind (usually a shop with a price list and
opening hours) breaks quietly for the others: a cake «from 250 ₪» shows as a
fixed price, a home cook's address leaks through a map pin, a workshop host
cannot publish because she sells no product. Sapir found this in «התפנה היום»
on 08/12/2026 and asked for it to be a standing check.

The method is a **persona walkthrough** (a cognitive walkthrough run once per
persona): take each persona's concrete values, go through the feature step by
step as that business, and write down where it cannot go on, has to lie, or
shows the customer something false. One persona hides flaws; a spread of them
finds them.

## Input

- The roster: `docs/business-types.md` (T1–T10, concrete values, and the
  cross-cutting traits). Read it every time; it changes.
- The feature: the card's acceptance criteria, the plan, or the diff.

## Steps

1. **List the touch points** of the feature: every field the owner fills,
   every choice, every piece of copy she reads, every thing the customer sees
   (page, card, map, email, share card, JSON-LD), every rule the server
   enforces (required fields, CHECKs, caps, gates).
2. **For each type T1–T10**, take its row's values and walk the touch points.
   Ask, in this order:
   - Can she use it at all? (no product, no hours, no place, no fixed price)
   - Is a required field meaningless for her, so she must make something up?
   - Can she say what she sells: unit (tray, jar, per participant), price
     («from», «on request»), time (order by Wednesday, 3 days ahead, season)?
   - Does the copy name another type («products», «opening hours», «delivery»,
     «kitchen», «grew it myself»)?
   - Does the customer see something false (free, open now, delivers, exact
     address of a private home)?
   For a text that addresses owners, first read only its title, first paragraph
   and first choice as each type: does she see herself there? An answer deeper
   on the page does not fix an opening that leaves her out (24/12/2026).
   For a setting the owner chooses, also read the **whole screen it sits on**,
   not only the new row, and have a reader who did not write it (a fresh
   subagent, given the picture and the words, not the code) answer: which two
   settings sound alike, overlap or cancel each other; what disappears or stops
   working when another one is on; is a number one setting needs asked somewhere
   else? Two switches about one question become one question with its answers
   (25/12/2026: «לאשר הזמנות אוטומטית» beside «לאשר אוטומטית הזמנות קבועות»
   passed this check, and Sapir found it confusing on first sight).
3. **Check the cross-cutting traits** in the roster: no licence, private
   address, Shabbat-observant, no products, no hours, unknown price, missing
   unit.
4. **Write the result** as a table, one row per gap only:

   | Type | Gap | Where (file:line or field) | Smallest fix |

   A type that is served gets no row. If every type is served, say why in one
   line. Mark anything you did not verify «חשד, לא מאומת».
5. **Decide each gap:** fix it in this feature; or say explicitly that the type
   is out of scope for it (e.g. rescue bags are not for organizers) and make the
   UI not offer it to that type; or open a card. Never leave a type that can
   reach the feature with a broken or false result.

## Where the result goes

- **Card (before code):** a «סוגי בתי עסק» section in the description
  (template 06), with the table.
- **PR body:** one line the guard reads,
  `Business types: <types checked, gaps found and what was done>`, e.g.
  `Business types: T1–T10 walked; T4/T5 «מחיר בפנייה» hidden from the menu with a hint, T8 out of scope (no products)`
  or `Business types: n/a — <reason>` (an admin-only screen, a refactor with no
  behaviour change, a test).
  `scripts/checks/business-types-guard.sh` fails a PR that touches
  business-facing code without the line.
- **The rule-5a reviewer** reads the line against the diff.

## A new type

When a kind of business that is not in the roster asks to join (or is turned
away because nothing fit), add a row to `docs/business-types.md` in a docs-only
PR, and walk the existing features for it.

## First run

`docs/audits/2026-12-business-types-features.md` (08/12/2026): all 57 tools in
`frontend/lib/business-features.js`, plus registration, the submission gate,
categories and owner emails, against T1–T10.
