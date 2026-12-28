// @ts-check
/**
 * Module:   MoreDetails
 * Purpose:  Detail one tap away on the business pages (/join, /join/tools,
 *           /join/pricing): a green text row with a caret that opens what is
 *           under it. Native <details>, so the keyboard, a screen reader and a
 *           reader without JavaScript get it for free, and the closed text is
 *           in the page's HTML.
 * Does NOT: look like a card. A question in a list of questions is the bordered
 *           row each page draws itself (join/page.js `FaqRow`, HubFaq.jsx).
 * Related:  app/[locale]/join/page.js · app/[locale]/join/pricing/page.js ·
 *           components/join/JoinCompare.jsx · components/join/JoinFeatures.jsx
 * History:  MEH-4024 (creation, 23/12/2026, moved out of join/pricing/page.js,
 *           Sapir chose the shorter join pages from a mockup).
 */
import { CaretDown } from "@phosphor-icons/react/ssr";

/**
 * @param {{ label: string, children: import("react").ReactNode, testId: string, className?: string, bodyClassName?: string, center?: boolean }} props
 */
export default function MoreDetails({ label, children, testId, className = "", bodyClassName = "", center = false }) {
  return (
    <details className={`group ${className}`.trim()} data-testid={testId}>
      <summary
        className={`flex min-h-11 cursor-pointer list-none items-center gap-2 rounded font-medium text-primary-dark underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${center ? "justify-center" : ""}`.trim()}
      >
        {label}
        <CaretDown
          aria-hidden="true"
          size={16}
          weight="bold"
          className="shrink-0 transition-transform motion-reduce:transition-none group-open:rotate-180"
        />
      </summary>
      <div className={bodyClassName || undefined}>{children}</div>
    </details>
  );
}
