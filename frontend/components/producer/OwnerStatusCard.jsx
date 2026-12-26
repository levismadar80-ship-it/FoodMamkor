// @ts-check
/**
 * Module:   OwnerStatusCard
 * Purpose:  The one look of a business that is not live and waits for its
 *           owner: changes asked for, not approved, or paused by the team.
 *           An icon and a title, what it is about, then the buttons in one
 *           width (ActionRow), and under them a quieter way on, if any.
 * Does NOT: decide which status shows or what its buttons do (its callers do).
 * Related:  ChangesRequestedBanner.jsx · RejectedBanner.jsx · the paused
 *           notice in producer/dashboard/page.js
 * History:  MEH-4467 (24/12): the three had three colours and three button
 *           styles.
 */

import ActionRow from "@/components/ui/ActionRow";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";

/** @type {Record<string, string>} */
const ICON_TONE = { action: "text-accent", danger: "text-danger-700", paused: "text-warning-700" };

/**
 * @param {{
 *   icon: any, tone: "action" | "danger" | "paused", title: string,
 *   children?: import("react").ReactNode, actions?: import("react").ReactNode,
 *   footer?: import("react").ReactNode,
 *   [rest: string]: any,
 * }} props
 */
export default function OwnerStatusCard({ icon: Icon, tone, title, children, actions, footer, ...rest }) {
  return (
    <Card as="section" className="text-text" {...rest}>
      <Heading level={2} size={3} variant="sans" className="flex items-start gap-2">
        <Icon size={20} weight="fill" aria-hidden="true" className={`mt-1 shrink-0 ${ICON_TONE[tone]}`} />
        <span className="min-w-0">{title}</span>
      </Heading>
      <div className="mt-2 space-y-2 text-base">{children}</div>
      {actions && <ActionRow className="mt-4">{actions}</ActionRow>}
      {footer && <div className="mt-2">{footer}</div>}
    </Card>
  );
}
