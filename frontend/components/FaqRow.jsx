// @ts-check
/**
 * Module:   FaqRow
 * Purpose:  One question that opens to its answer: a native <details>, so it
 *           works before the page's script loads and the browser's own find
 *           opens it.
 * Does NOT: hold copy or JSON-LD; one-open-at-a-time.
 * Related:  components/HubFaq.jsx (the hub FAQs) ·
 *           app/[locale]/help/HelpClient.jsx (the help page).
 * History:  Refs MEH-4467 — lifted from HubFaq for its second reader, /help.
 */
import { CaretDown } from "@phosphor-icons/react/ssr";

/** @param {{ question: string, open?: boolean, children: import("react").ReactNode, extra?: import("react").ReactNode }} props
 *  `extra`: a link under the answer. */
export default function FaqRow({ question, open = false, children, extra = null }) {
  return (
    <details open={open} className="group rounded-lg border border-border bg-surface">
      <summary className="cursor-pointer list-none flex items-start justify-between gap-4 px-4 py-3 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg">
        <span className="max-w-read">{question}</span>
        <CaretDown aria-hidden="true" size={18} weight="bold" className="shrink-0 mt-1 transition-transform group-open:rotate-180 text-primary" />
      </summary>
      <p className="box-content max-w-read px-4 pb-4 pt-1 text-base leading-relaxed text-text/90">{children}</p>
      {extra ? <div className="px-4 pb-4 -mt-2">{extra}</div> : null}
    </details>
  );
}
