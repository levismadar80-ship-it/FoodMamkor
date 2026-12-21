// @ts-check
/**
 * Module:   JoinCompare
 * Purpose:  On /join, a short side-by-side of what a business has today
 *           (an Instagram page or a WhatsApp group) and what a page on
 *           Mehamakor adds, row by row, so the «I already have Instagram»
 *           objection is answered before it is asked (QuickFood's «לא
 *           WordPress. לא Shopify.» block, review of 21/12/2026).
 * Touches:  nothing — a static server component.
 * Does NOT: run Instagram or WhatsApp down: the last line says the page's
 *           button leads to her own WhatsApp. Every Mehamakor row names
 *           something the site does today; ROWS says where in the code.
 * Related:  app/[locale]/join/page.js · components/join/JoinBenefits.jsx
 * History:  MEH-4574 (creation, 21/12/2026).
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

export default function JoinCompare() {
  // Sync on purpose, like JoinBenefits: renders from the server page and stays testable in jsdom.
  const t = useTranslations("join.compare");
  return (
    <section className="mb-14 sm:mb-20" data-testid="join-compare">
      <p className="text-sm font-medium text-fg-muted text-center mb-2">{t("eyebrow")}</p>
      <SectionHeading className="text-center mb-8">{t("heading")}</SectionHeading>
      <div className="grid grid-cols-2 gap-3 px-1 pb-2 text-sm font-semibold" aria-hidden="true">
        <span className="text-fg-muted">{t("col_social")}</span>
        <span className="text-primary">{t("col_page")}</span>
      </div>
      <ul className="flex flex-col gap-3">
        {COMPARE_ROWS.map((key) => (
          <li key={key} className="rounded-md border border-border bg-surface-card px-4 py-3" data-testid="join-compare-row">
            <p className="font-medium text-text mb-2">{t(`rows.${key}.topic`)}</p>
            <div className="grid grid-cols-2 gap-3 text-sm leading-relaxed">
              <p className="text-fg-muted">
                <span className="sr-only">{t("col_social")}: </span>
                {t(`rows.${key}.social`)}
              </p>
              <p className="flex items-start gap-1.5 text-text">
                <Check size={16} weight="bold" className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  <span className="sr-only">{t("col_page")}: </span>
                  {t(`rows.${key}.page`)}
                </span>
              </p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-center text-text/85 leading-relaxed" data-testid="join-compare-note">{t("note")}</p>
    </section>
  );
}
