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
 *           above, so this block adds no second copy of it. MEH-4024 (23/12):
 *           on /join it sits in a closed FAQ row; on /join/tools three rows are
 *           in view and the rest open with a tap. MEH-4574 (24/12): the comparison
 *           has a page of its own, /join/compare; the other places link to it.
 *           That page has its own rows and words (ui/ComparisonTable.jsx).
 */
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import MoreDetails from "@/components/join/MoreDetails";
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

/** The comparison's own page (MEH-4574). */
export const JOIN_COMPARE_PATH = "/join/compare";

/** How many rows are in view before «עוד N הבדלים». */
const OPEN_ROWS = 3;

/** The rows as a plain table: on a wide screen the topic, today, and with Mehamakor side by side. */
function CompareRows({ keys, t }) {
  return (
    <ul className="divide-y divide-border border-y border-border">
      {keys.map((key) => (
        <li key={key} className="grid gap-x-10 gap-y-3 py-5 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,1fr)]" data-testid="join-compare-row">
          <p className="text-lg font-semibold leading-snug text-text">{t(`rows.${key}.topic`)}</p>
          <div className="leading-relaxed text-fg-muted">
            <p className="text-sm font-semibold">{t("col_social")}</p>
            <p>{t(`rows.${key}.social`)}</p>
          </div>
          <div className="leading-relaxed text-text">
            <p className="text-sm font-semibold text-primary">{t("col_page")}</p>
            <p>{t(`rows.${key}.page`)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * @param {{ rows?: string[], embedded?: boolean }} props
 *   rows — which COMPARE_ROWS to show (all by default).
 *   embedded — inside a row that already carries the block's question (/join's
 *   FAQ): the heading is a plain line and every row is in view.
 */
export default function JoinCompare({ rows = COMPARE_ROWS, embedded = false } = {}) {
  // Sync on purpose, like JoinBenefits: renders from the server page and stays testable in jsdom.
  const t = useTranslations("join.compare");
  const shown = embedded ? rows : rows.slice(0, OPEN_ROWS);
  const more = rows.slice(shown.length);
  const list = (/** @type {string[]} */ keys) => (
    // Inside /join's accordion card the topics are split by lines, not boxed again (24/12).
    <ul className={embedded ? "divide-y divide-border" : "flex flex-col gap-3"}>
      {keys.map((key) => (
        <li key={key} className={embedded ? "py-4" : "rounded-md border border-border bg-surface-card px-4 py-3"} data-testid="join-compare-row">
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
  );
  const fullLink = (
    <p className="mt-2">
      <Link
        href={JOIN_COMPARE_PATH}
        data-testid="join-compare-full"
        className="tap-area rounded font-semibold text-primary underline underline-offset-4 focus-ring"
      >
        {t("full_link")}
      </Link>
    </p>
  );
  if (embedded) {
    return (
      <div data-testid="join-compare">
        <p className="mb-3 max-w-[31em] text-text/85 leading-relaxed">{t("heading")}</p>
        {list(shown)}
        <p className="mt-4 max-w-[31em] text-text/85 leading-relaxed" data-testid="join-compare-note">{t("note")}</p>
        {fullLink}
      </div>
    );
  }
  return (
    <section data-testid="join-compare">
      <SectionHeading className="mb-6 text-balance md:mb-8">{t("heading")}</SectionHeading>
      <CompareRows keys={shown} t={t} />
      {more.length > 0 && (
        <MoreDetails label={t("more_rows", { count: more.length })} testId="join-compare-more" className="mt-2">
          <CompareRows keys={more} t={t} />
        </MoreDetails>
      )}
      <p className="mt-6 max-w-[31em] leading-relaxed text-text/85" data-testid="join-compare-note">{t("note")}</p>
      {fullLink}
    </section>
  );
}
