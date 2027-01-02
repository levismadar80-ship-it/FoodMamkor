// @ts-check
"use client";

/**
 * Module:   OrderSearch
 * Purpose:  The «חיפוש הזמנה» field above the owner's order board, and its
 *           results: every order whose customer name or phone matches, closed
 *           ones included, newest first.
 * Does NOT: fetch or match anything (lib/order-search.js, the server); hide the
 *           board (OrdersBoard.jsx shows it whenever the search is inactive).
 * Related:  OrdersBoard.jsx · OrderProductsCard.jsx (the products search, same
 *           Input size="sm" type="search" shape)
 * History:  MEH-4518 (creation; Sapir 09/12, from the mysweetorders.app comparison).
 */

import { useTranslations } from "next-intl";

import Input from "@/components/ui/Input";
import { surfaceLook } from "@/components/ui/surface-look";
import { SEARCH_MAX } from "@/lib/order-search";
import { withAnswers } from "@/lib/product-orders";
import OrderCard from "./OrderCard";
import { SkeletonRows } from "@/components/Skeleton";
import ListLoadError from "@/components/ui/ListLoadError";

/** @param {{ search: ReturnType<typeof import("@/lib/order-search").useOrderSearch> }} props */
export function OrderSearchField({ search }) {
  const t = useTranslations("dashboard.producer.orders.search");
  return (
    <>
      <Input
      type="search"
      size="sm"
      label={t("label")}
      placeholder={t("placeholder")}
      value={search.query}
      maxLength={SEARCH_MAX}
      inputMode="search"
      autoComplete="off"
      onChange={(/** @type {any} */ e) => search.setQuery(e.target.value)}
      data-testid="orders-search"
      />
      {/* Mounted before the first search, so a screen reader hears each change. */}
      <p className="sr-only" role="status" data-testid="orders-search-status">{announcement(search, t)}</p>
    </>
  );
}

/**
 * What the live region says: nothing while the board shows, else the state.
 * @param {ReturnType<typeof import("@/lib/order-search").useOrderSearch>} search
 * @param {(key: string, values?: Record<string, any>) => string} t
 */
function announcement(search, t) {
  if (!search.active) return "";
  if (search.loading) return t("loading");
  if (search.failed) return t("failed");
  const count = t("count", { count: search.orders.length });
  return search.total > search.orders.length ? `${count}. ${more(search, t)}` : count;
}

/** @param {{ orders: any[], total: number }} search @param {(key: string, values?: Record<string, any>) => string} t */
function more(search, t) {
  return t("more", { shown: search.orders.length, total: search.total });
}

/** @param {{ text: string, testId: string }} props */
function Note({ text, testId }) {
  return <p className="text-sm text-fg-muted py-6 text-center" data-testid={testId}>{text}</p>;
}

/**
 * @param {{
 *   search: ReturnType<typeof import("@/lib/order-search").useOrderSearch>,
 *   onChanged: (order: any) => void,
 *   board?: any[],
 *   payLink?: string | null,
 * }} props
 */
export function OrderSearchResults({ search, onChanged, board = [], payLink = null }) {
  const t = useTranslations("dashboard.producer.orders.search");
  const changed = (/** @type {any} */ order) => {
    search.replace(order);
    onChanged(order);
  };
  let body;
  if (search.loading) {
    // Hidden from screen readers: OrderSearchField's status line says «loading».
    body = (
      <div aria-hidden="true">
        <SkeletonRows count={2} lines={3} rowClassName={`${surfaceLook("white", "card")} p-4`} className="space-y-3" label={t("loading")} testId="orders-search-loading" />
      </div>
    );
  } else if (search.failed) body = <ListLoadError message={t("failed")} onRetry={search.retry} testId="orders-search-failed" className="py-6" />;
  else if (search.orders.length === 0) body = <Note text={t("empty")} testId="orders-search-empty" />;
  else {
    body = (
      <>
        {search.total > search.orders.length ? (
          <p className="text-sm text-fg-muted" data-testid="orders-search-more">{more(search, t)}</p>
        ) : null}
        <ul className="space-y-3">
          {withAnswers(search.orders, board).map((order) => (
            <OrderCard key={order.id} order={order} onChanged={changed} payLink={payLink} />
          ))}
        </ul>
      </>
    );
  }
  return <div className="space-y-3" data-testid="orders-search-results">{body}</div>;
}
