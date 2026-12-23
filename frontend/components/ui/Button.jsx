// @ts-check
"use client";

import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react";
import ButtonSpinner from "@/components/ButtonSpinner";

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
const VARIANT_CLASSES = {
  primary:
    "bg-action-primary hover:bg-action-primary-hover active:bg-action-primary-hover text-white border border-transparent",
  secondary:
    "bg-primary/10 hover:bg-primary/20 active:bg-primary/25 text-primary border border-transparent",
  outlined:
    "bg-transparent hover:bg-primary/5 active:bg-primary/10 text-action-primary border border-action-primary",
  ghost:
    "bg-transparent hover:bg-primary/5 active:bg-primary/10 text-text border border-transparent",
  text:
    "bg-transparent text-primary hover:text-primary-dark active:text-primary-dark border border-transparent",
  // 22/12/2026: a filled cream pill on a brand-green band (home «היכרות»).
  onDark:
    "bg-background hover:bg-background/90 active:bg-background/80 text-primary border border-transparent",
  // MEH-1687 phase 6: destructive actions (delete, reject, block). ADR-038 tokens.
  danger:
    "bg-danger-600 hover:bg-danger-700 active:bg-danger-700 text-white border border-transparent",
};

const SIZE_CLASSES = {
  // MEH-1103: md is primary interactive text → 16px default per DESIGN.md
  // "Interactive sizing minimums"; sm stays text-sm (14px floor for compact
  // controls). Geometry (min-h/px/radius) untouched — MEH-1073 T2 overlap.
  sm: "min-h-touch px-3 text-sm gap-1.5",
  md: "min-h-touch px-5 text-base gap-2",
  lg: "min-h-[48px] px-6 text-base gap-2",
};

/**
 * The pill look, for a control that has to be an <a> to an outside page and
 * so cannot be a <button> (MEH-3895 ui/PrepayButton). One owner of the classes.
 * @param {string} [variant]
 * @param {string} [size]
 */
export function buttonLook(variant = "primary", size = "md") {
  return [
    "inline-flex items-center justify-center rounded-full font-medium",
    "press transition-[color,background-color,border-color,opacity,scale] duration-fast ease-quart focus-ring",
    VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary,
    SIZE_CLASSES[size] || SIZE_CLASSES.md,
  ].join(" ");
}

/**
 * Props typed so a `// @ts-check` caller may leave the icons out (they are
 * optional at runtime; without this JSDoc the inferred type requires them).
 * @param {{
 *   variant?: string,
 *   size?: string,
 *   type?: "button" | "submit" | "reset",
 *   loading?: boolean,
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
  loading = false,
  loadingLabel,
  loadingText,
  saved = false,
  savedText,
  disabled = false,
  leadingIcon,
  trailingIcon,
  className = "",
  children,
  ...rest
}) {
  const t = useTranslations("a11y");
  const isDisabled = disabled || loading;
  const showSaved = saved && !loading && !!savedText;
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
    >
      {loading && loadingText ? (
        <>
          <ButtonSpinner size={18} className="shrink-0" />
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
          <ButtonSpinner size={18} />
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
