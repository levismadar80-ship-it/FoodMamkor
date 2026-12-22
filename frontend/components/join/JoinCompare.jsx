// @ts-check
/**
 * Module:   JoinCompare
 * Purpose:  On /join, a short side-by-side of what a business has today
 *           (an Instagram page or a WhatsApp group) and what a page on
 *           Mehamakor adds, row by row, so the «I already have Instagram»
 *           objection is answered before it is asked (QuickFood's «לא
 *           WordPress. לא Shopify.» block, review of 21/12/2026).
 * Touches:  nothing — a static server component.
 * Does NOT: run Instagram or WhatsApp down: the last line says to put the
 *           page link in the Instagram bio. Every Mehamakor row names
 *           something the site does today; ROWS says where in the code.
 * Related:  app/[locale]/join/page.js · components/join/JoinBenefits.jsx
 * History:  MEH-4574 (creation, 21/12/2026). MEH-4619 (22/12, Sapir «לקצר
 *           ולאחד»): /join shows three rows; /join/tools shows all six. The
 *           link there is the benefits block's «לרשימת הכלים המלאה», right
 *           above, so this block adds no second copy of it.
 */
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react/ssr";
import SectionHeading from "@/components/ui/SectionHeading";

// Each row's Mehamakor side, and the code that makes it true:
// seen    — the map and the site search (app/[locale]/map, /producers?q=)
// prices  — the product list on the business page (ProductsSection, product prices)
// hours   — hours, address and delivery areas on the page (lib/hours.js, delivery areas)
// orders  — site orders with pickup and delivery times (business feature product_orders)
// reviews — customer reviews on the page (reviews router)
// open    — a public page: no app and no sign-up to read it
export const COMPARE_ROWS = ["seen", "prices", "hours", "orders", "reviews", "open"];
// The rows /join keeps (Sapir 22/12: the page was 9.4 phone screens). The
// rest are one tap away on /join/tools.
export const SHORT_ROWS = ["seen", "prices", "orders"];

/** @param {{ rows?: string[] }} props rows — which COMPARE_ROWS to show (all by default). */
export default function JoinCompare({ rows = COMPARE_ROWS } = {}) {
  // Sync on purpose, like JoinBenefits: renders from the server page and stays testable in jsdom.
  const t = useTranslations("join.compare");
  return (
    <section className="mb-14 sm:mb-20" data-testid="join-compare">
      <p className="text-sm font-medium text-fg-muted text-center mb-2">{t("eyebrow")}</p>
      <SectionHeading className="text-center mb-8">{t("heading")}</SectionHeading>
      <ul className="flex flex-col gap-3">
        {rows.map((key) => (
          <li key={key} className="rounded-md border border-border bg-surface-card px-4 py-3" data-testid="join-compare-row">
            <p className="font-medium text-text mb-2">{t(`rows.${key}.topic`)}</p>
            <div className="grid grid-cols-2 gap-3 text-sm leading-relaxed">
              <div className="text-fg-muted">
                {/* Each cell names its side: a header over the list scrolls away after row 1 (review 21/12). */}
                <p className="text-xs font-semibold mb-0.5">{t("col_social")}</p>
                <p>{t(`rows.${key}.social`)}</p>
              </div>
              <div className="text-text">
                <p className="text-xs font-semibold text-primary mb-0.5">{t("col_page")}</p>
                <p className="flex items-start gap-1.5">
                  <Check size={16} weight="bold" className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>{t(`rows.${key}.page`)}</span>
                </p>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-center text-text/85 leading-relaxed" data-testid="join-compare-note">{t("note")}</p>
    </section>
  );
}
