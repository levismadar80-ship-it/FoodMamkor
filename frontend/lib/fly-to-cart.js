// @ts-check
/**
 * Module:   fly-to-cart
 * Purpose:  The product's photo travels from its row to the cart's bag
 *           when it is added, and the bag's number gives a small jump, so the
 *           shopper sees where the product went.
 * Does NOT: add anything or decide when an add happened
 *           (components/public/OrderStepper.jsx calls it once the quantity
 *           really went up). Never runs under reduced motion.
 * Opt-in:   a product row or card carries `data-cart-fly`; a stepper anywhere
 *           else (the cart page, the order sheet, the owner's «הוספת הזמנה»)
 *           has no such parent and stays still.
 * Related:  lib/motion-layer.js · components/HeaderCartLink.jsx and
 *           components/BottomNavCart.jsx (the bag).
 * History:  Sapir 23/12/2026, thread «Improve site design by Emil's skill»
 *           (chose the cart and the sum first, from a clickable demo).
 */
import { canAnimate, motionLayer } from "@/lib/motion-layer";

const FLY = {
  ms: 520,
  easing: "cubic-bezier(0.4, 0, 0.3, 1)",
  // Half way it is a third along and most of the way up: an arc, not a line.
  midX: 0.35,
  midY: 0.7,
  liftPx: 30,
  midScale: 0.7,
  endScale: 0.18,
  endOpacity: 0.6,
};
const POP = { ms: 260, scale: 1.35, easing: "ease-out" };
// A tab in the background can hold an animation; the timer clears it anyway.
const FALLBACK_MS = 2500;

// One photo in the air at a time: quick taps on «+» only move the number.
let flying = false;

/**
 * The bag a shopper can see now. A page has two, the header's and the phone's
 * bottom bar's, one of them hidden; an open sheet or window covers both, and
 * then there is nothing to fly to.
 */
function visibleBag() {
  for (const link of document.querySelectorAll('[data-testid="header-cart-link"], [data-testid="bottom-nav-cart"]')) {
    const r = link.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const top = document.elementFromPoint?.(r.left + r.width / 2, r.top + r.height / 2);
    if (top && link.contains(top)) return link;
  }
  return null;
}

/** @param {Element} bag */
function popCount(bag) {
  bag
    .querySelector('[data-testid="header-cart-count"], [data-testid="bottom-nav-cart-count"]')
    ?.animate([{ transform: "scale(1)" }, { transform: `scale(${POP.scale})` }, { transform: "scale(1)" }], {
      duration: POP.ms,
      easing: POP.easing,
    });
}

/** @param {HTMLImageElement} photo @param {Element} bag */
function fly(photo, bag) {
  const from = photo.getBoundingClientRect();
  const to = bag.getBoundingClientRect();
  const dx = to.left + to.width / 2 - from.left - from.width / 2;
  const dy = to.top + to.height / 2 - from.top - from.height / 2;
  const copy = document.createElement("img");
  copy.src = photo.currentSrc || photo.src;
  copy.alt = "";
  Object.assign(copy.style, {
    position: "absolute",
    // rtl-ok: viewport coordinates from getBoundingClientRect are physical
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    maxWidth: "none",
    objectFit: "cover",
    borderRadius: "14px",
  });
  motionLayer("cart-fly", "var(--z-cart-fly)").appendChild(copy);
  flying = true;
  const done = () => {
    copy.remove();
    flying = false;
    popCount(bag);
  };
  const timer = setTimeout(done, FLY.ms + FALLBACK_MS);
  const land = () => {
    clearTimeout(timer);
    done();
  };
  try {
    copy
      .animate(
        [
          { transform: "none", opacity: 1 },
          { transform: `translate(${dx * FLY.midX}px, ${dy * FLY.midY - FLY.liftPx}px) scale(${FLY.midScale})`, opacity: 1, offset: 0.5 },
          { transform: `translate(${dx}px, ${dy}px) scale(${FLY.endScale})`, opacity: FLY.endOpacity },
        ],
        { duration: FLY.ms, easing: FLY.easing, fill: "forwards" },
      )
      .finished.then(land, land);
  } catch {
    land();
  }
}

/**
 * Play the add for the control `control` sits in.
 * Returns "flew", "popped" (no photo to fly, or one is still in the air), or
 * null when nothing moved.
 * @param {Element | null | undefined} control
 */
export function flyToCart(control) {
  const row = control?.closest("[data-cart-fly]");
  if (!row || !canAnimate()) return null;
  try {
    const bag = visibleBag();
    if (!bag) return null;
    const photo = /** @type {HTMLImageElement | null} */ (row.querySelector('[data-testid="product-thumb"] img'));
    if (flying || !photo?.complete || !photo.naturalWidth) {
      popCount(bag);
      return "popped";
    }
    fly(photo, bag);
    return "flew";
  } catch {
    // Decoration only: a failure here must never touch the order.
    return null;
  }
}
