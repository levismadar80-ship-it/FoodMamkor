// @ts-check
/**
 * Module:   join/ToolGuideLink
 * Purpose:  «איך זה עובד» on a tool's dashboard screen, opening that tool's
 *           explainer page under /join (group buys today). A plain text link
 *           in the row under the heading, beside «מה זה?» (MEH-4821), not a
 *           second button (MEH-4467).
 * Does NOT: hold the label — the caller passes `join.guide_link`.
 * History:  MEH-4316 (creation, 2026-12-04).
 */
import Link from "@/components/ui/Link";

/** @param {{ href: string, label: string, testId: string, className?: string }} props */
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
