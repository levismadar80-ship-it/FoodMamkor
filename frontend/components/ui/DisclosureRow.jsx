// @ts-check
/**
 * Module:   ui/DisclosureRow
 * Purpose:  One closed row that opens on a tap: a name, an optional quiet line
 *           under it and a caret, on the browser's own <details>, so it works
 *           before the page's script loads, a search in the page opens it, and
 *           a screen reader hears open / closed.
 * Does NOT: own copy, remember what is open, or grow a list («הצגת עוד» is
 *           ui/ShowMore). A row that is always open from lg, with an icon and
 *           a line of its own, is ui/InfoDisclosureRow.
 * Related:  components/FaqRow.jsx (question rows, in one divided list) ·
 *           components/GuideDetails.jsx (opens by itself for a #hash) ·
 *           app/[locale]/about/AboutClient.jsx · app/[locale]/mcp/page.js ·
 *           components/producer/OwnerGuidesCard.jsx (guide groups) ·
 *           components/producer/WhatsNewUpdates.jsx (months).
 * History:  survey 23/12/2026 topic 8 (creation: the second screen with the
 *           same row, MEH-3612, rule of two); Refs MEH-2827 (the shorter
 *           /about and /mcp pages: looks `card` and `inline`); MEH-4467 (`strip`, `row`).
 */
import { CaretDown } from "@phosphor-icons/react/ssr";

const LOOK = {
  /** A row between two lines, inside a list. */
  list: {
    box: "border-t border-border",
    summary: "justify-between gap-3 py-3 text-text focus-ring",
    body: "",
  },
  /** A box of its own. */
  card: {
    box: "rounded-lg border border-border bg-surface",
    summary: "justify-between gap-4 px-4 py-3 text-text rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
    body: "read-lines px-4 pb-4 pt-1 text-base leading-relaxed text-text/90",
  },
  /** A link-like line inside a card or a paragraph. */
  inline: {
    box: "",
    summary: "w-fit gap-1.5 text-primary rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
    body: "read-lines pt-1 text-base leading-relaxed text-text/90",
  },
  /** A row of a card's list with an icon, like the plain rows beside it
      (quiet-row-button.js); the card draws the lines. */
  row: {
    box: "",
    summary: "gap-3 py-2 text-base font-medium text-text hover:text-primary transition focus-ring",
    body: "space-y-1 pb-3 ps-8",
  },
  /** One small centred line across the page (PolicyNotice). */
  strip: {
    box: "text-sm text-center",
    summary: "mx-auto w-fit gap-1.5 px-2 text-text rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
    body: "mx-auto max-w-2xl px-2 pb-3 leading-relaxed text-balance",
  },
};

/**
 * `className` places the row in its list (which borders it drops).
 * `defaultOpen` is the first state only; the tap decides from there.
 *
 * @param {{ label: import("react").ReactNode, sub?: import("react").ReactNode, children: import("react").ReactNode, look?: "list" | "card" | "inline" | "row" | "strip", icon?: import("react").ReactNode, testId?: string, className?: string, defaultOpen?: boolean }} props
 */
export default function DisclosureRow({ label, sub, children, look = "list", icon = null, testId, className = "", defaultOpen = false }) {
  const cls = LOOK[look];
  return (
    <details open={defaultOpen} data-testid={testId} className={`group ${cls.box} ${className}`}>
      <summary className={`flex items-center cursor-pointer list-none [&::-webkit-details-marker]:hidden ${look === "row" ? "min-h-12" : "min-h-touch font-semibold"} ${cls.summary}`}>
        {icon}
        <span className={look === "row" ? "min-w-0 flex-1" : "min-w-0"}>
          <span className="block">{label}</span>
          {sub ? <span className="block text-sm font-normal text-fg-muted">{sub}</span> : null}
        </span>
        <CaretDown aria-hidden="true" size={18} weight="bold" className="shrink-0 transition-transform group-open:rotate-180 text-primary" />
      </summary>
      {cls.body ? <div className={cls.body}>{children}</div> : children}
    </details>
  );
}
