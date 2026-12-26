// @ts-check
/**
 * DashboardPage — the page template of the business dashboard (MEH-4480).
 *
 * Module:   DashboardPage
 * Purpose:  One shell for every dashboard page, in five templates. Each
 *           template fixes the width; all share the padding, the PageHeader
 *           and the gap between sections. Shopify Polaris `Page` is the model
 *           (title, back action, one primary action, narrow / full width).
 *             list     — a list of things the business made (events, recipes, reviews): max-w-3xl
 *             form     — create or edit one thing: max-w-2xl (narrow, one column of fields)
 *             settings — a tool's settings, cards stacked: max-w-3xl
 *             day      — today's work, one column to scan (orders, surprise bags, group buys): max-w-3xl
 *             overview — a hub of cards or numbers side by side (insights, share kit): max-w-5xl
 *           The four Sapir approved on 08/12/2026 plus `overview`: the wide
 *           hub pages (home, tools, insights, share) fit none of the four.
 * Does NOT: own any copy, fetch data, or decide loading / empty states (the
 *           page renders those as children).
 * States:   header props absent → PageHeader handles each (see PageHeader.jsx).
 * Why:      on 08/12/2026 the dashboard pages used three widths and three
 *           paddings for the same kind of page.
 */
import PageHeader from "./PageHeader";

/** @type {Record<"list"|"form"|"settings"|"day"|"overview", string>} */
export const TEMPLATE_WIDTH = {
  list: "max-w-3xl",
  form: "max-w-2xl",
  settings: "max-w-3xl",
  day: "max-w-3xl",
  overview: "max-w-5xl",
};

/**
 * @param {{
 *   template: "list"|"form"|"settings"|"day"|"overview",
 *   title: import("react").ReactNode,
 *   back?: { href: string, label: import("react").ReactNode } | null,
 *   description?: import("react").ReactNode,
 *   action?: import("react").ReactNode,
 *   links?: import("react").ReactNode,
 *   headerTestId?: string,
 *   className?: string,
 *   children?: import("react").ReactNode,
 *   "data-testid"?: string,
 *   "data-menu-step"?: string,
 * }} props
 */
export default function DashboardPage({ template, title, back = null, description, action, links, headerTestId, className = "", children, "data-testid": testId, ...rest }) {
  const width = TEMPLATE_WIDTH[template] ?? TEMPLATE_WIDTH.list;
  return (
    <div className={`${width} mx-auto px-4 py-10 ${className}`} data-testid={testId} data-template={template} {...rest}>
      <PageHeader back={back} title={title} description={description} action={action} links={links} data-testid={headerTestId} />
      {children}
    </div>
  );
}
