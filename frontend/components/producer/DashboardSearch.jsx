// @ts-check
"use client";

/**
 * Module:   DashboardSearch
 * Purpose:  MEH-4037 — «מה תרצו לעשות?» on the dashboard home: type a word,
 *           get a link to every tool or tab that matches. Local only, over the
 *           tools that have a dashboard page (business-features.js
 *           `dashboard.href`) and the tabs (and «הזמנות» while it is shown). No match → «לא מצאנו» and a
 *           button that opens the dashboard assistant.
 * Does NOT: search on the server or with AI (the card's guard), own the tool
 *           list (business-features.js does) or its words (he.json
 *           `business_features.items`).
 * Related:  lib/business-features.js (visibleBusinessFeatures);
 *           lib/owner-page-updated.js (openOwnerAssistant);
 *           app/[locale]/producer/dashboard/DashboardLayoutClient.jsx (mount).
 * History:  MEH-4037 (creation).
 */

import { useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { MagnifyingGlass, CaretLeft } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import { visibleBusinessFeatures } from "@/lib/business-features";
import { openOwnerAssistant } from "@/lib/owner-page-updated";

// MEH-4037: «הזמנות» only while that tab is shown (ordering on); the others always.
const ORDERS_TAB = { key: "orders", href: "/producer/dashboard/orders" };
const TABS = [
  { key: "edit", href: "/producer/dashboard/edit" },
  { key: "insights", href: "/producer/dashboard/insights" },
  { key: "tools", href: "/producer/dashboard/tools" },
];

/**
 * `label` is what the result shows; `haystack` is everything it is found by
 * (the label, and for a tool its tile title and tile line too).
 * @typedef {{ key: string, href: string, label: string, haystack: string }} SearchItem
 */

/**
 * Every word of the query must appear in the item's haystack (case-insensitive).
 * @param {string} query
 * @param {SearchItem[]} items
 * @returns {SearchItem[]}
 */
export function matchDashboardTools(query, items) {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return items.filter((item) => {
    const text = item.haystack.toLocaleLowerCase();
    return words.every((w) => text.includes(w));
  });
}

const TOOL_TEXT_KEYS = ["label", "tile_title", "tile_line"];

/**
 * @param {boolean} ordersTab
 * @returns {SearchItem[]}
 */
function useSearchItems(ordersTab) {
  const tItem = useTranslations("business_features.items");
  const tTab = useTranslations("dashboard.producer.search.tabs");
  return useMemo(() => {
    // Some tests mock useTranslations without `.has`; then only the label is read.
    const has = typeof tItem.has === "function" ? (/** @type {string} */ k) => tItem.has(k) : (/** @type {string} */ k) => k.endsWith(".label");
    /** @type {Map<string, SearchItem>} one result per page */
    const byHref = new Map();
    for (const tab of ordersTab ? [ORDERS_TAB, ...TABS] : TABS) {
      const text = tTab(tab.key);
      byHref.set(tab.href, { key: tab.key, href: tab.href, label: text, haystack: text });
    }
    // MEH-4037: only live tools; a "soon" tool's page may not exist yet.
    for (const f of visibleBusinessFeatures()) {
      const href = f.dashboard?.href;
      if (!href || f.status !== "live") continue;
      const words = TOOL_TEXT_KEYS.map((k) => `${f.id}.${k}`).filter(has).map((k) => tItem(k)).join(" ");
      const prev = byHref.get(href);
      byHref.set(href, prev
        ? { ...prev, haystack: `${prev.haystack} ${words}` }
        : { key: f.id, href, label: tItem(`${f.id}.label`), haystack: words });
    }
    return [...byHref.values()];
  }, [tItem, tTab, ordersTab]);
}

/** @param {{ canAsk?: boolean, ordersTab?: boolean }} props */
export default function DashboardSearch({ canAsk = false, ordersTab = false }) {
  const t = useTranslations("dashboard.producer.search");
  const items = useSearchItems(ordersTab);
  const [query, setQuery] = useState("");
  const listId = useId();
  const open = query.trim().length > 0;
  const found = open ? matchDashboardTools(query, items) : [];

  return (
    <div className="max-w-5xl mx-auto px-4 pt-4" data-testid="dashboard-search">
      <Input
        type="search"
        label={t("label")}
        placeholder={t("placeholder")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }}
        startAdornment={<MagnifyingGlass size={18} aria-hidden="true" />}
        aria-controls={open ? listId : undefined}
        autoComplete="off"
      />
      <p role="status" className="sr-only">
        {open ? t("count", { count: found.length }) : ""}
      </p>
      {open && found.length > 0 && (
        <ul id={listId} data-testid="dashboard-search-results" className="mt-2 rounded-lg border border-border bg-surface divide-y divide-border">
          {found.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                data-testid="dashboard-search-result"
                className="flex items-center justify-between gap-3 min-h-touch px-4 py-2 text-sm text-text hover:bg-green-50 focus-ring"
              >
                <span>{item.label}</span>
                <CaretLeft size={16} aria-hidden="true" className="text-fg-muted shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {open && found.length === 0 && (
        <div id={listId} data-testid="dashboard-search-empty" className="mt-2 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-text flex flex-wrap items-center gap-3">
          <span>{t("none")}</span>
          {canAsk && (
            <Button variant="outlined" size="sm" onClick={() => openOwnerAssistant()}>
              {t("ask")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
