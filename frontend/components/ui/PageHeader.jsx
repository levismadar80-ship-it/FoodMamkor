// @ts-check
/**
 * PageHeader — the top of a working screen (MEH-4469).
 *
 * Module:   PageHeader
 * Purpose:  One skeleton for the top of every business-dashboard page: an
 *           optional back link, the page's h1 (PageTitle kind="tool"), one
 *           optional action beside it, an optional one-line description and
 *           optional extra links under it. Shopify's admin page header is the
 *           model: a title, at most one primary action, breadcrumbs when the
 *           page has a parent.
 * Does NOT: own any copy (every string comes from the caller), decide whether
 *           the action shows (the caller passes null to hide it, e.g. while a
 *           list is empty and its EmptyState carries the create button), or
 *           style the action (pass a Button / Link that already has its look).
 * States:   action absent → the title row keeps its min height so the h1 does
 *           not move when the action mounts (MEH-1655). description absent →
 *           no empty paragraph. links absent → nothing rendered.
 * Why:      on 08/12/2026 each dashboard page hand-wrote this block; the h1
 *           came in five sizes and the back link was missing on some pages.
 */
import BackLink from "./BackLink";
import PageTitle from "./PageTitle";
import { uiNames } from "@/components/ui/UiNames";
/**
 * @param {{
 *   back?: { href: string, label: import("react").ReactNode } | null,
 *   title: import("react").ReactNode,
 *   description?: import("react").ReactNode,
 *   action?: import("react").ReactNode,
 *   links?: import("react").ReactNode,
 *   className?: string,
 *   "data-testid"?: string,
 * }} props
 */
export default function PageHeader({ back = null, title, description, action, links, className = "", "data-testid": testId }) {
  return (
    <header className={`mb-6 ${className}`} data-testid={testId}>
      {back && <BackLink href={back.href} label={back.label} />}
      <div className="flex flex-wrap items-center justify-between gap-3 mt-1 min-h-touch">
        {/* At least as wide as its longest word: when that does not fit beside
            the action, the action goes under it. A fixed minimum cut words in
            half («worksh / ops», MEH-4467). */}
        <PageTitle kind="tool" className="flex-1 min-w-min max-w-full ![overflow-wrap:break-word]">{title}</PageTitle>
        {action ? <div className="shrink-0 max-w-full">{action}</div> : null}
      </div>
      {description ? <p className="mt-1 text-sm text-fg-muted">{uiNames(description)}</p> : null}
      {links ? <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">{links}</div> : null}
    </header>
  );
}
