# ADR-039: The event price token is Frank Ruhl, upright, bold — Cormorant italic is for inline Latin only

**Status:** Accepted
**Date:** 2026-11-07
**Deciders:** Smadar Levi
**Source:** MEH-2804 (approved 07/11/2026); narrows the numeral half of MEH-2488
**Amended:** 2026-12-24 — the price token is `text-text`, not `text-primary` or the row's gold (Sapir, see «Amendment 2026-12-24»). 2026-12-15 — the face of every text role, the price token included, is Rubik (MEH-3080, see «Amendment 2026-12-15»). 2026-12-08 — times of day, the `/events` year and the rescue row price join the upright Frank Ruhl face (MEH-4487, see «Amendment 2026-12-08»). 2026-11-07 — scope narrowed to the price token; the trust-band half was built (#4143), rejected on the phone the same evening, and replaced (see «Amendment» below)

## Context
Two places on the site carry a number that IS the message: the home trust band
(how many businesses, how many categories) and the price token on an event card.
Both were set in Cormorant Garamond italic — the band's numerals gold `text-lg`
with `align-middle` inside an upright Hebrew line, the event price italic
`text-base` beside a «חינם» in the body face at `text-sm`. The number that should
lead read as a footnote, the baseline jumped, and the free state — a selling
point — looked weakest. MEH-2488 had placed "Latin and digits" in Cormorant
through the `.font-english` stack, without distinguishing a display number from
a time of day.

## Decision
A **price token** (event row, event page; free and paid alike) is set in **Frank Ruhl Libre**
(`font-headline-display` — there is no bare `font-headline` token; an
unknown class emits no CSS, MEH-2798), **upright**, **bold/black**, in **`text-primary`**
(the row's own accent where the surface has one, e.g. experiences' gold), sized
as a display step (`text-base` → `md:text-lg`), `dir="ltr"` for the digits,
never `align-middle`.
**Cormorant Garamond italic stays** for inline Latin text only. Until
2026-12-08 it also set times of day (the event row's date-rail time); see the
amendment of that date. It is not used for a number that sits in a
Hebrew line (see the amendment).

## Consequences
**Positive:**
- The number leads: one face, one weight, one colour family with the date-rail
  numeral (`EventEntryRow` day, `font-headline-display font-black`).
- Free and paid prices are one token, so «כניסה חופשית» reads as an offer, not
  as an afterthought.
- No faux italic on Hebrew is possible (Frank Ruhl has no italic; DESIGN.md).

**Negative:**
- (Until 2026-12-08) two numeral styles sat on one card (Frank Ruhl price,
  Cormorant time). Retired by the amendment of 2026-12-08: one numeral face.

**Mitigations:**
- `EventEntryRow.test.jsx` and `EventDetailRedesign.test.jsx` pin the price
  token's class set (no `font-english`, no `italic`).

## Alternatives considered
- Keep Cormorant italic, only larger — rejected: the jumping baseline and the
  footnote reading come from the face and the slant, not only the size.
- DM Sans tabular numerals — rejected: it is the body face; a display number in
  the body face does not lead the block it sits in.
- **Trust band as a fact row** (three display-numeral columns, 31 · 18 · 0₪, from
  5 businesses) — built and merged in #4143, **rejected by Sapir on the phone
  the same evening (07/11/2026)**: the numerals were too heavy for a band under
  the hero, the columns left empty height, and «₪» in Frank Ruhl reads close to
  a Hebrew letter. Do not reopen without a new decision.

## Amendment — 2026-11-07, the trust band
The band is the locked sentence «בלי מתווך באמצע · איסוף עצמי או משלוח, ישירות
מבית העסק» at **every** count — it says who you buy from and how the food
reaches you, which holds at any catalog depth. From `TRUST_COUNT_THRESHOLD` (25)
a quiet second line adds «N בתי עסק שהצטרפו עד היום»; below 25 there is no
number at all (MEH-521). The numeral is set in the line's own face, semibold,
`text-primary`, LTR-isolated — Cormorant's default old-style italic figures read
as «ɜı» beside Hebrew (no lowercase for them to match), Sapir 07/11. Pinned by `HomeTrustBandCountGate.test.jsx`,
`e2e/flows/manual/home-03.spec.ts` and the "home trust band" VRT element shot.


## Amendment 2026-12-08 — times of day are upright too (MEH-4487)

Sapir saw «10:00» on a business page's event rows on her phone and read the
thin Cormorant italic as a rendering fault. On a decision card (08/12) she
chose «upright, in the row's own font». Type guides set a time on a screen
in upright lining figures; this ADR had already moved prices off the same
face for the same reason. So the date-rail time (`EventEntryRow`, now
`font-headline-display font-semibold` in the row's accent), the year on the
`/events` month heading and the rescue row price (`BagRow`) are upright
Frank Ruhl. Cormorant italic remains for inline Latin text only.
`EventEntryRow.test.jsx` and `RescueBagLogo.test.jsx` pin the time and the
rescue price.

## Amendment 2026-12-15 — the face is Rubik (MEH-3080)

Sapir approved (15/12/2026) Rubik as the site's one face, for headings and
body, from her mobile preview. One CSS rule in `globals.css` sets the family
of the shared text roles, `.font-headline-display` and `.font-english`
included. What this ADR decided about the price token still holds, with the
face changed: **upright, bold, `text-primary`, a display step, `dir="ltr"`,
never `align-middle`**. It is set in Rubik, not Frank Ruhl Libre.

Cormorant Garamond italic for inline Latin is retired with it: Rubik ships
upright only, and `font-synthesis-style: none` on the same rule keeps the
browser from faking a slant, so an `italic` Latin island renders upright.
The English lockup («Mehamakor») keeps Frank Ruhl Libre 900; logo lockups
are outside the rule.

The token stacks in `tailwind.config.js` still name the old families and
are dead behind the rule for these roles. Moving the tokens to Rubik and
deleting the rule is the follow-up, tracked on MEH-3080.

## Amendment 2026-12-24 — prices are the dark text colour
Sapir approved one colour for every price on the site: `text-text`. Event prices
were `text-primary` and experience prices gold; both now read like the product
prices. Everything else here (upright, bold, the display step, `dir="ltr"`, one
token for free and paid) still holds. Guard: `frontend/__tests__/PriceColorGuard.test.js`.
