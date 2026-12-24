// @ts-check
"use client";
/**
 * Module:   JoinComparePicker
 * Purpose:  «מה כבר יש לכם?» on /join/instagram: two tabs, one comparison in
 *           view. Both are in the server's HTML, so search engines read both.
 *           /join/instagram#site opens the second one, to send to an owner who
 *           already has an online shop.
 * Touches:  the URL hash (read on load and on hashchange; replaced on a tap).
 * Does NOT: own the words or the comparisons (the page passes them in).
 * Related:  components/ui/PillTabs.jsx · app/[locale]/join/instagram/page.js
 * History:  MEH-4574 (creation, 24/12/2026).
 */
import { useEffect, useState } from "react";
import PillTabs, { pillPanelId, pillTabId } from "@/components/ui/PillTabs";

const PREFIX = "join-compare";

/**
 * The page's first screen and the comparisons under it, as one grid: on a
 * phone the choice comes right after the words that ask for it and before the
 * picture; on a desktop the picture sits next to the words.
 * @param {{ label: string, intro: import("react").ReactNode, picture: import("react").ReactNode, tabs: { value: string, label: string, panel: import("react").ReactNode }[] }} props
 */
export default function JoinComparePicker({ label, intro, picture, tabs }) {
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
    <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-14 gap-y-8 lg:grid-cols-[1.15fr_1fr]">
      <div className="lg:col-start-1 lg:row-start-1">{intro}</div>
      <div className="lg:col-span-2 lg:row-start-2 lg:mt-6">
        <p className="mb-3 text-lg font-semibold text-text">{label}</p>
        <PillTabs label={label} tabs={tabs} value={value} onChange={pick} idPrefix={PREFIX} equal className="w-full sm:w-96" />
      </div>
      <div className="lg:col-start-2 lg:row-start-1">{picture}</div>
      {tabs.map((tab) => (
        <div
          key={tab.value}
          role="tabpanel"
          id={pillPanelId(PREFIX, tab.value)}
          aria-labelledby={pillTabId(PREFIX, tab.value)}
          hidden={tab.value !== value}
          className="lg:col-span-2"
        >
          {tab.panel}
        </div>
      ))}
    </div>
  );
}
