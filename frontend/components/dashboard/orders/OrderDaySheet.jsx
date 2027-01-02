// @ts-check
"use client";

/**
 * Module:   OrderDaySheet
 * Purpose:  One order day on one page, to pack from and to drive with: what
 *           to pack (the day's confirmed counts), the pickups by place, and
 *           the deliveries in driving order. Prints on its own.
 * Does NOT: read anything (the page passes the day's groups and pack lines)
 *           or change an order. A place heading shows only when the day has more
 *           than one place, so a business with one place sees one plain list.
 * Related:  OrderDayRow.jsx (one order), lib/order-day.js (the groups),
 *           lib/daily-stock-owner.js (prepRows), app/[locale]/producer/dashboard/orders/day/
 * History:  MEH-4201 (creation; delivery days stage 3b)
 */

import { useTranslations } from "next-intl";

import Link from "@/components/ui/Link";
import Box from "@/components/ui/Box";
import Heading from "@/components/ui/Heading";
import ListLoadError from "@/components/ui/ListLoadError";
import { orderLineName } from "@/lib/product-variants";
import { addOnsText } from "@/lib/daily-stock-owner"; // MEH-4572
import { isolate } from "@/lib/bidi";
import { placeOnce } from "@/lib/pickup-point-name"; // MEH-4467
import useWeighedLine from "@/lib/use-weighed-line"; // MEH-3962
import OrderDayRow, { PrintCheckbox } from "./OrderDayRow";
import PrepToolLines, { hasToolLines } from "./PrepToolLines"; // MEH-4462

/** MEH-4299: section headings in brand green over a light rule, on screen and paper.
 *  `!` because Heading's own `text-text` is emitted later in the CSS. */
const SECTION_HEADING = "font-bold text-lg border-b border-primary/30 pb-1 print:break-after-avoid";

/** @param {{ lines: any[] | null, tools: any, failed: boolean, onRetry: () => void }} props  tools: the prep day (group_buys, bags) */
function PackList({ lines, tools, failed, onRetry }) {
  const t = useTranslations("dashboard.producer.orders");
  const weighed = useWeighedLine();
  // The day's own lines, confirmed only. Not prepRows: its «all kinds» sum row
  // would read as more to pack next to the sizes it sums.
  const rows = (lines ?? []).filter((line) => line.confirmed > 0);
  const withTools = hasToolLines({ day: tools });
  if (!failed && rows.length === 0 && !withTools) return null;
  return (
    <section className="space-y-2 break-inside-avoid" aria-labelledby="order-day-pack" data-testid="order-day-pack">
      <Heading level={2} variant="sans" id="order-day-pack" className={SECTION_HEADING}>{t("day.pack")}</Heading>
      {failed ? (
        <ListLoadError inline message={t("prep.load_error")} onRetry={onRetry} testId="order-day-pack-error" />
      ) : (
        <ul className="text-sm print:text-base space-y-1.5">
          {rows.map((line) => (
            <li key={line.packKey ?? `${line.product_id}-${line.variant_id}-${line.name}`} className="flex items-center gap-2" data-testid="order-day-pack-line">
              <PrintCheckbox />
              <span>
                {weighed({ price_unit: line.price_unit, qty: line.confirmed, name: isolate(orderLineName(line)) }) ?? t("prep.line", { count: line.confirmed, name: isolate(orderLineName(line)) })}
                {/* MEH-4572: the confirmed units' add-ons, to pack. */}
                {addOnsText(line, "confirmed") && (
                  <span className="block text-xs text-fg-muted print:text-sm" data-testid="order-day-pack-add-ons">{addOnsText(line, "confirmed")}</span>
                )}
              </span>
            </li>
          ))}
          {/* MEH-4462: the day's group buys and surprise bags, to pack too. */}
          {withTools && <PrepToolLines day={tools} lead={() => <PrintCheckbox />} itemClassName="flex flex-wrap items-center gap-2" />}
        </ul>
      )}
    </section>
  );
}

/** @param {{ id: string, title: string, groups: { label: string, orders: any[] }[], onlyHref?: ((label: string) => string) | null }} props  onlyHref: MEH-4232, the link to one place's own list */
function PlaceSection({ id, title, groups, onlyHref = null }) {
  const t = useTranslations("dashboard.producer.orders.day");
  if (groups.length === 0) return null;
  // One place (one pickup point or one zone) is one plain list, even with a name.
  const named = groups.length > 1;
  return (
    <section className="space-y-2" aria-labelledby={id} data-testid={id}>
      <Heading level={2} variant="sans" id={id} className={SECTION_HEADING}>{title}</Heading>
      {groups.map((group, index) => (
        <Box tone="white" corner="card" key={index} className="px-4" data-testid="order-day-group">
          {named && group.label && (
            <Heading level={3} variant="sans" className="pt-3 font-semibold text-base text-text">
              {t("group", { label: isolate(placeOnce(group.label)), count: group.orders.length })}
            </Heading>
          )}
          {onlyHref && (
            <Link href={onlyHref(group.label)} className="inline-flex items-center min-h-touch text-sm font-semibold print:hidden" data-testid="order-day-only-link">
              {t("only_group", { label: isolate(placeOnce(group.label) || title) })}
            </Link>
          )}
          <ul className="divide-y divide-border">
            {group.orders.map((order) => <OrderDayRow key={order.id} order={order} />)}
          </ul>
        </Box>
      ))}
    </section>
  );
}

/**
 * @param {{
 *   groups: { pickups: { label: string, orders: any[] }[], deliveries: { label: string, orders: any[] }[] },
 *   packLines: any[] | null, packFailed: boolean, onPackRetry: () => void, packTools?: any,
 *   pointHref?: ((label: string) => string) | null, zoneHref?: ((label: string) => string) | null,
 * }} props  packTools: the prep day's group buys and bags (MEH-4462);
 *   pointHref / zoneHref: a place's own-list link, null when the day has one place (MEH-4232)
 */
export default function OrderDaySheet({ groups, packLines, packFailed, onPackRetry, packTools = null, pointHref = null, zoneHref = null }) {
  const t = useTranslations("dashboard.producer.orders.day");
  return (
    <div className="space-y-6" data-testid="order-day-sheet">
      <PackList lines={packLines} tools={packTools} failed={packFailed} onRetry={onPackRetry} />
      <PlaceSection id="order-day-pickups" title={t("pickups")} groups={groups.pickups} onlyHref={pointHref} />
      <PlaceSection id="order-day-deliveries" title={t("deliveries")} groups={groups.deliveries} onlyHref={zoneHref} />
    </div>
  );
}
