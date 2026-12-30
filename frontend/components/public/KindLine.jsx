// @ts-check
/**
 * Module:   KindLine
 * Purpose:  The small line above a page's title that says what kind of thing
 *           it is («שוק», «סדנת אפייה», «שקית הפתעה»): an icon and plain text,
 *           a link to more of its kind when there is a list. No tinted pill
 *           around it (Sapir 30/12, docs/DESIGN.md «Do's and Don'ts»).
 * Does NOT: translate or pick the kind; the page passes it.
 * Related:  EventDetailClient.jsx · ExperienceDetailClient.jsx · RescueOfferPage.jsx
 * History:  30/12 (creation, MEH-4467)
 */

import { Link } from "@/i18n/navigation";

const LOOK = "inline-flex items-center gap-1 text-sm font-semibold text-primary";

/** @param {{ Icon: any, href?: string, className?: string, children: import("react").ReactNode, "data-testid"?: string }} props */
export default function KindLine({ Icon, href, className = "", children, "data-testid": testId }) {
  const icon = <Icon size={14} weight="bold" aria-hidden="true" />;
  if (!href) return <p className={`${LOOK} ${className}`} data-testid={testId}>{icon}{children}</p>;
  return (
    <Link href={href} data-testid={testId} className={`tap-area w-fit hover:underline rounded-sm focus-ring ${LOOK} ${className}`}>
      {icon}
      {children}
    </Link>
  );
}
