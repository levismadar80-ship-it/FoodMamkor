// @ts-check
// MEH-3115: one anatomy for every icon-only button that sits ON a photo —
// the business hero's heart / share / bell, the recipe, event and experience
// cover hearts, the organizer cover's share, and the list-row hearts.
//
// Why a circle at all: the photo is the business's own, light or dark or busy,
// so a bare icon disappears on some of them; the circle guarantees contrast on
// any photo (Sapir weighed bare icons and a dark glass circle on 14/11 and
// chose this). Why this size: the visible face is 32px so it reads light over
// the photo, while the button itself stays 44px so the tap target does not
// shrink (WCAG 2.5.5 / the repo's min-h-touch).
//
// The button is the 44px hit area; the face is a <span> inside it. Hover and
// focus are drawn on the face (a NAMED group, `group/ovl`, so a caller inside a
// hoverable `group` card cannot light the face), because a ring around the
// invisible 44px box would float off the circle. The ring-border hairline
// keeps the white face's edge visible on a white photo.
//
// Not covered on purpose: ProductSheet's carousel chevrons and close button
// (navigation controls, not actions on the item) and ProducerCard's card heart
// (central component, its own 34px bordered style, MEH-1028).
export const OVERLAY_ICON_BUTTON =
  "group/ovl w-11 h-11 grid place-items-center rounded-full transition disabled:opacity-50 focus-visible:outline-none";
export const OVERLAY_ICON_FACE =
  "w-8 h-8 grid place-items-center rounded-full bg-surface/95 shadow-sm ring-1 ring-border transition group-hover/ovl:bg-surface group-focus-visible/ovl:ring-2 group-focus-visible/ovl:ring-primary";
export const OVERLAY_ICON_SIZE = 18;
// Off = the page's text ink, on = the saved-green fill — the same pair the
// heart has always used, so the bell beside it no longer reads green while off.
export const overlayIconInk = (on) => (on ? "text-primary" : "text-text");

// Business-page actions are a separate, opted-in surface: other photo
// controls retain their circular faces. The 44px target never shrinks, and is
// set in px, not rem: it sits over the card's photo and name, so at 200% text
// a 2.75rem box grew to 88px and covered the card's link (flows/71 E, MEH-3080).
export const BUSINESS_ACTION_BUTTON = "business-action isolate grid size-touch shrink-0 place-items-center rounded-lg bg-transparent focus-ring disabled:opacity-50";
export const BUSINESS_ACTION_ICON = "business-action-ink pointer-events-none shrink-0";
export const BUSINESS_ACTION_SIZE = 22;

// «+» on a product's photo (ProductPhotoGrid.jsx, Sapir 23/12): the whole 44px
// is drawn, unlike the 32px faces above, because it is the main action of the
// card and not a quiet extra. px, not rem, for the same reason as above.
// PHOTO_CHIP is the light ground under a line of words on the photo.
export const PHOTO_ADD =
  "size-touch shrink-0 grid place-items-center rounded-full bg-surface text-action-primary shadow-md ring-1 ring-border focus-ring disabled:opacity-50";
export const PHOTO_CHIP = "rounded-full bg-surface px-2.5 py-0.5 shadow-sm";

// The map's picked card: ONE row of actions under the card (Sapir 20/12: the
// heart's white floating circle looked odd on a plain card, and three rows of
// buttons were too many). Sapir 21/12 asked how other sites do it: Google
// Maps, Apple Maps and Airbnb put a short word under each round icon, in
// equal columns, so an icon nobody knows (Waze's glyph) still says what it
// does. ACTION_TILE is the whole column (the link or button, so the hit area
// is the column, not just the circle); ACTION_TILE_FACE the soft green circle
// inside it, the colour the nav pills already had; ACTION_TILE_LABEL the word.
export const ACTION_TILE =
  "group/act flex-1 min-w-0 flex flex-col items-center gap-1 rounded-xl py-1 text-xs font-medium text-text transition disabled:opacity-50 focus-ring";
export const ACTION_TILE_FACE =
  "w-11 h-11 grid place-items-center rounded-full bg-green-50 text-primary transition group-hover/act:bg-green-100";
// Two lines, not a cut word: with five columns (MEH-4784) «מפות Google» is
// wider than its column on a phone.
export const ACTION_TILE_LABEL = "max-w-full line-clamp-2 break-words text-center leading-tight";
