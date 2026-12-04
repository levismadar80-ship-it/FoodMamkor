// @ts-check
import { Question } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";

/**
 * Module:   join/ToolGuideLink
 * Purpose:  «איך זה עובד» on a tool's dashboard screen, opening that tool's
 *           explainer page under /join (MEH-4316: surprise bags, group buys).
 *           The outlined pill of the orders tab's own link, so the three
 *           screens look alike.
 * Does NOT: hold the label — the caller passes `join.guide_link`.
 * History:  MEH-4316 (creation, 2026-12-04).
 */

/** @param {{ href: string, label: string, testId: string, className?: string }} props */
export default function ToolGuideLink({ href, label, testId, className = "" }) {
  return (
    <Link
      href={href}
      data-testid={testId}
      className={`inline-flex items-center gap-1.5 min-h-touch px-3 rounded-full text-sm font-medium bg-transparent hover:bg-primary/5 text-action-primary border border-action-primary transition-colors focus-ring ${className}`}
    >
      <Question size={16} aria-hidden="true" />
      {label}
    </Link>
  );
}
