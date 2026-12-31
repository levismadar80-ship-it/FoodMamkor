// @ts-check
/**
 * Checkbox — the one checkbox on the site (MEH-3830, parent MEH-3826).
 *
 * Module:   Checkbox
 * Purpose:  A native <input type="checkbox"> inside its own <label>, so the
 *           whole row (box + text) is the hit area: at least 44px tall below
 *           md and 32px from md up (DESIGN.md «Interactive sizing minimums»).
 *           The box is 20px in the brand green (`accent-primary`).
 * Does NOT: own state — the caller passes `checked` / `onChange` (or
 *           `defaultChecked`), exactly as on a native input. Not a switch:
 *           an on/off setting that takes effect at once is ui/Switch.jsx.
 * Why native: the browser gives keyboard, form submit, `required` and screen
 *           reader support for free. Radix Checkbox (MIT) and React Aria
 *           (Apache-2.0) both rebuild those on a <button>; nothing here needs
 *           a tri-state or a custom-drawn box, so neither is worth the bundle.
 * Related:  ui/Switch.jsx (toggle), eslint-rules/design-system.mjs
 *           (`no-html-checkbox`, which counts the raw ones left).
 * Visual:   the signup page's consent row is in the register VRT baseline
 *           (e2e/visual/parity.spec.ts); a change to the row's size or box
 *           shows there first.
 * History:  MEH-3830 (creation). MEH-4572: `radio` for one pick in a group
 *           (dish add-ons, a size) — same row, same hit area.
 *
 * className    : on the <label> row — alignment, width, margin. The letters are
 *                the part's own: 14px in the text ink (MEH-4467).
 * boxClassName : extra classes on the box itself (rare; e.g. a top offset).
 * invalid      : a red outline on the box and aria-invalid, as on ui/Input. The
 *                caller renders the message and points aria-describedby at it.
 * radio        : a radio button instead (give rows of one group the same `name`).
 * Every other prop (checked, onChange, required, name, value, id,
 * data-testid, aria-*) goes to the native input.
 *
 * @example
 * <Checkbox checked={ok} onChange={(e) => setOk(e.target.checked)}>
 *   {t("terms")}
 * </Checkbox>
 */

import { forwardRef } from "react";

/**
 * @typedef {{
 *   children?: any,
 *   className?: string,
 *   boxClassName?: string,
 *   radio?: boolean,
 *   invalid?: boolean,
 *   [rest: string]: any,
 * }} CheckboxProps
 */
const Checkbox = forwardRef(/** @param {any} props @param {any} ref */ function Checkbox({ children, className = "", boxClassName = "", radio = false, invalid = false, ...rest }, ref) {
  // The caller's unprefixed display / alignment / gap replace the defaults:
  // two display utilities on one element resolve by stylesheet order, not by
  // class order. A prefixed one (md:flex) needs nothing: it already comes
  // later in the stylesheet and wins at its breakpoint.
  const display = /(^|\s)(inline-)?(flex|grid)(\s|$)/.test(className) ? "" : "inline-flex";
  const align = /(^|\s)items-/.test(className) ? "" : "items-center";
  // With a message under it, the row is as tall as its text, so the message sits
  // as close as under a field; tap-area keeps the 44px for a finger. Its hit
  // area lies over the row, so a link in the text (the terms) is lifted above it.
  const height = invalid ? "tap-area [&_a]:relative" : "min-h-touch md:min-h-8";
  const gap = /(^|\s)gap-/.test(className) ? "" : "gap-2";
  return (
    <label
      className={`${display} ${align} ${gap} ${height} text-sm text-text cursor-pointer has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 ${className}`}
    >
      <input
        ref={ref}
        type={radio ? "radio" : "checkbox"}
        className={`w-5 h-5 shrink-0 accent-primary cursor-[inherit] focus-ring ${radio ? "rounded-full" : "rounded-sm"}${invalid ? " outline outline-1 outline-error" : ""} ${boxClassName}`}
        aria-invalid={invalid || undefined}
        {...rest}
      />
      {children}
    </label>
  );
});

/** The props stay named for the type check; `ref` is the element. */
export default /** @type {(props: CheckboxProps) => import("react").ReactElement} */ (/** @type {unknown} */ (Checkbox));
