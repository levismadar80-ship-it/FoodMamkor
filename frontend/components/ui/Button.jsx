// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react";
import ButtonSpinner from "@/components/ButtonSpinner";
import { buttonLook } from "./button-look";

export { buttonLook };

/**
 * Button — pill action primitive (MEH-602).
 *
 * Module:   Button
 * Purpose:  Single source for every button across the app. Net-new atom —
 *           pages migrate onto it in MEH-131-135.
 * Does NOT: own navigation semantics — for links use Link.jsx (renders <a>).
 * Related:  Header.jsx:211-218 (filled primary), :245-250 (outlined),
 *           LoginAccount Header.jsx:422-438 (text/ghost ink), globals.css
 *           (.focus-ring, .duration-fast, .ease-quart).
 * History:  MEH-602 (creation).
 *
 * Variants : primary | secondary | ghost | outlined | text | danger
 * Sizes    : sm | md | lg  (all keep a ≥44px touch target — WCAG 2.5.5)
 * States   : default | hover | active | disabled | loading | saved
 * Slots    : leadingIcon / trailingIcon (logical start/end — RTL-correct by
 *            flex order; pass a pre-mirrored glyph for directional arrows).
 *
 * Press (Sapir 23/12/2026): the button shrinks to 97% under the finger
 * (`.press`, app/globals.css), not under reduced motion.
 *
 * Loading draws a spinner over the label, which keeps its place unseen, so the
 * button has one width before, during and after. It sets aria-busy and a
 * gerund name (`loadingLabel`, or a11y.button_loading «בטעינה…», MEH-3158) and
 * blocks pointer events. A long job that tells the reader what is happening
 * («קוראים את התפריט…») passes `loadingText`: spinner and text, both seen.
 *
 * Busy: when one state greys several buttons (a row, a list), pass `busy` to
 * each instead of `disabled`: they all stop taking presses, and only the one
 * whose press started the job draws the spinner. A press that opens a question
 * draws none: the question's own button does (MEH-4467). For a request that
 * runs, not for «a form is open», and never next to a `loading` on one state.
 *
 * Saved: `savedText` («נשמר») with `saved` shows a check and the text, in a
 * width that was held for it from the start. For a text-only button. The
 * caller owns the timer that takes `saved` back to false. A status line next to
 * the button says `loadingLabel` and then `savedText` to a screen reader: a
 * button's own content is not read out when it changes.
 *
 * @example
 * <Button variant="primary" size="lg" leadingIcon={<MagnifyingGlass />}>חיפוש</Button>
 * <Button loading={saving} saved={saved} savedText="נשמר">שמירה</Button>
 */

/**
 * True from a press until the job it started ends. A press that started nothing
 * (it opened a question, or a check refused) is dropped once its event is over:
 * the timer runs after a form's `submit`, which follows the click in one task.
 * @param {boolean | undefined} busy
 */
function usePressedWhile(busy) {
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (!pressed || busy) return undefined;
    const drop = setTimeout(() => setPressed(false), 0);
    return () => clearTimeout(drop);
  }, [pressed, busy]);
  return /** @type {const} */ ([pressed && Boolean(busy), () => setPressed(true)]);
}

/**
 * Props typed so a `// @ts-check` caller may leave the icons out (they are
 * optional at runtime; without this JSDoc the inferred type requires them).
 * @param {{
 *   variant?: string,
 *   size?: string,
 *   type?: "button" | "submit" | "reset",
 *   loading?: boolean,
 *   busy?: boolean,
 *   loadingLabel?: string,
 *   loadingText?: string,
 *   saved?: boolean,
 *   savedText?: string,
 *   disabled?: boolean,
 *   leadingIcon?: any,
 *   trailingIcon?: any,
 *   className?: string,
 *   children?: any,
 *   [rest: string]: any,
 * }} props
 */
export default function Button({
  variant = "primary",
  size = "md",
  type = "button",
  loading: loadingProp = false,
  busy,
  loadingLabel,
  loadingText,
  saved = false,
  savedText,
  disabled = false,
  leadingIcon,
  trailingIcon,
  className = "",
  children,
  onClick,
  ...rest
}) {
  const t = useTranslations("a11y");
  const [working, startWorking] = usePressedWhile(busy);
  const loading = loadingProp || working;
  const isDisabled = disabled || loading || Boolean(busy);
  const showSaved = saved && !loading && !!savedText;
  // MEH-4467: a disabled button loses focus, so after a send that failed the
  // keyboard and screen reader were left on <body>. Remember a press made from
  // the button and give the focus back when it is enabled again.
  const pressed = useRef(/** @type {HTMLButtonElement | null} */ (null));
  useEffect(() => {
    if (!isDisabled || !pressed.current) return undefined;
    // While it is disabled, a tap or a focus anywhere else means the person
    // moved on: a resend button waiting out a minute must not grab them back.
    const movedOn = (/** @type {Event} */ e) => {
      if (e.target !== pressed.current) pressed.current = null;
    };
    document.addEventListener("pointerdown", movedOn, true);
    document.addEventListener("focusin", movedOn, true);
    return () => {
      document.removeEventListener("pointerdown", movedOn, true);
      document.removeEventListener("focusin", movedOn, true);
    };
  }, [isDisabled]);
  useEffect(() => {
    if (isDisabled) return;
    const el = pressed.current;
    pressed.current = null;
    if (el?.isConnected && document.activeElement === document.body) el.focus({ preventScroll: true });
  }, [isDisabled]);
  // The spinner covers the label only when there is no text of its own to show.
  const covered = loading && !loadingText;

  const label = savedText ? (
    <span
      className="hold-width"
      data-hold={showSaved ? (typeof children === "string" ? children : undefined) : savedText}
      data-hold-icon={showSaved ? undefined : ""}
    >
      {showSaved ? (
        <span className="inline-flex items-center gap-1.5">
          <Check size={18} weight="bold" aria-hidden="true" />
          {savedText}
        </span>
      ) : (
        children
      )}
    </span>
  ) : (
    children
  );

  const content = (
    <>
      {leadingIcon && (
        <span className="inline-flex shrink-0" aria-hidden="true">
          {leadingIcon}
        </span>
      )}
      {label}
      {trailingIcon && (
        <span className="inline-flex shrink-0" aria-hidden="true">
          {trailingIcon}
        </span>
      )}
    </>
  );

  const button = (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      aria-label={covered ? loadingLabel || t("button_loading") : undefined}
      className={[
        buttonLook(variant, size),
        covered ? "press-covered" : "",
        // A button that is working or has just saved is not dimmed: the
        // spinner and the check are the message.
        loading || showSaved ? "" : "disabled:opacity-50",
        "disabled:pointer-events-none",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
      onClick={(e) => {
        pressed.current = document.activeElement === e.currentTarget ? e.currentTarget : null;
        if (busy !== undefined) startWorking();
        onClick?.(e);
      }}
      onBlur={(e) => {
        // Focus moved by the person, not by `disabled`: nothing to give back.
        if (!e.currentTarget.disabled) pressed.current = null;
        rest.onBlur?.(e);
      }}
    >
      {loading && loadingText ? (
        <>
          <ButtonSpinner size={22} className="shrink-0" />
          {loadingText}
        </>
      ) : covered || savedText ? (
        // `contents` keeps the icon and the label as the button's own flex
        // items; `invisible` is inherited through it, so nothing moves.
        <span className={covered ? "contents invisible" : "contents"}>{content}</span>
      ) : (
        content
      )}
      {covered && (
        <span className="absolute inset-0 flex items-center justify-center">
          <ButtonSpinner size={22} />
        </span>
      )}
    </button>
  );

  if (!savedText) return button;
  return (
    <>
      {button}
      <span role="status" className="sr-only">
        {covered ? loadingLabel : showSaved ? savedText : ""}
      </span>
    </>
  );
}
