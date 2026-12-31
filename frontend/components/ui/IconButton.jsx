// @ts-check
/**
 * IconButton — a button whose only content is an icon (MEH-3832, parent MEH-3826).
 *
 * Module:   IconButton
 * Purpose:  The one place an icon-only button is written. `label` is required
 *           and becomes the accessible name (`aria-label`), so a nameless icon
 *           button cannot be written with it. `.tap-area` (app/globals.css,
 *           MEH-3827) grows the part a finger can hit to at least 44×44
 *           without changing the drawn size, so a 24px close «×» keeps its look.
 *           A round button with an edge or a fill takes one of the looks in
 *           ui/icon-look.js (`look`, MEH-4467); its className is then the place
 *           only. Without `look` it is a bare icon (a close «×», a ⋮).
 * Does NOT: hold words. A button with words in it is ui/Button.jsx. An icon on a photo
 *           (heart, share) is ui/overlay-icon-button.js.
 * Why no library: Radix has no button primitive, and React Aria's `useButton`
 *           re-adds what a native <button> already gives (keyboard, focus,
 *           disabled). Nothing here needs press events across pointer types.
 * Related:  ui/Button.jsx, app/globals.css `.tap-area`,
 *           eslint-rules/design-system.mjs (`no-html-button` counts raw ones).
 * History:  MEH-3832 (creation, codemod moved the raw icon buttons onto it).
 *
 * label     : the accessible name; required.
 * look      : outline | beside | floating | solid | close | overlay | remove (ui/icon-look.js).
 * type      : defaults to "button" (a native button defaults to "submit").
 * busy      : as on ui/Pressable, which draws it: greys, and spins if pressed.
 * Every other prop (onClick, disabled, aria-*, data-testid, ref) goes to the
 * native button.
 *
 * @example
 * <IconButton label={t("call")} look="outline" onClick={call}>
 *   <Phone size={18} aria-hidden="true" />
 * </IconButton>
 */
import { forwardRef } from "react";
import { iconLook } from "./icon-look";
import Pressable from "./Pressable";

/**
 * @typedef {{
 *   label: string,
 *   children?: any,
 *   look?: import("./icon-look").IconLook,
 *   className?: string,
 *   type?: "button" | "submit" | "reset",
 *   busy?: boolean,
 *   loading?: boolean,
 * } & Omit<import("react").ButtonHTMLAttributes<HTMLButtonElement>, "type">} IconButtonProps
 */

const IconButton = forwardRef(
  /**
   * @param {IconButtonProps} props
   * @param {any} ref
   */
  function IconButton({ label, look, className = "", children, ...rest }, ref) {
    return (
      <Pressable ref={ref} tapArea className={look ? `${iconLook(look)} ${className}`.trim() : className} {...rest} aria-label={label}>
        {children}
      </Pressable>
    );
  },
);

export default IconButton;
