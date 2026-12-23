// @ts-check
"use client";

/**
 * Module:   FilterOption
 * Purpose:  One on/off choice inside a filter panel, as a selection button:
 *           outlined when off, filled green when on. With `note` it is a full
 *           row holding the label and one explaining line.
 * Does NOT: hold state, or lay the options out (the panel's two-column grid does).
 * Related:  components/FilterSheet.jsx · components/rescue/RescueFilterSheet.jsx ·
 *           components/ui/PillChoice.jsx (one choice out of a few, same look).
 * History:  MEH-3080 22/12 (Sapir, «אם אפשר לשפר את העיצוב של זה»): half of the
 *           panel was pills and half was switches, and an off switch, a dark
 *           track for contrast, read as on. A switch belongs to a setting that
 *           stays; a filter is a choice. SwitchGuard.test.js keeps
 *           switches out of the filter panels.
 */
import Pressable from "@/components/ui/Pressable";

const ON = "border-primary bg-primary text-white";
const OFF = "border-border bg-surface text-text hover:border-primary";

/**
 * @param {{
 *   label: string, active: boolean, onToggle: () => void, testId: string,
 *   icon?: import("react").ReactNode, note?: string | null, noteId?: string,
 *   describedBy?: string, count?: number | null, countLabel?: string,
 * }} props
 * `count`: how many businesses the list would show with it on (MEH-4239). The
 * button keeps its label as its name; the number is read as its description.
 * `describedBy`: the id of a line outside the button that explains it.
 */
export default function FilterOption({ label, active, onToggle, testId, icon = null, note = null, noteId, describedBy, count = null, countLabel }) {
  const countId = count == null ? null : `${testId}-count`;
  const number = countId && (
    <span className={`shrink-0 text-xs font-normal ${note ? "ms-auto" : ""} ${active ? "text-white" : "text-fg-muted"}`}>
      <span aria-hidden="true" className="numeric">{count}</span>
      <span id={countId} className="sr-only">{countLabel}</span>
    </span>
  );
  return (
    <Pressable
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={note || countId ? label : undefined}
      aria-describedby={[note ? noteId : describedBy, countId].filter(Boolean).join(" ") || undefined}
      data-testid={testId}
      onClick={onToggle}
      className={`flex min-h-touch w-full min-w-0 items-center gap-2 border px-3 py-2 text-sm font-medium transition-colors lg:min-h-10 lg:py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
        note ? "col-span-2 rounded-lg text-start" : "justify-center rounded-full"} ${active ? ON : OFF}`}
    >
      {icon && <span aria-hidden="true" className="shrink-0">{icon}</span>}
      {note ? (
        <span className="flex min-w-0 flex-col">
          <span>{label}</span>
          <span id={noteId} data-testid={noteId} className={`text-xs font-normal ${active ? "text-white" : "text-fg-muted"}`}>{note}</span>
        </span>
      ) : <span className="min-w-0">{label}</span>}
      {number}
    </Pressable>
  );
}
