// @ts-check
"use client";

/**
 * Module:   PrepToolLines
 * Purpose:  The day's group buys and surprise bags as lines of «מה להכין» and
 *           of the day sheet's «מה לארוז»: how many units of a group buy are
 *           picked up that day, and how many bags were reserved of how many
 *           published. One line format with the products ({count} × {name}).
 * Touches:  nothing — the prep read (GET /producers/me/orders/prep) carries
 *           `group_buys` and `bags` per day (services/prep_other_tools.py).
 * Does NOT: show a pickup code or a buyer: the codes stay on each tool's own
 *           screen, linked from here for the owner only (staff cannot open
 *           those screens, MEH-3526).
 * Related:  OrderPrepList.jsx, OrderDaySheet.jsx
 * History:  MEH-4462 (creation; Barn2Door / Local Line: one pick list for
 *           every kind of sale)
 */

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { isolate } from "@/lib/bidi";
import { useOptionalAuth } from "@/lib/auth-context";

export const GROUP_BUYS_PATH = "/producer/dashboard/group-buys";
export const RESCUE_PATH = "/producer/dashboard/rescue";

/** @param {{ day: { group_buys?: any[], bags?: any[] } | null | undefined }} props */
export function hasToolLines({ day }) {
  return Boolean(day && ((day.group_buys?.length ?? 0) > 0 || (day.bags?.length ?? 0) > 0));
}

/** @param {{ href: string }} props */
function CodesLink({ href }) {
  const t = useTranslations("dashboard.producer.orders.prep");
  return (
    <Link href={href} className="text-xs font-semibold text-primary underline-offset-2 hover:underline focus-ring rounded-sm print:hidden" data-testid="orders-prep-tool-link">
      {t("codes_link")}
    </Link>
  );
}

/**
 * @param {{
 *   day: { group_buys?: any[], bags?: any[] },
 *   lead?: (key: string) => import("react").ReactNode,
 *   itemClassName?: string,
 * }} props  lead: what goes before the text (the day sheet's print checkbox)
 */
export default function PrepToolLines({ day, lead, itemClassName = "flex flex-wrap items-baseline justify-between gap-x-3" }) {
  const t = useTranslations("dashboard.producer.orders.prep");
  // Fails closed: no link until the account is known to be the owner's.
  const owner = useOptionalAuth()?.user?.role === "producer";
  const groupBuys = day.group_buys ?? [];
  const bags = day.bags ?? [];
  return (
    <>
      {groupBuys.map((gb) => (
        <li key={`gb-${gb.id}`} className={itemClassName} data-testid="orders-prep-group-buy">
          {lead?.(`gb-${gb.id}`)}
          <span className="text-text">
            {t("line", { count: gb.units, name: isolate(gb.product_name) })}
            <span className="text-fg-muted"> · {t("group_buy")}</span>
          </span>
          <span className="text-xs text-fg-muted">
            {!gb.funded && <>{t("group_buy_open")} · </>}
            {owner && <CodesLink href={GROUP_BUYS_PATH} />}
          </span>
        </li>
      ))}
      {bags.map((bag) => (
        <li key={`bag-${bag.id}`} className={itemClassName} data-testid="orders-prep-bags">
          {lead?.(`bag-${bag.id}`)}
          <span className="text-text">
            {t("line", { count: bag.reserved, name: isolate(bag.item_name || t("bag")) })}
            <span className="text-fg-muted"> · {t("bags_of", { total: bag.qty_total })}</span>
          </span>
          {owner && (
            <span className="text-xs text-fg-muted">
              <CodesLink href={RESCUE_PATH} />
            </span>
          )}
        </li>
      ))}
    </>
  );
}
