// @ts-check
/**
 * Module:   ui/DisclosureRow
 * Purpose:  A closed row that opens to its content, any markup (paragraphs, a
 *           list, a link): a native <details>, so it opens before the page's
 *           script loads, its text is in the server HTML, and the browser's
 *           own find opens it. Two looks:
 *             "row"    a bordered row, the caret at the end edge (the FAQ look).
 *             "inline" a green text line with the caret right after it, for
 *                      «the rest of this text» under a paragraph.
 * Does NOT: hold copy, or remember what is open.
 * Related:  components/HubFaq.jsx (question rows with the same look) ·
 *           components/GuideDetails.jsx (opens by itself for a #hash) ·
 *           app/[locale]/about/AboutClient.jsx · app/[locale]/mcp/page.js
 * History:  Refs MEH-2827 (creation, the shorter /about and /mcp pages).
 */
import { CaretDown } from "@phosphor-icons/react/ssr";

const LOOK = {
  row: {
    box: "rounded-lg border border-border bg-surface",
    summary: "justify-between gap-4 px-4 py-3 text-text",
    body: "px-4 pb-4 pt-1",
  },
  inline: {
    box: "",
    summary: "w-fit gap-1.5 text-primary",
    body: "pt-1",
  },
};

/**
 * @param {{ summary: import("react").ReactNode, children: import("react").ReactNode, look?: "row" | "inline", testId?: string }} props
 */
export default function DisclosureRow({ summary, children, look = "row", testId }) {
  const cls = LOOK[look];
  return (
    <details className={`group ${cls.box}`} data-testid={testId}>
      <summary
        className={`cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-center min-h-touch font-semibold rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${cls.summary}`}
      >
        <span>{summary}</span>
        <CaretDown aria-hidden="true" size={18} weight="bold" className="shrink-0 transition-transform group-open:rotate-180 text-primary" />
      </summary>
      <div className={`text-base leading-relaxed text-text/90 ${cls.body}`}>{children}</div>
    </details>
  );
}
