// @ts-check
/**
 * field — what every form field on the site shares (MEH-3136).
 *
 * Module:   fieldClasses, FieldShell
 * Purpose:  One source for the look of a compact field (border, radius, focus
 *           ring, error border, disabled) and for the label + message wiring
 *           around it, so Input, Select and Textarea cannot drift apart.
 * Does NOT: own the 44px "md" Input — its class string lives in Input.jsx and
 *           is locked byte-for-byte by ui-Input.test.jsx snapshots.
 * Related:  ui/Input.jsx, ui/Select.jsx, ui/Textarea.jsx,
 *           __tests__/FieldLookGuard.test.js (radius + focus ring),
 *           __tests__/HandWrittenRatchet.test.js (no new raw field).
 * History:  MEH-3136 (creation).
 */
import { uiNames } from "@/components/ui/UiNames";

/**
 * Padding + text size per size. `md` is the 44px field (used here only for an
 * inline md Input — the labelled md Input keeps its own locked string), `sm`
 * is a compact form field (~38px drawn from md; 44px on a phone, MEH-4472),
 * `xs` sits in a row of controls.
 */
const FIELD_SIZES = {
  md: "min-h-touch px-3",
  // MEH-4472: a phone gets the 44px touch floor, a pointer the 32px one
  // (DESIGN.md «Interactive sizing minimums»). The drawn padding is unchanged.
  // MEH-4835: text-sm is 14px on a mouse screen only; globals.css lifts it to
  // 16px on a phone or touch screen, where a smaller field makes iPhone zoom.
  sm: "min-h-touch md:min-h-8 px-3 py-2 text-sm",
  xs: "min-h-touch md:min-h-8 px-2 py-1 text-sm",
};

/**
 * @param {{ size?: "md" | "sm" | "xs", invalid?: boolean, block?: boolean, tone?: "default" | "tinted" }} [opts]
 * `block` false leaves the width to the caller (`flex-1`, `w-20`): a field
 * inside a row must not also say `w-full`.
 * `tone` "tinted" is the light-green field of the owner's edit cards (the
 * business's own words: description, story, kashrut), MEH-4467.
 */
export function fieldClasses({ size = "sm", invalid = false, block = true, tone = "default" } = {}) {
  const tinted = tone === "tinted";
  const restBorder = tinted ? "border-primary/70" : "border-control";
  return [
    block ? "w-full" : "",
    // Same fill, placeholder, transition and focus border as the md Input.
    `rounded-sm border ${tinted ? "bg-primary/5" : "bg-surface-card"} text-text`,
    FIELD_SIZES[size] || FIELD_SIZES.sm,
    "placeholder:text-muted transition-colors duration-fast ease-quart focus-ring",
    invalid ? "border-error" : `${restBorder} focus:border-primary`,
    "disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-background",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Label above, message below — the same wiring Input's "md" path has.
 * @param {{
 *   id: string,
 *   label?: import("react").ReactNode,
 *   required?: boolean,
 *   message?: import("react").ReactNode,
 *   describedById?: string,
 *   invalid?: boolean,
 *   children: import("react").ReactNode,
 * }} props
 */
export function FieldShell({ id, label, required = false, message, describedById, invalid = false, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={id} className="text-sm font-medium text-text">
          {label}
          {required && (
            <span className="text-error" aria-hidden="true">
              {" *"}
            </span>
          )}
        </label>
      )}
      {children}
      {message && (
        <span id={describedById} className={invalid ? "text-xs text-error" : "text-xs text-fg-muted"}>
          {uiNames(message)}
        </span>
      )}
    </div>
  );
}

/**
 * The frame of a field that holds more than its input (an icon, a clear
 * button, picked towns): the frame takes the focus ring, the input inside has
 * none. Six search fields each drew it, with two grounds and two rings.
 * @param {{ pill?: boolean, invalid?: boolean }} [options]
 */
export function fieldFrame({ pill = false, invalid = false } = {}) {
  return [
    "flex min-h-touch min-w-0 items-center gap-2 border bg-surface-card text-text transition",
    "focus-within:border-primary focus-within:ring-2 focus-within:ring-primary",
    pill ? "rounded-full px-4" : "rounded-sm px-3",
    invalid ? "border-error" : "border-control",
  ].join(" ");
}
