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
import { SEARCH_MAX } from "@/lib/order-search";
import OrderCard from "./OrderCard";

/** @param {{ search: ReturnType<typeof import("@/lib/order-search").useOrderSearch> }} props */
export function OrderSearchField({ search }) {
  const t = useTranslations("dashboard.producer.orders.search");
  return (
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
  );
}

/** @param {{ text: string, testId: string }} props */
function Note({ text, testId }) {
  return <p className="text-sm text-fg-muted py-6 text-center" data-testid={testId}>{text}</p>;
}

/**
 * @param {{
 *   search: ReturnType<typeof import("@/lib/order-search").useOrderSearch>,
 *   onChanged: (order: any) => void,
 *   payLink?: string | null,
 * }} props
 */
export function OrderSearchResults({ search, onChanged, payLink = null }) {
  const t = useTranslations("dashboard.producer.orders.search");
  const changed = (/** @type {any} */ order) => {
    search.replace(order);
    onChanged(order);
  };
  let body;
  if (search.loading) body = <Note text={t("loading")} testId="orders-search-loading" />;
  else if (search.failed) body = <Note text={t("failed")} testId="orders-search-failed" />;
  else if (search.orders.length === 0) body = <Note text={t("empty")} testId="orders-search-empty" />;
  else {
    body = (
      <ul className="space-y-3">
        {search.orders.map((order) => (
          <OrderCard key={order.id} order={order} onChanged={changed} payLink={payLink} />
        ))}
      </ul>
    );
  }
  return (
    <div data-testid="orders-search-results">
      <p className="sr-only" role="status">
        {search.loading || search.failed ? "" : t("count", { count: search.orders.length })}
      </p>
      {body}
    </div>
  );
}
