// @ts-check
/**
 * Module:   OffNotice
 * Purpose:  The one line that says an event, a workshop or a group buy is
 *           cancelled or already over, before the facts of its card (TicketNotices). The page stays
 *           up for old links, so it also carries the way on: a link to
 *           what the owner has instead, or to the owner's page.
 * Does NOT: report a failed or a successful action (InlineMessage does), or
 *           decide what counts as over: that is the caller's.
 * Related:  app/[locale]/events/[id]/EventDetailClient.jsx ·
 *           app/[locale]/experiences/[id]/ExperienceDetailClient.jsx ·
 *           app/[locale]/group-buys/[id]/GroupBuyDetailClient.jsx
 * History:  24/12/2026 (creation): the three pages each drew their own box.
 */
import { Link } from "@/i18n/navigation";
import { uiNames } from "@/components/ui/UiNames";

/**
 * @param {{ children: import("react").ReactNode, href?: string | null, linkLabel?: string, "data-testid"?: string }} props
 */
export default function OffNotice({ children, href = null, linkLabel, "data-testid": testId }) {
  const linked = Boolean(href && linkLabel);
  return (
    // bg-border: the darkest quiet surface we have, so the box does not read
    // as one more white or cream card.
    <div className="rounded-md bg-border px-4 text-start text-text" data-testid={testId}>
      <p className={`pt-3 font-medium ${linked ? "" : "pb-3"}`}>{uiNames(children)}</p>
      {linked && (
        <Link
          href={href}
          data-testid="off-notice-link"
          className="mb-1 py-2 inline-flex items-center min-h-touch font-semibold text-primary-dark text-link rounded focus-ring"
        >
          {linkLabel}
        </Link>
      )}
    </div>
  );
}
