// @ts-check
"use client";

/**
 * Module:   MyOrdersRow
 * Purpose:  MEH-3698 — one row of «ההזמנות שלי»: the business's photo, what
 *           was ordered, the business and the date, then the kind and the
 *           status in plain text, linking to the item's own page. Only a
 *           status that is not the usual course is a pill (STANDS_OUT).
 *           Under it «בעיה בהזמנה?», which opens the page at its button to
 *           the business (MEH-4118).
 * Does NOT: decide which section a row is in or its order — lib/my-orders-merge.js.
 * Related:  app/[locale]/my-orders/MyOrdersClient.jsx (the list)
 * History:  MEH-3698 (creation); MEH-4066 (photo, what, status tag);
 *           27/12/2026 (a pill only where something stands out)
 */

import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { formatDate } from "@/lib/format-date";
import { PARCEL_LEFT } from "@/lib/parcel"; // MEH-4467
import Badge from "@/components/ui/Badge";
import ProductThumb from "@/components/ui/ProductThumb";
import { GROUP_BUY_STATUSES, ORDER_STATUSES } from "@/lib/server-lists";

// MEH-4066: the row photo, drawn at 56px (w-14).
const THUMB_PX = 56;

// Per kind: the tag, and the key of each status word. A status with no word
// shows no status, never a wrong one (the MEH-3525 rule). Shared words come
// from their existing keys (messages-hygiene: one string, one key).
const KINDS = {
  order: {
    tag: "my_orders.kind.order",
    status: Object.fromEntries(
      [...ORDER_STATUSES, PARCEL_LEFT].map((s) => [s, `my_orders.status.${s}`]), // MEH-4467
    ),
  },
  group_buy: {
    tag: "home.whats_on.type.group_buy",
    status: {
      ...Object.fromEntries(GROUP_BUY_STATUSES.map((s) => [s, `my_orders.group_buy_status.${s}`])),
      closed: "group_buys.card.joins_closed",
      full: "group_buys.detail.full",
    },
  },
  bag: {
    tag: "home.whats_on.type.rescue",
    status: {
      reserved: "rescue.dashboard.status.reserved",
      cancelled: "rescue.dashboard.status.cancelled",
      handed: "my_orders.bag_status.handed",
      no_show: "my_orders.bag_status.no_show",
      cancelled_by_business: "my_orders.bag_status.cancelled_by_business",
    },
  },
};

// A pill on every row marks nothing (docs/DESIGN.md «Status pills»). Something
// to do now is filled; something that did not go through is quiet. The rest
// (waiting, approved, handed over) is text beside the kind.
/** @type {Record<string, string>} */
const STANDS_OUT = {
  change_proposed: "accent",
  ready: "primary",
  declined: "muted",
  cancelled: "muted",
  cancelled_by_business: "muted",
  expired: "muted",
  no_show: "muted",
};

/**
 * MEH-4066: the row's two text lines. Line 1 is what was ordered (the group's
 * title, the order's first item and «ועוד N»), or the business when there is
 * no name of its own (a bag). Line 2 is the business (`from`) and the date, or
 * the date alone when line 1 already named the business.
 * @param {import("@/lib/my-orders-merge").MyOrderRow} row
 * @param {(key: string, values?: Record<string, any>) => string} tRoot
 */
function rowLines(row, tRoot) {
  if (!row.what) return { title: row.business, from: "" };
  const title = row.what.more > 0
    ? tRoot("my_orders.items_more", { name: row.what.name, count: row.what.more })
    : row.what.name;
  return { title, from: row.business || "" };
}

/** @param {{ row: import("@/lib/my-orders-merge").MyOrderRow }} props */
export default function MyOrdersRow({ row }) {
  const tRoot = useTranslations();
  const locale = useLocale();
  const kind = KINDS[row.kind];
  const statusKey = Object.hasOwn(kind.status, row.status) ? kind.status[row.status] : null;
  const pill = Object.hasOwn(STANDS_OUT, row.status) ? STANDS_OUT[row.status] : null;
  const { title, from } = rowLines(row, tRoot);
  const date = formatDate(row.when, locale);
  return (
    <li>
      <Link href={row.href} className="flex flex-wrap items-center gap-3 px-4 py-3 min-h-touch hover:bg-background" data-testid="my-orders-row" data-kind={row.kind}>
        {/* MEH-4066: the business's first photo, or its initial on a tint.
            Decorative: the business is named in the row's text. */}
        <ProductThumb src={row.image} name={row.business || title} px={THUMB_PX} className="w-14 h-14 rounded-md" initialClassName="text-xl" decorative />
        {/* Under the picture when the text is enlarged and a badge no longer fits beside it. */}
        <span className="flex flex-col gap-1 min-w-[min(100%,8rem)] flex-1">
          <span className="text-text font-medium truncate own-direction" data-testid="my-orders-row-title">{title}</span>
          {/* Two boxes: a long business name is cut, never the date after it,
              and a Hebrew name does not swap places with the date in English. */}
          <span className="flex text-sm text-muted" data-testid="my-orders-row-meta">
            {from && <span className="min-w-0 truncate own-direction">{from}</span>}
            <span className="shrink-0 whitespace-pre">{from ? ` · ${date}` : date}</span>
          </span>
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-fg-muted" data-testid="my-orders-row-state">
            <span>{tRoot(kind.tag)}</span>
            {statusKey && (pill
              ? <Badge size="sm" variant={pill}>{tRoot(statusKey)}</Badge>
              : <><span aria-hidden="true">·</span><span>{tRoot(statusKey)}</span></>
            )}
          </span>
        </span>
      </Link>
      {row.problemHref && (
        // Starts under the text, past the photo (w-14 + gap-3 + px-4).
        <Link href={row.problemHref} className="ms-[5.25rem] me-4 mb-2 inline-flex min-h-touch items-center text-sm text-fg-muted text-link focus-ring rounded-sm" aria-label={`${tRoot("order_help.title")} ${title}`} data-testid="my-orders-problem">{tRoot("order_help.title")}</Link>
      )}
    </li>
  );
}
