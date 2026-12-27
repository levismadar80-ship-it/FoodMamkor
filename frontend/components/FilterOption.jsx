// @ts-check
"use client";

/**
 * Module:   FilterOption
 * Purpose:  One on/off choice inside a filter panel, as a row of a list: a
 *           box to tick, the words, and how many it leaves at the end. With
 *           `note` an ⓘ after the words opens the explaining line under them.
 *           `FilterOptionList` is the white box the rows stand in.
 * Does NOT: hold the choice, or group the options (FilterSheetSection does).
 *           Whether the line is open is its own.
 * Related:  components/FilterSheet.jsx · components/rescue/RescueFilterSheet.jsx ·
 *           components/ui/PillChoice.jsx (one choice out of a few).
 * History:  MEH-3080 22/12 (Sapir, «אם אפשר לשפר את העיצוב של זה»): half of the
 *           panel was pills and half was switches, and an off switch, a dark
 *           track for contrast, read as on. A switch belongs to a setting that
 *           stays; a filter is a choice. SwitchGuard.test.js keeps
 *           switches out of the filter panels.
 *           23/12 (Sapir, on «משלוח חינם»): the line printed under the label
 *           since MEH-4237 moved behind the ⓘ, so a choice is one short button.
 *           28/12 (Sapir): rows with a box instead of pills. Half-width pills
 *           beside full-width ones, and then pills as wide as their words,
 *           both read as a mess; rows line up whatever the label's length.
 */
import { useState } from "react";
import { Check, Info } from "@phosphor-icons/react";
import IconButton from "@/components/ui/IconButton";
import Pressable from "@/components/ui/Pressable";

/** The ⓘ of a filter panel: after an option's words, and after a topic's heading. */
export const INFO_LOOK = "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";

/**
 * The box the rows stand in, with a line between them.
 * @param {{ children: import("react").ReactNode, "data-testid"?: string }} props
 */
export function FilterOptionList({ children, "data-testid": testId }) {
  return (
    <div className="divide-y divide-border rounded-lg border border-border bg-surface" data-testid={testId}>
      {children}
    </div>
  );
}

/**
 * @param {{
 *   label: string, active: boolean, onToggle: () => void, testId: string,
 *   inset?: boolean, hidden?: boolean, note?: string | null, noteId?: string,
 *   noteLabel?: string,
 *   describedBy?: string, count?: number | null, countLabel?: string,
 * }} props
 * `count`: how many businesses the list would show with it on (MEH-4239). The
 * button keeps its label as its name; the number is read as its description.
 * `inset`: a refinement, set in under the option it belongs to.
 * `hidden`: past the first choices of a long topic, until it is opened.
 * `noteLabel`: the ⓘ's accessible name.
 * `describedBy`: the id of a line outside the button that explains it.
 */
export default function FilterOption({ label, active, onToggle, testId, inset = false, hidden = false, note = null, noteId, noteLabel = label, describedBy, count = null, countLabel }) {
  const [noteOpen, setNoteOpen] = useState(false);
  const countId = count == null ? null : `${testId}-count`;
  return (
    <div hidden={hidden}>
      <div className={`relative flex min-h-touch items-center gap-2 pe-3 lg:min-h-10 ${inset ? "ps-9" : "ps-3"}`}>
        {/* The button is the box and the words; its ::after makes the whole row
            the hit area. The ⓘ is a sibling above it, never inside: a button in
            a button is invalid, and a tap on it must not filter. */}
        <Pressable
          type="button"
          role="switch"
          aria-checked={active}
          aria-label={countId ? label : undefined}
          aria-describedby={[note ? noteId : describedBy, countId].filter(Boolean).join(" ") || undefined}
          data-testid={testId}
          onClick={onToggle}
          className={`flex min-h-touch min-w-0 items-center gap-2.5 py-2 text-start text-sm text-text after:absolute after:inset-0 after:rounded-lg hover:after:bg-primary/5 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary lg:min-h-10 lg:py-1.5 ${active ? "font-semibold" : ""}`}
        >
          <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border ${active ? "border-primary bg-primary text-white" : "border-fg-muted"}`}>
            {active && <Check size={14} weight="bold" />}
          </span>
          <span className="min-w-0">{label}</span>
        </Pressable>
        {note && (
          <IconButton
            label={noteLabel}
            aria-expanded={noteOpen}
            aria-controls={noteId}
            data-testid={`${testId}-info`}
            onClick={() => setNoteOpen((v) => !v)}
            className={INFO_LOOK}
          >
            <Info size={18} aria-hidden="true" />
          </IconButton>
        )}
        {countId && (
          <span className="ms-auto shrink-0 text-xs text-fg-muted">
            <span aria-hidden="true" className="numeric">{count}</span>
            <span id={countId} className="sr-only">{countLabel}</span>
          </span>
        )}
      </div>
      {/* Mounted while closed: it is the switch's description either way. */}
      {note && <p id={noteId} data-testid={noteId} hidden={!noteOpen} className="m-0 px-3 pb-2.5 text-xs text-fg-muted">{note}</p>}
    </div>
  );
}
