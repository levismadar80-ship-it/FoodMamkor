// @ts-check
/**
 * Pressable — a button that draws nothing of its own (MEH-4467).
 *
 * Module:   Pressable
 * Purpose:  The shared home for a button whose look is a row, a card, a
 *           custom chip or a text link: the caller's `className` is the whole
 *           look, exactly as on the raw <button> it replaced, so moving onto
 *           it changes no pixel. What it owns is what every such button got
 *           wrong by hand: `type` defaults to "button" (a native button
 *           submits a surrounding form), and `tapArea` adds `.tap-area`
 *           (app/globals.css, MEH-3827), which grows the part a finger can hit
 *           to 44×44 without changing the drawn size.
 * Does NOT: draw a pill. A filled, outlined or danger action is ui/Button; an
 *           icon-only control is ui/IconButton (it requires a label); an
 *           on/off choice is ui/PillChoice or ui/ToggleChips.
 * Why no library: same as ui/IconButton — a native <button> already gives
 *           keyboard, focus and disabled.
 * Related:  ui/Button.jsx, ui/IconButton.jsx, scripts/codemods/button.mjs,
 *           eslint-rules/design-system.mjs (`no-html-button`).
 *
 * @example
 * <Pressable onClick={open} className="w-full text-start p-4 rounded-lg hover:bg-background-alt">…</Pressable>
 * <Pressable tapArea onClick={more} className="text-sm text-primary underline">עוד</Pressable>
 */
import { forwardRef } from "react";

/**
 * @typedef {{
 *   children?: any,
 *   className?: string,
 *   tapArea?: boolean,
 *   type?: "button" | "submit" | "reset",
 * } & Omit<import("react").ButtonHTMLAttributes<HTMLButtonElement>, "type">} PressableProps
 */

const Pressable = forwardRef(
  /**
   * @param {PressableProps} props
   * @param {any} ref
   */
  function Pressable({ children, className = "", tapArea = false, type = "button", ...rest }, ref) {
    const cls = tapArea ? `tap-area ${className}`.trim() : className || undefined;
    return (
      <button ref={ref} type={type} className={cls} {...rest}>
        {children}
      </button>
    );
  },
);

export default Pressable;
