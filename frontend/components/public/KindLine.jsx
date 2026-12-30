// @ts-check
/**
 * Module:   KindLine
 * Purpose:  The small label above a page's title that says what kind of thing
 *           it is («שוק», «סדנת אפייה», «סל הפתעה»): an icon and a word. A link
 *           to more of its kind looks like the chips of the list it opens; a
 *           word that leads nowhere is light green (ui/Badge, Sapir 30/12).
 * Does NOT: translate or pick the kind; the page passes it.
 * Related:  EventDetailClient.jsx · ExperienceDetailClient.jsx · RescueOfferPage.jsx
 * History:  30/12 (creation, MEH-4467)
 */

import Badge from "@/components/ui/Badge";
import { Link } from "@/i18n/navigation";

/** @param {{ Icon: any, href?: string, className?: string, children: import("react").ReactNode, "data-testid"?: string }} props */
export default function KindLine({ Icon, href, className = "", children, "data-testid": testId }) {
  const label = (
    <Badge variant={href ? "press" : "soft"} size="text">
      <Icon size={14} weight="bold" aria-hidden="true" className="text-primary" />
      {children}
    </Badge>
  );
  if (!href) return <p className={`flex w-fit ${className}`} data-testid={testId}>{label}</p>;
  return (
    <Link href={href} data-testid={testId} className={`tap-area flex w-fit rounded-full focus-ring ${className}`}>
      {label}
    </Link>
  );
}
