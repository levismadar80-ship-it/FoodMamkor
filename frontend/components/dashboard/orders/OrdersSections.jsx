// @ts-check
"use client";

/**
 * Module:   OrdersSections
 * Purpose:  The owner orders page in four tabs (Sapir 06/12: «הזמנות» ·
 *           «מוצרים» · «הגדרות» · «הודעות ללקוחות»): which tab is open, the
 *           tab row, and one panel per tab.
 * Does NOT: load anything or decide what a panel holds (orders/page.js does).
 *           Staff never see the row (the page renders the orders alone).
 * Related:  ui/PillTabs.jsx · OrderSetupChecklist.jsx (its steps jump into a
 *           tab through `go`) · edit/PickupScheduleField.jsx (links to
 *           /orders#order-windows)
 * History:  MEH-4375 (creation) · MEH-4464 («לקוחות», Sapir 8/12: the
 *           customers list out from under the orders list).
 *
 * The URL: `?tab=<section>` opens that tab and follows a switch
 * (replaceState, the /settings pattern, MEH-1294). A `#order-…` hash opens the
 * tab its card is in. Otherwise orders once ordering is set up, settings
 * before (the setup is the first thing to do).
 *
 * Every panel stays mounted and is only hidden: a draft from «מילוי מטקסט»,
 * the products count the checklist reads and an open card survive a switch.
 */

import { useCallback, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";

import PillTabs, { pillPanelId, pillTabId } from "@/components/ui/PillTabs";

const SECTIONS = /** @type {const} */ (["orders", "customers", "products", "settings", "messages"]);
const PREFIX = "orders-section";

/** The card ids other places link to, and the tab each lives in. */
const CARD_SECTION = /** @type {Record<string, string>} */ ({
  "order-settings": "settings",
  "order-windows": "settings",
  "order-products": "products",
});

/** @param {string} hash e.g. "#order-windows" @returns {string | null} */
function sectionOfHash(hash) {
  return CARD_SECTION[(hash || "").replace(/^#/, "")] ?? null;
}

/**
 * The tab to open first. Reads the URL, so call it on the client only.
 * @param {boolean} setUp
 */
function firstSection(setUp) {
  const asked = new URLSearchParams(window.location.search).get("tab");
  if (asked && /** @type {readonly string[]} */ (SECTIONS).includes(asked)) return asked;
  return sectionOfHash(window.location.hash) ?? (setUp ? "orders" : "settings");
}

/** Open the card a hash names (a folded <details>) and bring it into view. */
function showCard() {
  const card = document.getElementById(window.location.hash.slice(1));
  if (!card) return;
  if (card instanceof HTMLDetailsElement) card.open = true;
  card.scrollIntoView({ block: "start" });
}

/**
 * @param {boolean} ready the page's data is in (the panels exist)
 * @param {boolean} setUp
 */
export function useOrdersSection(ready, setUp) {
  const [picked, setPicked] = useState(/** @type {string | null} */ (null));
  // The opening tab is chosen once, when the data first arrives: saving her
  // hours can flip setUp, and the tab must not jump under her hand.
  // (React's «adjusting state when a prop changes» pattern: set during render,
  // once, so no frame shows the wrong tab.)
  if (ready && picked === null) setPicked(firstSection(setUp));
  const section = picked;

  // A link that lands with #order-windows: the browser's own jump ran before
  // the panel existed, so do it once the data is in. A layout effect, so the
  // card is open in the same commit that shows its tab: a passive effect can
  // run after that commit, so the tab could show with the card still shut
  // (OrdersPageTabs.test.jsx read it there under CI load).
  useLayoutEffect(() => {
    if (ready && sectionOfHash(window.location.hash)) showCard();
  }, [ready]);

  const select = useCallback((/** @type {string} */ next) => {
    setPicked(next);
    const qp = new URLSearchParams(window.location.search);
    if (qp.get("tab") === next) return;
    qp.set("tab", next);
    window.history.replaceState(null, "", `${window.location.pathname}?${qp}`);
  }, []);

  // A checklist step: show the tab before the anchor's own jump, which runs
  // right after this click handler (so the state change must not wait).
  const go = useCallback((/** @type {string} */ href) => {
    const next = sectionOfHash(href);
    if (next) flushSync(() => select(next));
  }, [select]);

  return { section, select, go };
}

/** @param {{ current: string, onChange: (value: string) => void }} props */
export function OrdersSectionTabs({ current, onChange }) {
  const t = useTranslations("dashboard.producer.orders");
  const tMenu = useTranslations("account.menu");
  const labels = /** @type {Record<string, string>} */ ({
    // Not t("title"): the dashboard nav already says «הזמנות», and two
    // controls with one name made it unclear which one is open (visual
    // review on #8046, 27/12).
    orders: t("sections.orders"),
    products: t("products.title"),
    settings: tMenu("settings"),
    messages: t("sections.messages"),
    customers: t("sections.customers"),
  });
  return (
    <PillTabs
      label={t("sections.aria")}
      idPrefix={PREFIX}
      value={current}
      onChange={onChange}
      tabs={SECTIONS.map((value) => ({ value, label: labels[value] }))}
    />
  );
}

/** @param {{ value: string, current: string, children: import("react").ReactNode }} props */
export function SectionPanel({ value, current, children }) {
  return (
    <div
      role="tabpanel"
      id={pillPanelId(PREFIX, value)}
      aria-labelledby={pillTabId(PREFIX, value)}
      data-testid={`orders-panel-${value}`}
      hidden={value !== current}
      className="space-y-6"
    >
      {children}
    </div>
  );
}
