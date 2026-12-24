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
 *           has a page of its own, /join/instagram; the other places link to it.
 *           There it is drawn as one table (JoinCompareTable.jsx, design pass 24/12).
 */
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import JoinCompareTable from "@/components/join/JoinCompareTable";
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
export const JOIN_INSTAGRAM_PATH = "/join/instagram";
// Its rows. `open` compares only a WhatsApp group: a public Instagram profile is
// also open to anyone, so a page that weighs both leaves the row out (cold read, 24/12).
export const PAGE_ROWS = COMPARE_ROWS.filter((key) => key !== "open");

/** How many rows are in view before «עוד N הבדלים». */
const OPEN_ROWS = 3;

/**
 * @param {{ rows?: string[], embedded?: boolean, page?: boolean }} props
 *   rows — which COMPARE_ROWS to show (all by default).
 *   embedded — inside a row that already carries the block's question (/join's
 *   FAQ): the heading is a plain line and every row is in view.
 *   page — on /join/instagram: every row in view as one table
 *   (JoinCompareTable), no eyebrow (the h1 asks it), no note (the page's own
 *   steps say it) and no link to itself.
 */
export default function JoinCompare({ rows = COMPARE_ROWS, embedded = false, page = false } = {}) {
  // Sync on purpose, like JoinBenefits: renders from the server page and stays testable in jsdom.
  const t = useTranslations("join.compare");
  if (page) return <JoinCompareTable rows={rows} />;
  const shown = embedded ? rows : rows.slice(0, OPEN_ROWS);
  const more = rows.slice(shown.length);
  const list = (/** @type {string[]} */ keys) => (
    <ul className="flex flex-col gap-3">
      {keys.map((key) => (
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
  );
  const fullLink = (
    <p className="mt-2">
      <Link
        href={JOIN_INSTAGRAM_PATH}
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
        <p className="mb-3 text-text/85 leading-relaxed">{t("heading")}</p>
        {list(shown)}
        <p className="mt-4 text-text/85 leading-relaxed" data-testid="join-compare-note">{t("note")}</p>
        {fullLink}
      </div>
    );
  }
  return (
    <section className="mb-10 sm:mb-20" data-testid="join-compare">
      <p className="text-sm font-medium text-fg-muted text-center mb-2">{t("eyebrow")}</p>
      <SectionHeading className="text-center mb-8">
        {t("heading")}
      </SectionHeading>
      {list(shown)}
      {more.length > 0 && (
        <MoreDetails label={t("more_rows", { count: more.length })} testId="join-compare-more" className="mt-2" center>
          {list(more)}
        </MoreDetails>
      )}
      <div className="text-center">
        <p className="mt-3 text-text/85 leading-relaxed" data-testid="join-compare-note">{t("note")}</p>
        {fullLink}
      </div>
    </section>
  );
}
