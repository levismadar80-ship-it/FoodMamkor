// @ts-check
"use client";
/**
 * Module:   JoinComparePicker
 * Purpose:  «מה כבר יש לכם?» on /join/compare: two tabs, one comparison in
 *           view. Both are in the server's HTML, so search engines read both.
 *           /join/compare#site opens the second one, to send to an owner who
 *           already has an online shop.
 * Touches:  the URL hash (read on load and on hashchange; replaced on a tap).
 * Does NOT: own the words or the comparisons (the page passes them in).
 * Related:  components/ui/PillTabs.jsx · app/[locale]/join/compare/page.js
 * History:  MEH-4574 (creation, 24/12/2026).
 */
import { useEffect, useState } from "react";
import PillTabs, { pillPanelId, pillTabId } from "@/components/ui/PillTabs";

const PREFIX = "join-compare";

/**
 * The choice, and the one comparison it opens.
 * @param {{ label: string, tabs: { value: string, label: string, panel: import("react").ReactNode }[] }} props
 */
export default function JoinComparePicker({ label, tabs }) {
  const [value, setValue] = useState(tabs[0].value);
  useEffect(() => {
    const read = () => {
      const hash = window.location.hash.slice(1);
      if (tabs.some((tab) => tab.value === hash)) setValue(hash);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [tabs]);
  const pick = (/** @type {string} */ next) => {
    setValue(next);
    window.history.replaceState(window.history.state, "", `#${next}`);
  };
  return (
    <div>
      <p className="mb-3 text-lg font-semibold text-text">{label}</p>
      <PillTabs label={label} tabs={tabs} value={value} onChange={pick} idPrefix={PREFIX} equal className="w-full sm:w-96" />
      {tabs.map((tab) => (
        <div
          key={tab.value}
          role="tabpanel"
          id={pillPanelId(PREFIX, tab.value)}
          aria-labelledby={pillTabId(PREFIX, tab.value)}
          hidden={tab.value !== value}
          className="mt-8"
        >
          {tab.panel}
        </div>
      ))}
    </div>
  );
}
