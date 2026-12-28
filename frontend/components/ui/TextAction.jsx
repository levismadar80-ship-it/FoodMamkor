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

import { linkLook } from "./link-look";
import Pressable from "./Pressable";

/**
 * @param {{
 *   tone?: "primary" | "muted" | "danger",
 *   className?: string,
 *   children?: import("react").ReactNode,
 *   [prop: string]: any,
 * }} props `className` is place only. The rest goes to Pressable.
 */
export default function TextAction({ tone = "primary", className = "", children, ...rest }) {
  return (
    <Pressable
      {...rest}
      className={`inline-flex min-h-touch items-center gap-1 rounded text-start text-sm font-medium md:min-h-8 disabled:opacity-50 focus-ring ${linkLook(tone)} ${className}`.trim()}
    >
      {children}
    </Pressable>
  );
}
