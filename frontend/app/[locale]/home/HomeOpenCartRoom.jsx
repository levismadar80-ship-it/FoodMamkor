import { surfaceLook } from "@/components/ui/surface-look";
// @ts-check
/**
 * Module:   HomeOpenCartRoom
 * Purpose:  The empty room of the home page's open cart row, its size, and which
 *           saved cart the row is for.
 * Related:  HomeOpenCart.jsx, HomeOpenCartRow.jsx.
 * History:  Refs MEH-4069 (taken out of HomeOpenCart.jsx, 31/12/2026)
 */
export const WRAP = "max-w-7xl mx-auto px-4 pt-4";
// One height for the empty room and the row, so nothing below moves. On a
// phone the button is under the text: beside it, the business's name was cut.
export const ROW = `${surfaceLook("cream", "row")} min-h-[134px] sm:min-h-[84px] px-4 py-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-center sm:gap-4`;

/** A cart whose every line left the menu is not one to go back to.
 *  @param {import("@/lib/order-cart-saved").SavedCart} cart */
export const canGoBackTo = ({ picks, off }) => Object.keys(picks).some((key) => !off.includes(key));

export default function OpenCartRoom({ className = "" }) {
  return (
    <div className={`${WRAP} ${className}`} aria-hidden="true" data-testid="home-open-cart-room">
      <div className={ROW} />
    </div>
  );
}
