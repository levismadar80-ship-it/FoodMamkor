// @ts-check
"use client";

/**
 * Module:   PrepToolLines
 * Purpose:  The day's group buys and surprise bags as lines of «מה להכין» and
 *           of the day sheet's «מה לארוז»: how many units of a group buy are
 *           picked up that day, and how many bags were reserved of how many
 *           published, with the pickup hours: two baskets of one day are told
 *           apart by them alone. One line format with the products ({count} × {name}).
 * Touches:  nothing — the prep read (GET /producers/me/orders/prep) carries
 *           `group_buys` and `bags` per day (services/prep_other_tools.py).
 * Does NOT: show a pickup code or a buyer: the codes stay on each tool's own
 *           screen, linked from here for the owner only (staff cannot open
 *           those screens, MEH-3526).
 * Related:  OrderPrepList.jsx, OrderDaySheet.jsx
 * History:  MEH-4462 (creation; Barn2Door / Local Line: one pick list for
 *           every kind of sale; the owner's line links to the item itself)
 */

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { isolate } from "@/lib/bidi";
import { useOptionalAuth } from "@/lib/auth-context";
import { RESCUE_PATH, groupBuyHref } from "@/lib/owner-tool-items"; // one home for both links (MEH-4462: the codes are there)
import { pickupWindow } from "@/lib/rescue";
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ day: { group_buys?: any[], bags?: any[] } | null | undefined }} props */
export function hasToolLines({ day }) {
  return Boolean(day && ((day.group_buys?.length ?? 0) > 0 || (day.bags?.length ?? 0) > 0));
}

/**
 * One line. For the owner the whole line is one link to the item itself, so
 * an owner who doesn't know the word lands on what it is (Sapir 8/12); staff
 * and print get the text alone.
 * @param {{ href: string | null, testId: string, className: string, lead: import("react").ReactNode, text: import("react").ReactNode, note?: import("react").ReactNode }} props
 */
function ToolLine({ href, testId, className, lead, text, note = null }) {
  const t = useTranslations("dashboard.producer.orders.prep");
  const body = (
    <>
      <span className="text-text group-hover:underline">{text}</span>
      <span className="text-xs text-fg-muted">
        {uiNames(note)}
        {href && <span className="font-semibold text-primary print:hidden">{t("codes_link")}</span>}
      </span>
    </>
  );
  return (
    <li className={className} data-testid={testId}>
      {uiNames(lead)}
      {href ? (
        <Link href={href} className="group flex min-h-touch md:min-h-8 print:min-h-0 flex-1 min-w-0 flex-wrap content-center items-baseline gap-x-3 focus-ring rounded-sm" data-testid="orders-prep-tool-link">
          {body}
        </Link>
      ) : body}
    </li>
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
  // The kind names are the site's own («מה קורה» on the home page).
  const tKind = useTranslations("home.whats_on.type");
  const tBag = useTranslations("rescue.dashboard");
  // Fails closed: no link until the account is known to be the owner's.
  const owner = useOptionalAuth()?.user?.role === "producer";
  const groupBuys = day.group_buys ?? [];
  const bags = day.bags ?? [];
  return (
    <>
      {groupBuys.map((gb) => (
        <ToolLine
          key={`gb-${gb.id}`}
          href={owner ? groupBuyHref(gb.id) : null}
          testId="orders-prep-group-buy"
          className={itemClassName}
          lead={lead?.(`gb-${gb.id}`)}
          text={<>{t("line", { count: gb.units, name: isolate(gb.product_name) })}<span className="text-fg-muted"> · {tKind("group_buy")}</span></>}
          note={gb.funded ? null : <>{t("group_buy_open")}{owner ? " · " : ""}</>}
        />
      ))}
      {bags.map((bag) => (
        <ToolLine
          key={`bag-${bag.id}`}
          href={owner ? RESCUE_PATH : null}
          testId="orders-prep-bags"
          className={itemClassName}
          lead={lead?.(`bag-${bag.id}`)}
          text={<>{t("line", { count: bag.reserved, name: isolate(bag.item_name || tKind("rescue")) })}<span className="text-fg-muted"> · {t("bags_of", { total: bag.qty_total })} · {tBag("card_window", { window: pickupWindow(bag) })}</span></>}
        />
      ))}
    </>
  );
}
