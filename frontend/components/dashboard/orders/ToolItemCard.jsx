// @ts-check
"use client";

/**
 * Module:   ToolItemCard
 * Purpose:  A group buy or a surprise-bag offer as a card on the «היום» and
 *           «הסתיימו» lists of the orders tab (MEH-4464): what it is, how many,
 *           its status, and a link to its own screen, where it is handed over.
 * Touches:  nothing — OrdersBoard passes the item (lib/owner-tool-items.js).
 * Does NOT: show a buyer (MEH-1651). For the owner it shows no code and
 *           hands nothing over: the codes and «נמסר» stay on each tool's
 *           screen. For order staff (`handOver`, MEH-4461), who cannot open
 *           those screens, it shows the codes with «נמסר» only.
 * Related:  OrderCard.jsx (the site order's card, same shell),
 *           lib/owner-tool-items.js
 */

import { useLocale, useTranslations } from "next-intl";

import Badge from "@/components/ui/Badge";
import Card from "@/components/ui/Card";
import { Link } from "@/i18n/navigation";
import { isolate } from "@/lib/bidi";
import { dayLabel, hhmm } from "@/lib/product-orders";
import { RESCUE_PATH, groupBuyHref } from "@/lib/owner-tool-items";
import GroupBuyPickupList from "@/components/group-buy/GroupBuyPickupList";  // MEH-4461
import BagCodesList from "./BagCodesList";  // MEH-4461

/** @param {{ gb: any, ended: boolean, at: string | null }} props  at: the pickup start (an ISO instant) */
function GroupBuyBody({ gb, ended, at }) {
  const t = useTranslations("dashboard.producer.orders.tools");
  const tStatus = useTranslations("group_buys.dashboard.status");
  return (
    <>
      <p className="text-text">{t("line", { count: (gb.units_total ?? 0) + (gb.outside_units ?? 0), name: isolate(gb.product_name) })}</p>
      <p className="text-sm text-fg-muted">
        {tStatus(gb.status)}
        {!ended && at && <> · {t("pickup_at", { time: hhmm(at) })}</>}
      </p>
    </>
  );
}

/** @param {{ bag: any, ended: boolean, handOver?: boolean }} props
 * handOver: staff cannot read the offer, so its total is unknown; the codes
 * below are the count (MEH-4461). */
function BagBody({ bag, ended, handOver = false }) {
  const t = useTranslations("dashboard.producer.orders.tools");
  const reserved = ended ? bag.reserved : bag.qty_total - bag.qty_left;
  return (
    <>
      {!handOver && <p className="text-text">{t("bags_reserved", { reserved, total: bag.qty_total })}</p>}
      <p className="text-sm text-fg-muted">
        {ended ? t("bags_done", { handed: bag.handed, no_show: bag.no_show }) : t("pickup_at", { time: hhmm(bag.pickup_start) })}
      </p>
    </>
  );
}

/** @param {{ item: { kind: "group_buy" | "bag", key: string, at: string | null, data: any }, ended?: boolean, handOver?: boolean }} props  handOver: order staff (MEH-4461) */
export default function ToolItemCard({ item, ended = false, handOver = false }) {
  const t = useTranslations("dashboard.producer.orders.tools");
  // The kind names are the site's own («מה קורה» on the home page).
  const tKind = useTranslations("home.whats_on.type");
  const locale = useLocale();
  const gb = item.kind === "group_buy";
  const href = gb ? groupBuyHref(item.data.id) : RESCUE_PATH;
  return (
    // MEH-4467: the owner's card has one place to go, so its link is stretched over
    // the whole card (docs/DESIGN.md «A row that opens something opens from
    // anywhere on it»). Staff get the codes and no link, so nothing is stretched.
    <Card as="li" className={handOver ? "space-y-2" : "relative space-y-2 transition-colors duration-fast hover:bg-background"} data-testid={`tool-card-${item.kind}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-text">{isolate(gb ? item.data.title : item.data.item_name || tKind("rescue"))}</p>
        <Badge>{gb ? tKind("group_buy") : tKind("rescue")}</Badge>
      </div>
      {ended && item.at && <p className="text-xs text-fg-muted">{dayLabel(item.at, locale)}</p>}
      {gb ? <GroupBuyBody gb={item.data} ended={ended} at={item.at} /> : <BagBody bag={item.data} ended={ended} handOver={handOver} />}
      {handOver && gb && <GroupBuyPickupList gb={item.data} allowNoShow={false} defaultOpen />}
      {handOver && !gb && <BagCodesList orders={item.data.orders ?? []} />}
      {!handOver && (
        <Link href={href} className="inline-block text-sm font-semibold text-primary underline-offset-2 hover:underline focus:outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary" data-testid="tool-card-link">
          {ended ? t("details_link") : t("codes_link")}
        </Link>
      )}
    </Card>
  );
}
