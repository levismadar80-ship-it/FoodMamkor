// @ts-check
/**
 * Module:   KindLine
 * Purpose:  The word under a page's title that says what kind of thing it is
 *           («שוק», «בישול ואפייה», «קבוצת רכישה»): an icon and a word, a link
 *           to more of its kind when there is a list of them.
 * Does NOT: translate or pick the kind; the page passes it.
 * Related:  components/business/EntityHead.jsx
 * History:  30/12 (creation, MEH-4467) · MEH-4821 (under the title, no pill)
 */

import { Link } from "@/i18n/navigation";

/** @param {{ Icon: any, href?: string, children: import("react").ReactNode, "data-testid"?: string }} props */
export default function KindLine({ Icon, href, children, "data-testid": testId }) {
  const label = (
    <span className="inline-flex items-center gap-1 font-medium text-text">
      <Icon size={16} aria-hidden="true" className={`shrink-0 ${href ? "text-primary" : "text-accent"}`} />
      {children}
    </span>
  );
  if (!href) return <span data-testid={testId}>{label}</span>;
  return <Link href={href} data-testid={testId} className="tap-area inline-flex rounded hover:text-primary focus-ring">{label}</Link>;
}
