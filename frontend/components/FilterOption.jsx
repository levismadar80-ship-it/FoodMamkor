// @ts-check
"use client";

/**
 * Module:   FilterOption
 * Purpose:  One on/off choice inside a filter panel, as a selection button:
 *           outlined when off, filled green when on. With `note` an ⓘ sits at
 *           its end and opens the one explaining line under the button.
 * Does NOT: hold the choice, or lay the options out (the panel's two-column
 *           grid does). Whether the line is open is its own.
 * Related:  components/FilterSheet.jsx · components/rescue/RescueFilterSheet.jsx ·
 *           components/ui/PillChoice.jsx (one choice out of a few, same look).
 * History:  MEH-3080 22/12 (Sapir, «אם אפשר לשפר את העיצוב של זה»): half of the
 *           panel was pills and half was switches, and an off switch, a dark
 *           track for contrast, read as on. A switch belongs to a setting that
 *           stays; a filter is a choice. SwitchGuard.test.js keeps
 *           switches out of the filter panels.
 *           23/12 (Sapir, on «משלוח חינם»): the line printed under the label
 *           since MEH-4237 moved behind the ⓘ, so a choice is one short button.
 */
import { useState } from "react";
import { Info } from "@phosphor-icons/react";
import IconButton from "@/components/ui/IconButton";
import Pressable from "@/components/ui/Pressable";

const ON = "border-primary bg-primary text-white";
const OFF = "border-border bg-surface text-text hover:border-primary";

/**
 * @param {{
 *   label: string, active: boolean, onToggle: () => void, testId: string,
 *   icon?: import("react").ReactNode, note?: string | null, noteId?: string,
 *   noteLabel?: string,
 *   describedBy?: string, count?: number | null, countLabel?: string,
 * }} props
 * `count`: how many businesses the list would show with it on (MEH-4239). The
 * button keeps its label as its name; the number is read as its description.
 * `noteLabel`: the ⓘ's accessible name.
 * `describedBy`: the id of a line outside the button that explains it.
 */
export default function FilterOption({ label, active, onToggle, testId, icon = null, note = null, noteId, noteLabel = label, describedBy, count = null, countLabel }) {
  const [noteOpen, setNoteOpen] = useState(false);
  const countId = count == null ? null : `${testId}-count`;
  const option = (
    <Pressable
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={countId ? label : undefined}
      aria-describedby={[note ? noteId : describedBy, countId].filter(Boolean).join(" ") || undefined}
      data-testid={testId}
      onClick={onToggle}
      className={`flex min-h-touch w-full min-w-0 items-center justify-center rounded-full border py-2 text-sm font-medium transition-colors lg:min-h-10 lg:py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
        note ? "gap-1.5 ps-2 pe-9" : "gap-2 px-3"} ${active ? ON : OFF}`}
    >
      {icon && <span aria-hidden="true" className="shrink-0">{icon}</span>}
      <span className="min-w-0">{label}</span>
      {countId && (
        <span className={`shrink-0 text-xs font-normal ${active ? "text-white" : "text-fg-muted"}`}>
          <span aria-hidden="true" className="numeric">{count}</span>
          <span id={countId} className="sr-only">{countLabel}</span>
        </span>
      )}
    </Pressable>
  );
  if (!note) return option;
  return (
    <div className="min-w-0">
      {/* The ⓘ is a sibling laid over the button's end, never inside it: a
          button in a button is invalid, and a tap on it must not filter. */}
      <div className="relative">
        {option}
        <IconButton
          label={noteLabel}
          aria-expanded={noteOpen}
          aria-controls={noteId}
          data-testid={`${testId}-info`}
          onClick={() => setNoteOpen((v) => !v)}
          className={`absolute inset-y-0 end-0 flex w-9 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset ${active ? "text-white focus-visible:ring-gold-on-dark" : "text-fg-muted focus-visible:ring-primary"}`}
        >
          <Info size={18} aria-hidden="true" />
        </IconButton>
      </div>
      {/* Mounted while closed: it is the switch's description either way. */}
      <p id={noteId} data-testid={noteId} hidden={!noteOpen} className="m-0 px-3 pt-1 text-xs text-fg-muted">{note}</p>
    </div>
  );
}
