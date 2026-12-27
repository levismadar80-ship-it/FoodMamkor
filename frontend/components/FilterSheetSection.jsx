// @ts-check
/**
 * Purpose: One titled topic inside a filter sheet: a line above it, a heading that stands out, its options.
 *          `info`: what the visitor should know about the whole topic, behind an ⓘ after the heading. It
 *          opens by a tap, and by itself while `info.shown` (one of the topic's choices is on).
 */
import { useState } from "react";
import { Info } from "@phosphor-icons/react";

import { INFO_LOOK } from "@/components/FilterOption";
import Heading from "@/components/ui/Heading";
import IconButton from "@/components/ui/IconButton";

/** A shared heading and rhythm for every topic in a filter sheet.
 * @param {{ title?: string | null, children: import("react").ReactNode, className?: string,
 *   info?: { id: string, label: string, note: import("react").ReactNode, shown: boolean } | null }} props */
export default function FilterSheetSection({ title = null, children, className = "", info = null }) {
  const [tapped, setTapped] = useState(false);
  const heading = title && <Heading level={3} size={4} variant="sans" className="!text-base !font-semibold !text-text">{title}</Heading>;
  // A choice that is on keeps the line open: what it says is about that choice.
  const infoOpen = Boolean(info?.shown) || tapped;
  return (
    <section className={`mt-3 space-y-2 border-t border-border pt-3 ${className}`.trim()}>
      {info ? (
        <div className="flex items-center gap-1">
          {heading}
          {/* While a choice is on the line is there, and there is nothing to open. */}
          {!info.shown && <IconButton label={info.label} aria-expanded={infoOpen} aria-controls={info.id} data-testid={`${info.id}-info`}
            onClick={() => setTapped((v) => !v)} className={INFO_LOOK}>
            <Info size={18} aria-hidden="true" />
          </IconButton>}
        </div>
      ) : heading}
      {/* Mounted while closed: the options are described by it either way. */}
      {info && <div id={info.id} data-testid={info.id} hidden={!infoOpen}>{info.note}</div>}
      {children}
    </section>
  );
}
