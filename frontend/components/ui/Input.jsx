// @ts-check
"use client";

import { forwardRef, useCallback, useId } from "react";
import { Check } from "@phosphor-icons/react";
import { fieldClasses, FieldShell } from "./field";
import { useScopedAutoComplete } from "./autofill-scope";
import { handTo, listenForCommas } from "@/lib/number-comma";
import { uiNames } from "@/components/ui/UiNames";

/**
 * The caller's ref; on a number field, one that also reads commas.
 * @param {string} type
 * @param {import("react").ForwardedRef<HTMLInputElement>} ref
 */
function useFieldRef(type, ref) {
  const numberRef = useCallback(
    (/** @type {HTMLInputElement} */ node) => {
      const stop = listenForCommas(node);
      const letGo = handTo(ref, node);
      return () => {
        stop();
        letGo();
      };
    },
    [ref],
  );
  return type === "number" ? numberRef : ref;
}

const PILL = "w-full min-h-12 rounded-full border bg-surface text-text";

/** A field whose look is not the plain one. @param {boolean} adorned @param {boolean} isLtr @param {boolean} pill */
function ownPad(adorned, isLtr, pill) {
  if (adorned) return adornedPad(isLtr, pill);
  return pill ? `${PILL} px-4` : null;
}

/** The full-size field beside an adornment. @param {boolean} isLtr @param {boolean} pill */
function adornedPad(isLtr, pill) {
  if (isLtr) return "w-full min-h-touch rounded-sm border bg-surface-card ps-3 pe-10 text-text [html[dir=ltr]_&]:ps-10 [html[dir=ltr]_&]:pe-3";
  if (pill) return `${PILL} ps-12 pe-4`;
  return "w-full min-h-touch rounded-sm border bg-surface-card ps-10 pe-3 text-text";
}

/** @param {boolean} hasError @param {boolean} showSuccess */
function stateBorder(hasError, showSuccess) {
  if (hasError) return "border-error";
  return showSuccess ? "border-primary" : "border-control focus:border-primary";
}

/** The line under a full-size field. @param {{ id: string, good: boolean, bad: boolean, children: import("react").ReactNode }} props */
function FieldMessage({ id, good, bad, children }) {
  if (!good) return <span id={id} className={bad ? "text-xs text-error" : "text-xs text-fg-muted"}>{uiNames(children)}</span>;
  return (
    <span id={id} className="text-xs text-primary inline-flex items-center gap-1">
      <Check size={12} weight="bold" aria-hidden="true" />
      <span>{uiNames(children)}</span>
    </span>
  );
}

/** @type {Record<string, import("react").InputHTMLAttributes<HTMLInputElement>>} */
const TYPE_DEFAULTS = {
  email: { spellCheck: false, autoCapitalize: "none", dir: "ltr", inputMode: "email" },
  tel: { dir: "ltr", inputMode: "tel" },
  number: { dir: "ltr" },
  // MEH-4467: an address in a Hebrew field drew as «…//:https».
  url: { dir: "ltr" },
};
const NUMBER_PADS = new Set(["numeric", "decimal"]);

/**
 * MEH-4821 (Sapir 1/1/2027): how an email, a phone or a number is typed is
 * decided here, once. Each page used to choose the direction, the side and the
 * keypad itself, and one email field had eight looks.
 * @param {string} type
 * @param {Record<string, any>} props
 * @returns {import("react").InputHTMLAttributes<HTMLInputElement>}
 */
function defaultsOf(type, props) {
  if (type === "text" && NUMBER_PADS.has(props.inputMode)) return TYPE_DEFAULTS.number;
  if (type !== "number") return TYPE_DEFAULTS[type] || {};
  const wholeSteps = props.step === undefined || Number.isInteger(Number(props.step));
  return { ...TYPE_DEFAULTS.number, inputMode: wholeSteps ? "numeric" : "decimal" };
}

/** What is typed left to right still stands on the page's reading side. */
const LTR_SIDE = "text-left rtl:text-right"; // rtl-ok: a physical side, the field itself is LTR

/** Room for the adornment in a compact field; an LTR input swaps sides as in `md`.
 * @param {boolean} isLtr */
const compactPad = (isLtr) => (isLtr ? "pe-7 [html[dir=ltr]_&]:ps-7 [html[dir=ltr]_&]:pe-2" : "ps-7");

/**
 * Input — labelled text field primitive (MEH-602).
 *
 * Module:   Input
 * Purpose:  Consistent text field with label + helper/error slots and baked-in
 *           focus/error/disabled states. Net-new atom — forms migrate later.
 * Does NOT: own form state or validation — the consumer controls value/onChange
 *           and passes `error` text when a field is invalid.
 * Related:  globals.css (.focus-ring), tokens (border, surface-card, fg-muted).
 * History:  MEH-602 (creation); MEH-1128 D1 (startAdornment + success —
 *           default path byte-identical, locked by ui-Input.test.jsx snapshots);
 *           MEH-3136 (size sm/xs + inline, for the compact fields that were
 *           hand-written because only the 44px "md" field existed).
 *
 * Sizes  : md (default, 44px, the labelled form field) | sm (px-3 py-2
 *          text-sm) | xs (px-2 py-1 text-sm, a control inside a row). sm/xs
 *          take their look from ui/field.jsx and do not support
 *          success / successText (ignored). A password field
 *          with an eye toggle is components/PasswordInput.jsx, not this.
 *          `size` here is the visual size, not the native character-width
 *          attribute.
 * inline : render the bare <input> with no wrapper and no w-full, for a field
 *          inside a row; the caller sets the width in className and gives it
 *          an aria-label (or a <label htmlFor> of its own).
 *
 * pill   : the round 48px shape of the site search in the header, for a page's
 *          main search field (/help) and the assistant's message field. md size.
 *
 * invalid: mark the field red (+ aria-invalid) with no message of its own, for
 *          a caller that renders the error text itself; `error` does both.
 *
 * holdLine: the message line keeps its height while empty (md). For a field
 *          whose error appears on leaving it, which is often the press on the
 *          button below: a button that moved would miss it (MEH-4467).
 *          The line is read out when it fills.
 *
 * autoComplete: inside an <AutofillScope> a field without a caller value
 *          gets the standard "off" hint. A caller's own value always wins.
 *
 * Types  : text | email | tel | search (any native type passes through).
 *          Direction, side and keypad follow the type; a page does not set
 *          them (FieldTypeOwner.test.js). An email or a phone on a page is
 *          ui/EmailField or ui/PhoneField, which own the label and the error.
 * States : default | focus | error | success | disabled
 * Slots  : label / helperText / error / successText / startAdornment
 *          (precedence: error > successText > helperText)
 *
 * startAdornment — decorative node (icon/currency) at the field's
 * inline-start (start-3 on the wrapper; right in RTL), pointer-events-none +
 * aria-hidden. The input's clearing padding follows the INPUT's dir: ps-10
 * normally, pe-10 when dir="ltr" (the adornment stays at the page's start
 * side while an ltr input's "ps" is its left — MEH-992 ₪ parity). On an LTR
 * page (/en) both start on the left, so the pads swap back (MEH-4564).
 * A text adornment is a unit (currency, «%»), so it is also the field's description
 * for a screen reader; an icon stays decoration (MEH-4467). A price field shows
 * the currency here and not in its name: PriceFieldCurrencyGuard.test.js.
 * success — primary-family tint only: DESIGN.md "success = primary" and
 * ADR-019 forbid new state-color tokens. error always wins over success.
 *
 * Error styling uses red utility classes (not the brand palette) — error red is
 * a system signal and is distinct from the MEH-636 heart "never red" lock, which
 * is about the favorite affordance, not validation. a11y: label is linked via
 * htmlFor, and helper/error text is wired through aria-describedby +
 * aria-invalid.
 *
 * @example
 * <Input type="email" label="מייל" helperText="לא נשתף עם אף אחד" />
 * <Input type="text" label="שם" error="שדה חובה" />
 *
 * `ref` reaches the native <input> (MEH-3146), for a caller that focuses it.
 *
 * type="number": a typed or pasted comma is read, not dropped
 * (lib/number-comma.js): «12,50» is 12.50 and «1,250» is 1250.
 *
 * @type {import("react").ForwardRefExoticComponent<{
 *   label?: import("react").ReactNode,
 *   helperText?: import("react").ReactNode,
 *   error?: import("react").ReactNode,
 *   success?: boolean,
 *   successText?: import("react").ReactNode,
 *   startAdornment?: import("react").ReactNode,
 *   pill?: boolean,
 *   size?: "md" | "sm" | "xs",
 *   inline?: boolean,
 *   invalid?: boolean,
 *   holdLine?: boolean,
 * } & Omit<import("react").InputHTMLAttributes<HTMLInputElement>, "size"> & import("react").RefAttributes<HTMLInputElement>>}
 */
const Input = forwardRef(function Input({
  type = "text",
  label,
  helperText,
  error,
  success = false,
  successText,
  startAdornment,
  id,
  className = "",
  disabled = false,
  // MEH-2015: THE required-marker mechanism. The asterisk renders here and
  // only here — never baked into the i18n label string (that duplication is
  // what put "קטגוריה * *" on screen). The prop is named so the label can
  // render the marker, and it is ALSO forwarded as the native required
  // attribute below — byte-identical to what ...rest always did. An earlier
  // shape of this change intercepted it (marker + aria-required, no native
  // attr) and that was a measured regression: ContactClient and the
  // group-buys form had no JS required-validation — the browser gate WAS
  // their empty-field gate, and intercepting the attribute deleted it.
  // (MEH-3191: ContactClient now validates in JS with noValidate; the
  // group-buys form still relies on the browser gate.)
  // Native required already announces "required" to AT, so no separate
  // aria-required is needed; the span is aria-hidden so readers do not
  // additionally hear "star".
  required = false,
  size = "md",
  inline = false,
  invalid = false,
  pill = false,
  holdLine = false,
  ...rest
}, ref) {
  const fieldRef = useFieldRef(type, ref);
  // Vercel Web Interface Guidelines (15/12/2026 audit): an email field turns
  // off spellcheck and autocapitalise. No autofill token by default: many
  // email/tel fields hold someone else's details (an admin typing a
  // business's phone, an invited staff member's email), where the browser
  // would offer the user's own. A field for the user's own details sets
  // autoComplete itself. A caller's prop still wins (spread before ...rest).
  const typeDefaults = defaultsOf(type, rest);
  const autoId = useId();
  const inputId = id || autoId;
  const describedById = `${inputId}-desc`;
  // MEH-3145: `invalid` marks the field (red border + aria-invalid) when the
  // caller renders the message itself and wires it with aria-describedby.
  const hasError = invalid || !!error;
  // A caller's own autoComplete wins; the scope's hint only fills the gap.
  const scopedAutoComplete = useScopedAutoComplete(type);
  const autoComplete = rest.autoComplete ?? scopedAutoComplete;
  // MEH-1128 D1: error wins over success (a field can't be valid and invalid).
  const showSuccess = !hasError && !!success;
  const successMessage = showSuccess && successText;
  const message = error || successMessage || helperText;
  // MEH-4467: the unit written in the field is read out with it.
  const unitId = typeof startAdornment === "string" && startAdornment ? `${inputId}-unit` : null;
  /** @param {unknown} shown */
  const describedBy = (shown) => [rest["aria-describedby"], shown && describedById, unitId].filter(Boolean).join(" ");
  const unitProps = unitId ? { "aria-describedby": describedBy(message) } : {};
  const isLtr = (rest.dir ?? typeDefaults.dir) === "ltr";

  // MEH-3136: the compact sizes and the inline form. The "md" block below is
  // untouched so its class string and DOM stay byte-identical.
  if (size !== "md" || inline) {
    // No success state here: an error or the helper text only.
    const compactMessage = error || helperText;
    const compactEl = (
      <input
        ref={fieldRef}
        id={inputId}
        type={type}
        disabled={disabled}
        required={required || undefined}
        aria-invalid={hasError || undefined}
        aria-describedby={compactMessage ? describedById : undefined}
        className={`${fieldClasses({ size, invalid: hasError, block: !inline })} ${startAdornment ? compactPad(isLtr) : ""} ${isLtr ? LTR_SIDE : ""} ${className}`.replace(/\s+/g, " ").trim()}
        {...typeDefaults}
        {...rest}
        {...(unitId ? { "aria-describedby": describedBy(compactMessage) } : {})}
        autoComplete={autoComplete}
      />
    );
    const compact = startAdornment ? (
      <span className={`relative block ${inline ? "w-fit max-w-full" : ""}`.trim()}>
        <span id={unitId ?? undefined} aria-hidden="true" className="absolute inset-y-0 start-2 flex items-center text-sm text-fg-muted pointer-events-none">
          {startAdornment}
        </span>
        {compactEl}
      </span>
    ) : compactEl;
    if (inline && !label && !compactMessage) return compact;
    return (
      <FieldShell id={inputId} label={label} required={required} message={compactMessage} describedById={describedById} invalid={hasError}>
        {compact}
      </FieldShell>
    );
  }

  const messageEl = message
    ? <FieldMessage id={describedById} good={!!successMessage} bad={hasError}>{successMessage || message}</FieldMessage>
    : null;

  const inputEl = (
    <input
      ref={fieldRef}
      id={inputId}
      type={type}
      disabled={disabled}
      required={required || undefined}
      aria-invalid={hasError || undefined}
      aria-describedby={message ? describedById : undefined}
      className={[
        // DO NOT reorder/reword the default branches — the no-adornment,
        // no-success class string must stay byte-identical (D1 snapshot lock).
        // Clearing pad follows the input's own dir (see header: MEH-992 parity).
        ownPad(Boolean(startAdornment), isLtr, pill) ?? "w-full min-h-touch rounded-sm border bg-surface-card px-3 text-text",
        "placeholder:text-muted transition-colors duration-fast ease-quart focus-ring",
        stateBorder(hasError, showSuccess),
        disabled ? "opacity-50 cursor-not-allowed bg-background" : "",
        isLtr ? `${LTR_SIDE} ${className}` : className,
      ].join(" ")}
      {...typeDefaults}
      {...rest}
      {...unitProps}
      autoComplete={autoComplete}
    />
  );

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={inputId} className="text-sm font-medium text-text">
          {label}
          {required && (
            <span className="text-error" aria-hidden="true">
              {" *"}
            </span>
          )}
        </label>
      )}

      {startAdornment ? (
        <div className="relative">
          {/* REUSES: group-buys/page.js MEH-992 ₪ span — generalized;
              decorative only, so hidden from AT and click-through. */}
          <span
            id={unitId ?? undefined}
            aria-hidden="true"
            className={`absolute inset-y-0 flex items-center pointer-events-none ${pill ? "start-4 text-primary" : "start-3 text-fg-muted"}`}
          >
            {startAdornment}
          </span>
          {inputEl}
        </div>
      ) : (
        inputEl
      )}

      {holdLine ? <div aria-live="polite" className="-mb-3 flex min-h-5 text-xs md:min-h-4">{messageEl}</div> : messageEl}
    </div>
  );
});

export default Input;
