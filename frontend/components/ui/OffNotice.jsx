// @ts-check
/**
 * Module:   OffNotice
 * Purpose:  The one line that says an event, a workshop or a group buy is
 *           cancelled or already over, under the page's title. The page stays
 *           up for old links, so it also carries the way on: `next` (what the
 *           owner has instead) or a link to the owner's page.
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
 * @param {{ children: import("react").ReactNode, href?: string | null, linkLabel?: string, next?: import("react").ReactNode, "data-testid"?: string }} props
 *   next   a row of its own under the line, edge to edge
 *   href   shown only when there is no `next`
 */
export default function OffNotice({ children, href = null, linkLabel, next = null, "data-testid": testId }) {
  return (
    // bg-border: the darkest quiet surface we have, so the box does not read
    // as one more white or cream card.
    <div className="mt-5 rounded-md bg-border overflow-hidden text-start text-text" data-testid={testId}>
      <p className={`px-4 pt-3 font-medium ${next || (href && linkLabel) ? "" : "pb-3"}`}>{uiNames(children)}</p>
      {next ? (
        <div className="mt-3 bg-surface">{next}</div>
      ) : href && linkLabel ? (
        <Link
          href={href}
          data-testid="off-notice-link"
          className="mx-4 mb-1 inline-flex items-center min-h-touch font-semibold text-primary-dark underline underline-offset-4 rounded focus-ring"
        >
          {linkLabel}
        </Link>
      ) : null}
    </div>
  );
}
