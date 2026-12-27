// @ts-check
/**
 * Module:   join/ToolGuideLink
 * Purpose:  the one look of a help link on a dashboard screen: a guide
 *           («איך זה עובד») or «איך זה נראה ללקוחות» (MEH-4821). A plain text
 *           link, not a second button (MEH-4467). On a tool's screen it sits
 *           in the row under the heading; in a card, under the text it explains.
 * Does NOT: hold the label — the caller passes the text, with an icon if
 *           the links in its row have one.
 * History:  MEH-4316 (creation, 2026-12-04).
 */
import Link from "@/components/ui/Link";

/** @param {{ href: string, label: import("react").ReactNode, testId: string, className?: string }} props */
export default function ToolGuideLink({ href, label, testId, className = "" }) {
  return (
    <Link
      href={href}
      data-testid={testId}
      className={`inline-flex items-center min-h-touch text-sm font-medium ${className}`}
    >
      {label}
    </Link>
  );
}
