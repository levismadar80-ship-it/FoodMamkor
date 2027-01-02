// @ts-check
/**
 * Module:   JoinFaqRow
 * Purpose:  One closed question of the FAQ list on /join.
 * Touches:  nothing: a native <details>.
 * Does NOT: own any words, or the FAQ on /about/for-businesses.
 * Related:  app/[locale]/join/page.js · components/FaqRow.jsx (/join/compare uses that one)
 * History:  MEH-4574 (moved here from join/page.js, 24/12/2026).
 */
import Heading from "@/components/ui/Heading";
import DisclosureRow from "@/components/ui/DisclosureRow";

/**
 * One closed row of the FAQ list. Native <details>: keyboard, screen reader and
 * no-JS for free. REUSES: app/[locale]/about/for-businesses/page.js:183
 * @param {{ title: string, testId: string, open?: boolean, children: import("react").ReactNode }} props
 */
export default function JoinFaqRow({ title, testId, open = false, children }) {
  return (
    <DisclosureRow look="box" testId={testId} defaultOpen={open} label={<Heading level={3} size={3}>{title}</Heading>}>
      <div className="px-4 pb-4">{children}</div>
    </DisclosureRow>
  );
}
