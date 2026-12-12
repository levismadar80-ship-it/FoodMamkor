// @ts-check

/**
 * Module:   InsightLine
 * Purpose:  The one-line stat shape on the insights page: an icon and a
 *           sentence. Callers decide whether to render it (hidden at 0).
 * Related:  components/producer/GroupBuyJoinsLine.jsx (caller). ShareVisitsLine
 *           was the other; MEH-4609 folded it into TrafficSourcesCard.
 */

/** @param {{ icon: import("react").ElementType, testId: string, children: import("react").ReactNode }} props */
export default function InsightLine({ icon: Icon, testId, children }) {
  return (
    <p data-testid={testId} className="flex items-center gap-2 text-sm text-text">
      <Icon size={18} aria-hidden="true" className="text-primary shrink-0" />
      {children}
    </p>
  );
}
