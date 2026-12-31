// @ts-check
"use client";

import { forwardRef } from "react";
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react";
import ButtonSpinner from "@/components/ButtonSpinner";
import { heldByUnreadNumber } from "@/lib/number-comma";
import SlowLoadingWatch from "@/components/ui/SlowLoadingWatch";
import { useFocusAfterPress, usePressedWhile } from "@/lib/use-press-job";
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
 * Variants : primary | secondary | ghost | outlined | text | danger |
 *            dangerOutlined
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
 * Props typed so a `// @ts-check` caller may leave the icons out (they are
 * optional at runtime; without this JSDoc the inferred type requires them).
 * @typedef {{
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
 * }} ButtonProps
 */
const Button = forwardRef(/** @param {any} props @param {any} ref */ function Button({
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
}, ref) {
  const t = useTranslations("a11y");
  const [working, startWorking] = usePressedWhile(busy);
  const loading = loadingProp || working;
  const isDisabled = disabled || loading || Boolean(busy);
  const showSaved = saved && !loading && !!savedText;
  const focusBack = useFocusAfterPress(isDisabled);
  // The spinner covers the label only when there is no text of its own to show.
  const covered = loading && !loadingText;

  const content = (
    <>
      <Affix>{leadingIcon}</Affix>
      {savedText ? <HeldLabel text={savedText} shown={showSaved}>{children}</HeldLabel> : children}
      <Affix>{trailingIcon}</Affix>
    </>
  );

  const button = (
    <button
      ref={ref}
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
        // A form holds its own submit; a card's save button has only this.
        if (variant === "primary" && type !== "submit" && heldByUnreadNumber(e.currentTarget)) return;
        focusBack.onPress(e);
        if (busy !== undefined) startWorking();
        onClick?.(e);
      }}
      onBlur={(e) => {
        focusBack.onBlur(e);
        rest.onBlur?.(e);
      }}
    >
      <Face loading={loading} loadingText={loadingText} wrapped={Boolean(savedText)}>{content}</Face>
    </button>
  );

  if (!savedText) return button;
  const savedNow = showSaved ? savedText : "";
  return (
    <>
      {button}
      <span role="status" className="sr-only">
        {covered ? loadingLabel : savedNow}
      </span>
    </>
  );
});

/** The props stay named for the type check; `ref` is the element. */
export default /** @type {(props: ButtonProps) => import("react").ReactElement} */ (/** @type {unknown} */ (Button));

/** An icon beside the label. @param {{ children?: any }} props */
function Affix({ children }) {
  if (!children) return null;
  return (
    <span className="inline-flex shrink-0" aria-hidden="true">
      {children}
    </span>
  );
}

/** The label that turns into `text` («נשמר») in a width held for both.
 * @param {{ text: string, shown: boolean, children?: any }} props */
function HeldLabel({ text, shown, children }) {
  const label = typeof children === "string" ? children : undefined;
  return (
    <span
      className="hold-width"
      data-hold={shown ? label : text}
      data-hold-icon={shown ? undefined : ""}
    >
      {shown ? (
        <span className="inline-flex items-center gap-1.5">
          <Check size={18} weight="bold" aria-hidden="true" />
          {text}
        </span>
      ) : (
        children
      )}
    </span>
  );
}

/** What the button shows: its content, or the work it is doing.
 * @param {{ loading: boolean, loadingText?: string, wrapped: boolean, children: any }} props */
function Face({ loading, loadingText, wrapped, children }) {
  if (loading && loadingText) {
    return (
      <>
        <ButtonSpinner size={22} className="shrink-0" />
        {loadingText}
      </>
    );
  }
  if (!loading && !wrapped) return children;
  return (
    <>
      {/* `contents` keeps the icon and the label as the button's own flex
          items; `invisible` is inherited through it, so nothing moves. */}
      <span className={loading ? "contents invisible" : "contents"}>{children}</span>
      {loading && (
        <span className="absolute inset-0 flex items-center justify-center">
          <ButtonSpinner size={22} />
          <SlowLoadingWatch kind="action" />
        </span>
      )}
    </>
  );
}
