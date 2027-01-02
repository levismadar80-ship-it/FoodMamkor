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
import { isPrepDone } from "@/lib/daily-stock-owner";
import PrepDone, { PrepAdded } from "./PrepDone"; // MEH-4821
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ day: { group_buys?: any[], bags?: any[] } | null | undefined }} props */
export function hasToolLines({ day }) {
  return Boolean(day && ((day.group_buys?.length ?? 0) > 0 || (day.bags?.length ?? 0) > 0));
}

/**
 * One line. For the owner the whole line is one link to the item itself, so
 * an owner who doesn't know the word lands on what it is (Sapir 8/12); staff
 * and print get the text alone. The codes link ends the row, where a product
 * has its ⋮.
 * @param {{ href: string | null, testId: string, className: string, lead: import("react").ReactNode, text: import("react").ReactNode, flush?: boolean }} props
 */
function ToolLine({ href, testId, className, lead, text, flush }) {
  const t = useTranslations("dashboard.producer.orders.prep");
  return (
    <li className={className} data-testid={testId}>
      {uiNames(lead)}
      {href ? (
        <Link href={href} className="group flex flex-wrap min-h-touch md:min-h-8 print:min-h-0 flex-1 basis-40 min-w-0 items-center justify-between gap-x-3 focus-ring rounded-sm" data-testid="orders-prep-tool-link">
          <span className="flex-1 basis-24 min-w-0 text-text group-hover:underline">{text}</span>
          {/* pe-3: one edge with the ⋮ of a product; the day sheet has none */}
          <span className={`shrink-0 font-semibold text-primary print:hidden ${flush ? "" : "pe-3"}`}>{t("codes_link")}</span>
        </Link>
      ) : <span className="text-text">{text}</span>}
    </li>
  );
}

/**
 * A group buy or a surprise bag of the day, as one line.
 * @param {{ kind: "group_buy" | "bags", item: any, lead?: (key: string) => import("react").ReactNode, className?: string, onMark?: (item: any, qty: number) => void }} props
 *   onMark: «מה להכין» marks the row ready; the day sheet has its own checkbox in `lead`.
 */
export function PrepToolLine({ kind, item, lead, onMark, className = "flex flex-wrap items-center gap-x-3" }) {
  const t = useTranslations("dashboard.producer.orders.prep");
  // The kind names are the site's own («מה קורה» on the home page).
  const tKind = useTranslations("home.whats_on.type");
  const tBag = useTranslations("rescue.dashboard");
  // Fails closed: no link until the account is known to be the owner's.
  const owner = useOptionalAuth()?.user?.role === "producer";
  const words = onMark && isPrepDone(item) ? "text-fg-muted line-through" : "";
  const start = (/** @type {string} */ key, /** @type {string} */ name) => (onMark && item.key ? <PrepDone item={item} name={name} onMark={onMark} /> : lead?.(key));
  const added = onMark && <PrepAdded item={item} />;
  if (kind === "group_buy") {
    return (
      <ToolLine
        href={owner ? groupBuyHref(item.id) : null}
        testId="orders-prep-group-buy"
        className={className}
        flush={Boolean(lead)}
        lead={start(`gb-${item.id}`, item.product_name)}
        text={<span className={words}>{t("line", { count: item.units, name: isolate(item.product_name) })}<span className="text-fg-muted"> · {tKind("group_buy")}{item.funded ? "" : ` · ${t("group_buy_open")}`}</span>{added}</span>}
      />
    );
  }
  return (
    <ToolLine
      href={owner ? RESCUE_PATH : null}
      testId="orders-prep-bags"
      className={className}
      flush={Boolean(lead)}
      lead={start(`bag-${item.id}`, item.item_name || tKind("rescue"))}
      text={<span className={words}>{t("line", { count: item.reserved, name: isolate(item.item_name || tKind("rescue")) })}<span className="text-fg-muted"> · {t("bags_of", { total: item.qty_total })} · {tBag("card_window", { window: pickupWindow(item) })}</span>{added}</span>}
    />
  );
}

/**
 * @param {{
 *   day: { group_buys?: any[], bags?: any[] },
 *   lead?: (key: string) => import("react").ReactNode,
 *   itemClassName?: string,
 * }} props  lead: what goes before the text (the day sheet's print checkbox)
 */
export default function PrepToolLines({ day, lead, itemClassName }) {
  return (
    <>
      {(day.group_buys ?? []).map((gb) => <PrepToolLine key={`gb-${gb.id}`} kind="group_buy" item={gb} lead={lead} className={itemClassName} />)}
      {(day.bags ?? []).map((bag) => <PrepToolLine key={`bag-${bag.id}`} kind="bags" item={bag} lead={lead} className={itemClassName} />)}
    </>
  );
}
