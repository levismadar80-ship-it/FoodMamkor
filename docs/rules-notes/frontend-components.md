# frontend/components/CLAUDE.md: notes

## Rule of two (MEH-3612)

Industry practice is to extract on the third use. Here a feature's display is
usually written inside its own file, where nobody searching `ui/` finds it, so
two uses is the trigger.

Known copies, listed 21/11/2026. Check that a line is still true before acting
on it:

- Allergens: `public/ProductFacts.jsx:38` (reads `lib/allergens.js`) and
  `offer-detail/AllergenSection.jsx:42` (its own `allergen_${code}` lookup).
- Price with the regular price struck through: `rescue/RescueRowPrice.jsx`
  (one item in the bag list and on the map; a bag's worth is words),
  `HomeWhatsOn.jsx:533`, and
  the group-buy pages
  (`app/[locale]/group-buys/[id]/GroupBuyDetailClient.jsx:293`,
  `app/[locale]/group-buys/GroupBuysClient.jsx:105`).
- Pickup time line: `rescue/BagRow.jsx:80`, `rescue/RescueSection.jsx:163` and
  `app/[locale]/map/components/MapRescueRow.jsx`.

## Shared components — look here before writing one

- TimeOfDaySelect: `<input type="time">` shows AM/PM on an English iPhone.
- DateField: a native `<input type="date">` shows the phone's own format.
- AutofillScope: browser support varies.
- BackLink overlay variant: 22/12.
- Breadcrumb: no «→ חזרה» button since 15/12.
- Rule of two: `clone-ratchet` sees only near-verbatim copies.
- «Two or more actions under a panel or form, all one…»: MEH-4606
- «The submit + cancel pair of the event, experience…»: MEH-4467
- «What a form turns into once it was sent (title, on…»: MEH-4467
- «A send or save button that is never grey because a…»: MEH-4467
- «One question before an action that cannot be taken…»: MEH-4467
- ««ביטול» in the toast after a delete: the row goes…»: MEH-4467
- «One choice among a few as pill buttons (ARIA radio…»: MEH-4600
- «One choice from a list of longer options (a saved…»: MEH-4467
- «A titled part of a long owner form (one page, a fe…»: MEH-4467
- «Several picks from a short closed list as toggle c…»: MEH-4368
- «Checkbox with its label — the whole row is the 44p…»: MEH-4572
- «A fact with its details behind a tap on a phone, o…»: MEH-4467
- «A form field's label with a «?» that opens its exp…»: MEH-3740
- ««להמשיך עם Google» — our own Google button, every…»: MEH-3690
- ««מעבר לתשלום» to the business's own prepay link (n…»: MEH-3895
- «A clock time on a 24-hour clock (hour + minute sel…»: MEH-3955
- «A page's contact channels (primary button + named…»: MEH-4001, MEH-3460
- «Several cities as chips (delivery areas, region ch…»: MEH-3867
- «Offer page blocks, one look for a group buy and a…»: MEH-3597, MEH-3610
- «Copying 8+ lines from another file fails `scripts/…»: MEH-3464
- BusinessCardMedia: heart over the photo, one contrast source.

## Conventions specific to this dir

- serverTextLimit instead of `maxLength`: the server counts code points, HTML counts UTF-16 units.
- Tab rows — three kinds: (Sapir 06/12, MEH-4375).
- Never one component for all three tab kinds: their behaviour and their ARIA differ. A tab row under another is the pill kind, so the two levels look different.
- Our own stored photos come back as `img.mehamakor.co.il` R2 copies when a copy of that shape and width exists (MEH-4190).
- There is no bare `showToast(message, type)` — the positional form was removed.
- «**Text limits come from the server, counted the wa…»: MEH-4443
- «(MEH-4088): `CORE_NAMESPACES` plus its folder's…»: MEH-4088
- «root only in part (MEH-4519): a route that reads…»: MEH-4519
- «**Toasts** (MEH-685): `showToast.success | error |…»: MEH-685

## Gotchas

- «**One i18n mechanism** (MEH-3139): `next-intl` onl…»: MEH-3139

## Gotchas

- One i18n mechanism: the old `lib/language-context.js` (`useLanguage()`) and
  `lib/i18n-key-map.js` are deleted; `OneI18nMechanismGuard.test.js` fails if
  either comes back (moved here 30/12/2026).
- Central components: `.claude/central-components.json` is the review-frequency
  tier list; the rules file names it once, under Gotchas.
