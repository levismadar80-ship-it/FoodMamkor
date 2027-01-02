// @ts-check
/**
 * Module:   FaqRow
 * Purpose:  FaqList is a list of questions: one box, a thin line between the
 *           questions. FaqRow is one question that opens to its answer: a
 *           native <details>, so it works before the page's script loads and
 *           the browser's own find opens it.
 * Does NOT: hold copy or JSON-LD; one-open-at-a-time.
 * Related:  components/HubFaq.jsx (the hub FAQs) ·
 *           app/[locale]/help/HelpClient.jsx (the help page) · the question
 *           lists of /about/for-businesses, /join/orders and /join/pricing.
 *           A row that is not a question: ui/DisclosureRow.
 * History:  Refs MEH-4467 — lifted from HubFaq for its second reader, /help;
 *           then every question list, which drew the row in five looks.
 */
import { CaretDown } from "@phosphor-icons/react/ssr";
import { uiNames } from "@/components/ui/UiNames";
import { surfaceLook } from "@/components/ui/surface-look";

/** The shape of a question's row. Exported for a row of the same list that
 * is not a question: a link, «עוד שאלות» (WhatsAppQuestionChips). */
export const FAQ_ROW =
  "flex items-start justify-between gap-4 px-4 py-3 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";

/** The box around the questions. Every FaqRow stands in one. Not clipped, so a
 * tooltip inside an answer can open past its edge.
 * @param {{ children: import("react").ReactNode, as?: "div" | "ul" }} props
 *   `as="ul"`: the caller wraps each question in an <li>. */
export function FaqList({ children, as: Box = "div" }) {
  return <Box className={`${surfaceLook("white", "card")} divide-y divide-border`}>{children}</Box>;
}

/** @param {{ question: import("react").ReactNode, open?: boolean, children: import("react").ReactNode, extra?: import("react").ReactNode, asHeading?: boolean, testId?: string }} props
 *  `extra`: a link under the answer. `asHeading`: the question is an h3, for a
 *  page whose sections are h2, so a screen reader can jump between questions.
 *  `testId` names the row, `<testId>-toggle` the question, `<testId>-content` the answer. */
export default function FaqRow({ question, open = false, children, extra = null, asHeading = false, testId }) {
  const Question = asHeading ? "h3" : "span";
  return (
    <details open={open} data-testid={testId} className="group/faq">
      <summary data-testid={testId && `${testId}-toggle`} className={`cursor-pointer list-none text-text ${FAQ_ROW}`}>
        {/* An h3 takes the serif of the page's headings; a question reads the same with and without it. */}
        <Question className="max-w-read [font-family:inherit]">{question}</Question>
        <CaretDown aria-hidden="true" size={18} weight="bold" className="shrink-0 mt-1 transition-transform group-open/faq:rotate-180 text-primary" />
      </summary>
      <div data-testid={testId && `${testId}-content`} className="box-content max-w-read px-4 pb-4 pt-1 text-base leading-relaxed text-text/90">{uiNames(children)}</div>
      {extra ? <div className="px-4 pb-4 -mt-2">{extra}</div> : null}
    </details>
  );
}
