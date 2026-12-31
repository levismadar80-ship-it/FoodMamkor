// @ts-check
"use client";

/**
 * Module:   TextAction
 * Purpose:  A small action that is only words, beside or under other content:
 *           «ניקוי», «לא עכשיו», «הוספת שעה». One size, one weight, one line
 *           under it (none beside an icon, as ui/link-look.js decides), and a
 *           44px tap area on a phone (65 screens each drew theirs).
 * Used by:  forms, filters, dashboard and admin cards.
 * Does NOT: stand in a row of buttons: there it is `ui/Button` variant="text".
 *           A way to another page is `ui/Link` or `ui/ArrowLink`.
 * Related:  ui/link-look.js, ui/Pressable.jsx (busy and pressed states).
 * History:  MEH-4467 (creation, 28/12/2026).
 */

import { forwardRef } from "react";
import { linkLook } from "./link-look";
import Pressable from "./Pressable";

/**
 * @typedef {{
 *   tone?: "primary" | "muted" | "danger",
 *   className?: string,
 *   children?: import("react").ReactNode,
 *   [prop: string]: any,
 * }} TextActionProps `className` is place only. The rest goes to Pressable.
 */
const TextAction = forwardRef(/** @param {any} props @param {any} ref */ function TextAction({ tone = "primary", className = "", children, ...rest }, ref) {
  return (
    <Pressable
      ref={ref}
      {...rest}
      className={`inline-flex min-h-touch items-center gap-1 rounded text-start text-sm font-medium md:min-h-8 disabled:opacity-50 focus-ring ${linkLook(tone)} ${className}`.trim()}
    >
      {children}
    </Pressable>
  );
});

/** The props stay named for the type check; `ref` is the element. */
export default /** @type {(props: TextActionProps) => import("react").ReactElement} */ (/** @type {unknown} */ (TextAction));
