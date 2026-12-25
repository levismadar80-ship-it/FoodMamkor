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
