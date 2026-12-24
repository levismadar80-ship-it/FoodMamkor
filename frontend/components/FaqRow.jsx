// @ts-check
/**
 * Module:   FaqRow
 * Purpose:  One question that opens to its answer: a native <details>, so it
 *           works before the page's script loads and the browser's own find
 *           opens it.
 * Does NOT: hold copy or JSON-LD; one-open-at-a-time.
 * Related:  components/HubFaq.jsx (the hub FAQs) ·
 *           app/[locale]/help/HelpClient.jsx (the help page) · the question
 *           lists of /about/for-businesses, /join/orders and /join/pricing.
 *           A row that is not a question: ui/DisclosureRow.
 * History:  Refs MEH-4467 — lifted from HubFaq for its second reader, /help;
 *           then every question list, which drew the row in five looks.
 */
import { CaretDown } from "@phosphor-icons/react/ssr";

/** @param {{ question: string, open?: boolean, children: import("react").ReactNode, extra?: import("react").ReactNode, asHeading?: boolean, testId?: string }} props
 *  `extra`: a link under the answer. `asHeading`: the question is an h3, for a
 *  page whose sections are h2, so a screen reader can jump between questions. */
export default function FaqRow({ question, open = false, children, extra = null, asHeading = false, testId }) {
  const Question = asHeading ? "h3" : "span";
  return (
    <details open={open} data-testid={testId} className="group rounded-lg border border-border bg-surface">
      <summary className="cursor-pointer list-none flex items-start justify-between gap-4 px-4 py-3 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg">
        <Question>{question}</Question>
        <CaretDown aria-hidden="true" size={18} weight="bold" className="shrink-0 mt-1 transition-transform group-open:rotate-180 text-primary" />
      </summary>
      <div className="px-4 pb-4 pt-1 text-base leading-relaxed text-text/90">{children}</div>
      {extra ? <div className="px-4 pb-4 -mt-2">{extra}</div> : null}
    </details>
  );
}
