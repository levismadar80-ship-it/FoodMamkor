// @ts-check
"use client";

/**
 * Module:   FilePick
 * Purpose:  A button that opens the device's file window: a photo, a menu, a
 *           certificate. The same button as every other one, with the file input
 *           inside it, so a press, the keyboard and a screen reader all work
 *           (27 screens each drew theirs).
 * Used by:  photo and file fields that are more than one photo in a form.
 * Does NOT: upload, or show what was picked. One photo with its preview in a
 *           form is `ui/PhotoField`.
 * Related:  ui/button-look.js, ui/PhotoField.jsx.
 * History:  MEH-4467 (creation, 28/12/2026).
 */

import { buttonLook } from "./button-look";

/**
 * @param {{
 *   onPick: (event: import("react").ChangeEvent<HTMLInputElement>) => void,
 *   accept?: string,
 *   multiple?: boolean,
 *   busy?: boolean,
 *   disabled?: boolean,
 *   variant?: string,
 *   size?: "sm" | "md",
 *   className?: string,
 *   children?: import("react").ReactNode,
 *   inputProps?: import("react").InputHTMLAttributes<HTMLInputElement> & { [data: `data-${string}`]: string | undefined },
 * }} props `children` are the words (the caller changes them while `busy`).
 */
export default function FilePick({ onPick, accept = "image/*", multiple = false, busy = false, disabled = false, variant = "outlined", size = "sm", className = "", children, inputProps }) {
  const off = busy || disabled;
  // sr-only, never hidden: a hidden input leaves the tab order (WCAG 2.1.1).
  return (
    <label
      aria-busy={busy || undefined}
      className={`${buttonLook(variant, size)} cursor-pointer focus-within:ring-2 focus-within:ring-primary ${off ? "pointer-events-none opacity-50" : ""} ${className}`.trim()}
    >
      <input type="file" accept={accept} multiple={multiple} disabled={off} onChange={onPick} className="sr-only" {...inputProps} />
      {children}
    </label>
  );
}
