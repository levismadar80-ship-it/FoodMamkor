// @ts-check
/**
 * Purpose: One titled topic inside a filter sheet: a line above it, a heading that stands out, its options.
 *          `info`: what the visitor should know about the whole topic, behind an ⓘ after the heading. It
 *          opens by a tap, and by itself while `info.shown` (one of the topic's choices is on).
 *          `fold`: the heading is a button that opens and closes the topic, with how many of its
 *          choices are on beside it. The caller holds the state.
 */
import { useId, useState } from "react";
import { CaretDown, Info } from "@phosphor-icons/react";

import { INFO_LOOK } from "@/components/FilterOption";
import Heading from "@/components/ui/Heading";
import IconButton from "@/components/ui/IconButton";
import Pressable from "@/components/ui/Pressable";

/** A shared heading and rhythm for every topic in a filter sheet.
 * @param {{ title?: string | null, children: import("react").ReactNode, className?: string,
 *   info?: { id: string, label: string, note: import("react").ReactNode, shown: boolean } | null,
 *   fold?: { open: boolean, onToggle: () => void, count: number, testId: string } | null }} props */
export default function FilterSheetSection({ title = null, children, className = "", info = null, fold = null }) {
  const [tapped, setTapped] = useState(false);
  const bodyId = useId();
  const closed = Boolean(fold) && !fold?.open;
  const heading = title && <Heading level={3} size={4} variant="sans" className={`!text-base !font-semibold !text-text ${fold ? "m-0 min-w-0 flex-1" : ""}`.trim()}>
    {fold ? (
      <Pressable type="button" aria-expanded={fold.open} aria-controls={bodyId} data-testid={fold.testId} onClick={fold.onToggle}
        className="flex min-h-touch w-full items-center gap-2 rounded-lg text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary lg:min-h-10">
        <span className="min-w-0">{title}</span>
        {closed && fold.count > 0 && <span className="numeric text-sm font-normal text-fg-muted">({fold.count})</span>}
        <CaretDown aria-hidden="true" size={18} weight="bold" className={`ms-auto shrink-0 text-primary transition-transform ${fold.open ? "rotate-180" : ""}`} />
      </Pressable>
    ) : title}
  </Heading>;
  // A choice that is on keeps the line open: what it says is about that choice.
  const infoOpen = Boolean(info?.shown) || tapped;
  return (
    <section className={`mt-2.5 border-t border-border ${fold ? (closed ? "pt-1" : "space-y-2 pt-1") : "space-y-2 pt-2.5"} ${className}`.trim()}>
      {info ? (
        <div className="flex items-center gap-1">
          {heading}
          {/* While a choice is on the line is there, and there is nothing to open. */}
          {!info.shown && !closed && <IconButton label={info.label} aria-expanded={infoOpen} aria-controls={info.id} data-testid={`${info.id}-info`}
            onClick={() => setTapped((v) => !v)} className={INFO_LOOK}>
            <Info size={18} aria-hidden="true" />
          </IconButton>}
        </div>
      ) : heading}
      {/* Mounted while closed: the options are described by it either way. */}
      {info && <div id={info.id} data-testid={info.id} hidden={!infoOpen || closed}>{info.note}</div>}
      {fold ? <div id={bodyId} hidden={closed} className="space-y-2">{children}</div> : children}
    </section>
  );
}
