// @ts-check
"use client";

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
 * Busy:     `busy` and `loading`, as on ui/Button: `busy` greys every button of
 *           the group and the pressed one draws the spinner over its content,
 *           in the same size; `loading` draws it without a press. An on/off
 *           control that already flipped under the finger (a heart) needs
 *           neither: ButtonRowGuard holds that list.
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
import { useTranslations } from "next-intl";
import ButtonSpinner from "@/components/ui/ButtonSpinner";
import SlowLoadingWatch from "@/components/ui/SlowLoadingWatch";
import { useFocusAfterPress, usePressedWhile } from "@/lib/use-press-job";

/**
 * @typedef {{
 *   children?: any,
 *   className?: string,
 *   tapArea?: boolean,
 *   busy?: boolean,
 *   loading?: boolean,
 *   spinnerSize?: number,
 *   type?: "button" | "submit" | "reset",
 * } & Omit<import("react").ButtonHTMLAttributes<HTMLButtonElement>, "type">} PressableProps
 */

/** Its own component, so that only a working button reads the messages. */
function Working({ size }) {
  const t = useTranslations("a11y");
  return (
    <span className="absolute inset-0 flex items-center justify-center">
      <ButtonSpinner size={size} />
      <SlowLoadingWatch kind="action" />
      <span className="sr-only">{t("button_loading")}</span>
    </span>
  );
}

const Pressable = forwardRef(
  /**
   * @param {PressableProps} props
   * @param {any} ref
   */
  function Pressable(
    { children, className = "", tapArea = false, type = "button", busy, loading = false, spinnerSize = 16, disabled = false, onClick, onBlur, ...rest },
    ref,
  ) {
    const [working, startWorking] = usePressedWhile(busy);
    const covered = loading || working;
    const isDisabled = disabled || loading || Boolean(busy);
    const focusBack = useFocusAfterPress(isDisabled);
    const cls = [tapArea ? "tap-area" : "", className, covered ? "press-covered disabled:!opacity-100" : ""].filter(Boolean).join(" ");
    return (
      <button
        ref={ref}
        type={type}
        className={cls || undefined}
        disabled={isDisabled}
        aria-busy={covered || undefined}
        {...rest}
        onClick={(e) => {
          focusBack.onPress(e);
          if (busy !== undefined) startWorking();
          onClick?.(e);
        }}
        onBlur={(e) => {
          focusBack.onBlur(e);
          onBlur?.(e);
        }}
      >
        {/* As in ui/Button: `contents` keeps the layout, `invisible` hides it. */}
        {covered ? <span className="contents invisible">{children}</span> : children}
        {covered && <Working size={spinnerSize} />}
      </button>
    );
  },
);

export default Pressable;
