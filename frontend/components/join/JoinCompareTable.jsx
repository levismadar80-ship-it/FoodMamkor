// @ts-check
/**
 * Module:   JoinCompareTable
 * Purpose:  The comparison on its own page (/join/instagram) as one table:
 *           the two column names are said once, at the head, and the Mehamakor
 *           column is one white block that runs through every row. On a phone
 *           the two columns stay side by side and each row's topic sits over
 *           the Instagram side.
 * Touches:  nothing: a static server component.
 * Does NOT: own the rows or their words (JoinCompare.jsx, join.compare.*), or
 *           draw the short blocks on /join and /join/tools (JoinCompare.jsx).
 *           Does not mark the Instagram side as wrong: it carries no cross.
 * Related:  components/join/JoinCompare.jsx (renders this for `page`).
 * History:  MEH-4574 (creation, 24/12/2026).
 *
 * ARIA table roles on divs, not a <table>: each row is a grid whose shape
 * changes at `sm`, and a <tr> laid out as a grid loses its row semantics in
 * some browsers.
 */
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react/ssr";
import SeedMark from "@/components/brand/SeedMark";
import SectionHeading from "@/components/ui/SectionHeading";

const HEADING_ID = "join-compare-heading";
// Phone: two equal columns. From sm: topic · Instagram · Mehamakor as 2:3:3,
// so the highlighted block behind the last column is 3/8 of the width.
const ROW = "grid grid-cols-2 sm:grid-cols-[2fr_3fr_3fr]";
const BLOCK = "pointer-events-none absolute -inset-y-2 end-0 w-1/2 sm:w-[37.5%] rounded-lg border border-primary/30 bg-surface-card";
const CELL = "px-3 sm:px-5";

/** @param {{ rows: string[] }} props */
export default function JoinCompareTable({ rows }) {
  const t = useTranslations("join.compare");
  return (
    <section className="mx-auto max-w-4xl" data-testid="join-compare">
      <SectionHeading id={HEADING_ID} className="mb-8 text-center leading-tight text-balance sm:mb-10">
        {t("heading")}
      </SectionHeading>
      <div role="table" aria-labelledby={HEADING_ID} className="relative my-2">
        <div aria-hidden="true" className={BLOCK} />
        <div role="rowgroup" className="relative">
          <div role="row" className={`${ROW} items-end`}>
            <span role="cell" className="max-sm:hidden" />
            <div role="columnheader" className={`${CELL} pb-3 pt-3 text-sm font-semibold text-fg-muted sm:text-base`}>
              {t("col_social")}
            </div>
            <div role="columnheader" className={`${CELL} flex items-center gap-2 pb-3 pt-3 text-sm font-bold text-primary sm:text-base`}>
              <SeedMark size={20} className="shrink-0 max-sm:hidden" />
              <span>{t("col_page")}</span>
            </div>
          </div>
        </div>
        <div role="rowgroup" className="relative">
          {rows.map((key) => (
            <div key={key} role="row" className={`${ROW} border-t border-border py-4 sm:items-start sm:py-5`} data-testid="join-compare-row">
              <div role="rowheader" className={`${CELL} mb-1.5 font-semibold leading-snug text-text sm:mb-0 sm:text-lg`}>
                {t(`rows.${key}.topic`)}
              </div>
              <p role="cell" className={`${CELL} col-start-1 text-sm leading-relaxed text-fg-muted sm:col-start-auto sm:text-base`}>
                {t(`rows.${key}.social`)}
              </p>
              <p role="cell" className={`${CELL} col-start-2 row-span-2 row-start-1 flex items-start gap-1.5 text-sm font-medium leading-relaxed text-text sm:col-start-auto sm:row-span-1 sm:row-start-auto sm:gap-2 sm:text-base`}>
                <Check size={18} weight="bold" className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                <span>{t(`rows.${key}.page`)}</span>
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
