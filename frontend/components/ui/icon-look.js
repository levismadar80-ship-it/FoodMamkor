// @ts-check
/**
 * Module:   icon-look
 * Purpose:  The closed set of looks an icon-only button can have, so the same
 *           round button is not drawn again on each screen (Sapir 27/12/2026,
 *           MEH-4467). ui/IconButton takes it as `look`; a link that is only an
 *           icon calls `iconLook()`, as a link that is a button calls buttonLook().
 * Does NOT: place the button (the caller's className), or widen the area a
 *           finger hits (`tap-area`, which IconButton adds and a link writes).
 * Related:  IconButton.jsx, button-look.js. The heart, bell and share over a
 *           photo have an anatomy of their own: overlay-icon-button.js.
 */
// `press`, as on ui/Button: a phone has no hover, so the finger sees the button move.
const BASE = "press inline-flex shrink-0 items-center justify-center rounded-full transition-[color,background-color,border-color,opacity,scale] duration-fast ease-quart focus-ring disabled:cursor-not-allowed disabled:opacity-50";

const LOOKS = {
  // On the page itself: call, WhatsApp, navigate, fewer / more.
  outline: "h-11 w-11 border border-border bg-surface text-primary hover:bg-green-50",
  // Beside a 48px button in one row: the contact circle next to «להזמנה».
  beside: "h-12 w-12 border border-action-primary bg-surface text-action-primary hover:bg-primary/5",
  // Over a map or over the page while it scrolls. Green while its panel is open.
  floating: "h-11 w-11 border border-border bg-surface text-primary shadow-lg hover:bg-green-50 aria-expanded:border-primary aria-expanded:bg-primary aria-expanded:text-white",
  // The one action of a row: send.
  solid: "h-8 w-8 border border-transparent bg-primary text-white hover:bg-primary-dark",
  // Over a photo that fills the screen.
  overlay: "h-11 w-11 bg-white/40 text-white ring-1 ring-white/70 hover:bg-white/60",
  // The «×» of a window, a panel or a notice: ui/CloseButton draws it.
  close: "h-11 w-11 text-fg-muted hover:bg-primary/5",
  // The «×» in the corner of a small photo.
  remove: "h-6 w-6 bg-error text-white",
};

/** @typedef {keyof typeof LOOKS} IconLook */

/** @param {IconLook} look */
export function iconLook(look) {
  return `${BASE} ${LOOKS[look] ?? LOOKS.outline}`;
}
