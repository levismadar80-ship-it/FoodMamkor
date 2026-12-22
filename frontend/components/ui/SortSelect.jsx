"use client";
// @ts-check

/**
 * SortSelect — the borderless «מיון: <mode>» control over a list (MEH-4467).
 *
 * Module:   SortSelect
 * Purpose:  One home for the sort control that /map and /producers each wrote
 *           by hand (MEH-1110): a static label, a native <select> with no
 *           border and no native arrow, and a CaretDown as the affordance.
 * Does NOT: hold the sort state or decide which options exist. The caller
 *           passes value/onChange/aria-label and the <option>s.
 * Related:  ui/Select.jsx (the boxed form field), MapClient.jsx,
 *           ProducersClient.jsx.
 * History:  MEH-4467: moved out of the two pages unchanged, pixel for pixel.
 *
 * Why a native select: the phone's own picker, and the value stays
 * controlled, so a failed «near me» attempt snaps it back (MEH-2014).
 * min-h-touch is the AA tap floor; keyboard focus is a ring (box-shadow),
 * not an underline, which is unreliable on a native <select>.
 *
 * @param {{
 *   label: import("react").ReactNode,
 *   className?: string,
 *   textClassName?: string,
 *   full?: boolean,
 *   children: import("react").ReactNode,
 *   [key: string]: any,
 * }} props
 * `full`: the «מיון: <mode>» form at every width (inside a sheet there is
 * room for it; the compact phone pill hides the chosen mode).
 */

import { forwardRef } from "react";
import { CaretDown } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { DiscoveryActionPill } from "@/components/DiscoveryActionPill";
/**
 * @type {import("react").ForwardRefExoticComponent<{
 *   label: import("react").ReactNode,
 *   className?: string,
 *   textClassName?: string,
 *   full?: boolean,
 *   children: import("react").ReactNode,
 *   [key: string]: any,
 * } & import("react").RefAttributes<HTMLSelectElement>>}
 */
const SortSelect = forwardRef(function SortSelect(
  { label, className = "", textClassName = "", full = false, children, ...rest },
  ref,
) {
  const compactLabel = useTranslations("producers.sort")("short_label");
  const text = textClassName ? `${textClassName} ` : "";
  // Phone-only classes; with `full` the desktop form shows at every width.
  const phone = (cls) => (full ? "" : cls);
  return (
    <div className={`relative inline-flex items-center shrink-0 ${phone("max-md:min-h-touch max-md:rounded-full max-md:focus-within:ring-2 max-md:focus-within:ring-primary ")}${className}`.trim()}>
      {/* Static label so the control reads as «מיון: <mode>»: the value alone
          looked like a caption, not a control. */}
      {!full && (
        <span className="group text-primary md:hidden" aria-hidden="true">
          <DiscoveryActionPill>
            {compactLabel}<CaretDown size={12} weight="bold" />
          </DiscoveryActionPill>
        </span>
      )}
      <span className={`${text}text-fg-muted ${phone("max-md:hidden")}`.trim()} aria-hidden="true">{label}</span>
      <select
        ref={ref}
        className={`appearance-none bg-transparent border-0 ${text}font-medium text-primary min-h-touch ps-1 pe-6 cursor-pointer rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:opacity-50 ${phone("max-md:absolute max-md:inset-0 max-md:z-10 max-md:w-full max-md:opacity-0")}`.trim()}
        {...rest}
      >
        {children}
      </select>
      <CaretDown
        size={14}
        weight="bold"
        aria-hidden="true"
        className={`pointer-events-none absolute end-1 text-primary ${phone("max-md:hidden")}`.trim()}
      />
    </div>
  );
});

export default SortSelect;
