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
 *           /about and /mcp pages: looks `card` and `inline`); MEH-4467 (`strip`, `row`);
 *           MEH-4821 (`box`, `icon`, `onToggle`; hand-written rows folded in).
 */
import { CaretDown } from "@phosphor-icons/react/ssr";
import { uiNames } from "@/components/ui/UiNames";

const LOOK = {
  /** A row between two lines, inside a list. */
  list: {
    box: "border-t border-border",
    summary: "justify-between gap-3 py-3 text-text focus-ring",
    body: "",
  },
  /** The same link-like line over fields or switches: no reading width, no text size of its own. */
  fields: {
    box: "text-sm",
    summary: "w-fit gap-1.5 text-primary rounded-lg focus-ring",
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
  /** A box whose opened part brings its own spacing (a form step, a list, a product's details). */
  box: {
    box: "rounded-lg border border-border",
    summary: "justify-between gap-3 px-4 py-3 text-text rounded-lg focus-ring",
    body: "",
  },
  /** A row of a card's list with an icon, like the plain rows beside it
      (quiet-row-button.js); the card draws the lines. */
  row: {
    box: "",
    summary: "gap-3 py-2 text-base text-text hover:text-primary transition focus-ring",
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
 * `icon` stands before the name; `onToggle` hears each open and close (a list
 * that loads on the first open).
 * The caret turns by its own <details>, not by a `group` above it: a row inside
 * an open row keeps its caret down until it opens (MEH-4821).
 *
 * @param {{ label: import("react").ReactNode, sub?: import("react").ReactNode, children: import("react").ReactNode, look?: "list" | "card" | "inline" | "fields" | "box" | "row" | "strip", tint?: boolean, testId?: string, className?: string, defaultOpen?: boolean, icon?: import("react").ReactNode, onToggle?: import("react").ReactEventHandler<HTMLDetailsElement>, summaryTestId?: string, id?: string }} props
 */
export default function DisclosureRow({ label, sub, children, look = "list", tint = false, testId, className = "", defaultOpen = false, icon = null, onToggle, summaryTestId, id }) {
  const cls = LOOK[look];
  const ground = look === "box" ? (tint ? "bg-background-alt" : "bg-surface") : "";
  return (
    <details open={defaultOpen} id={id} data-testid={testId} className={`group ${cls.box} ${ground} ${className}`} onToggle={onToggle}>
      <summary data-testid={summaryTestId} className={`flex items-center cursor-pointer list-none [&::-webkit-details-marker]:hidden ${look === "row" ? "min-h-12 font-medium" : "min-h-touch font-semibold"} ${cls.summary}`}>
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block">{label}</span>
          {sub ? <span className="block text-sm font-normal text-fg-muted">{uiNames(sub)}</span> : null}
        </span>
        <CaretDown aria-hidden="true" size={18} weight="bold" className="shrink-0 transition-transform motion-reduce:transition-none [details[open]>summary>&]:rotate-180 text-primary" />
      </summary>
      {cls.body ? <div className={cls.body}>{children}</div> : children}
    </details>
  );
}

// The stories draw every key, so a new look shows up there by itself.
export { LOOK as DISCLOSURE_LOOKS };
