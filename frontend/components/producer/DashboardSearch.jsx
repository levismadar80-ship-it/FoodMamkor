// @ts-check
"use client";

/**
 * Module:   DashboardSearch
 * Purpose:  MEH-4037 — «מה תרצו לעשות?», the header's search on every owner
 *           dashboard page: type a word, get a link to every tool, tab or
 *           guide that matches. Local only, over the
 *           tools that have a dashboard page (business-features.js
 *           `dashboard.href`), the tabs (and «הזמנות» while it is shown) and,
 *           since MEH-4055, every «עריכה» card by its deep link,
 *           and her account (password, email, deleting it: ACCOUNT_ROWS). Last, always: the dashboard
 *           assistant, with her words waiting in its field.
 * Does NOT: search on the server or with AI (the card's guard), own the tool
 *           list (business-features.js does) or its words (he.json
 *           `business_features.items`).
 * Related:  lib/business-features.js (visibleBusinessFeatures);
 *           lib/owner-page-updated.js (openOwnerAssistant);
 *           app/[locale]/producer/dashboard/DashboardLayoutClient.jsx (mount).
 * History:  MEH-4037 (creation); MEH-4055 (the «עריכה» cards); MEH-4467 (one
 *           field in the header of every page, like the rest of the site; guides).
 */

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { BookOpenText, MagnifyingGlass, CaretLeft, Sparkle } from "@phosphor-icons/react";
import { Link, usePathname } from "@/i18n/navigation";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";
import { GUIDES_INDEX_PATH, dashboardGuideRows } from "@/lib/owner-guides";
import { readGuides, suggestedGuides, SUGGESTED_GUIDES } from "@/lib/guide-suggestions";
import { useUserApi } from "@/lib/use-api";
import { SkeletonBlock } from "@/components/Skeleton";
import { wordForms } from "@/lib/hebrew-search";
import { visibleBusinessFeatures } from "@/lib/business-features";
import { openEditCard, ownerSectionFor } from "@/lib/owner-pages";
import { trackEvent } from "@/lib/analytics";
import { openOwnerAssistant } from "@/lib/owner-page-updated";
import { CHAT_INPUT_MAX } from "@/lib/business-chat"; // MEH-4443: the words go on to the assistant
import QUESTION_DATA from "@/lib/question-words.json";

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
 * @typedef {{ key: string, href: string, label: string, haystack: string, guide?: boolean }} SearchItem
 */

const QUESTION_WORDS = new Set(QUESTION_DATA.owner_search_filler);

/**
 * Every word of the query must appear in the item's haystack (case-insensitive).
 * @param {string} query
 * @param {SearchItem[]} items
 * @returns {SearchItem[]}
 */
export function matchDashboardTools(query, items) {
  const typed = query.toLocaleLowerCase().split(/[\s?.,!]+/).filter(Boolean);
  // «איך» is in every question and names no tool; alone it still searches.
  const telling = typed.filter((w) => !QUESTION_WORDS.has(w));
  const words = (telling.length ? telling : typed).map(wordForms);
  if (!words.length) return [];
  /** @param {string} text */
  const has = (text) => words.every((forms) => forms.some((w) => text.toLocaleLowerCase().includes(w)));
  const found = items.filter((item) => has(item.haystack));
  // Found by its own name first, then by the words around it; the list's own order inside each.
  return [...found.filter((item) => has(item.label)), ...found.filter((item) => !has(item.label))];
}

const TOOL_TEXT_KEYS = ["label", "tile_title", "tile_line"];

// MEH-4055: the «עריכה» cards, each opened by its deep link
// (lib/dashboard-edit-anchors.js ANCHOR_TO_KEY). Label = the card's own title
// key, so a renamed card renames its result; extra words live in
// `dashboard.producer.search.card_words.<anchor>`. Meshek 24 typed «משלוח» and
// found nothing (30/11): the delivery settings are a card, not a tool page.
export const EDIT_CARDS = [
  ["delivery", "dashboard.producer.delivery.heading"],
  ["hours", "producer.detail.hours.heading"],
  ["locations", "settings.locations.section_heading"],
  ["images", "dashboard.producer.images.heading"],
  ["products", "settings.products.section_heading"],
  ["pricing", "dashboard.producer.pricing.heading"],
  ["bio", "dashboard.producer.description_card.heading"],
  ["categories", "dashboard.producer.categories.heading"],
  ["owner-story", "dashboard.producer.owner_story.heading"],
  ["tags", "dashboard.producer.tags.heading"],
  ["contact-channels", "dashboard.producer.contact_channels.heading"],
  ["questions", "whatsapp.question_chips.common_questions"],
  ["payment-info", "dashboard.producer.payment_info.heading"],
  ["license", "dashboard.producer.edit_accordion.hub_trust_card"],
  ["business-name", "dashboard.producer.name_change.heading"],
];
/**
 * What an owner looks for outside the dashboard: her account. Label and words
 * in `dashboard.producer.search.account_labels` / `account_words`.
 */
export const ACCOUNT_ROWS = [
  ["password", "/settings?tab=security"],
  ["email", "/settings#email-change"],
  ["details", "/settings"],
  ["delete", "/settings?tab=security"],
];
const WHATS_NEW_HREF = "/producer/dashboard/whats-new";
const EDIT_HREF = "/producer/dashboard/edit";

/**
 * @param {boolean} ordersTab
 * @returns {SearchItem[]}
 */
function useSearchItems(ordersTab) {
  const tItem = useTranslations("business_features.items");
  const tTab = useTranslations("dashboard.producer.search.tabs");
  const tAll = useTranslations();
  return useMemo(() => {
    // Some tests mock useTranslations without `.has`; then only the label is read.
    const has = typeof tItem.has === "function" ? (/** @type {string} */ k) => tItem.has(k) : (/** @type {string} */ k) => k.endsWith(".label");
    /** @type {Map<string, SearchItem>} one result per page */
    const byHref = new Map();
    for (const tab of ordersTab ? [ORDERS_TAB, ...TABS] : TABS) {
      const text = tTab(tab.key);
      byHref.set(tab.href, { key: tab.key, href: tab.href, label: text, haystack: tab === ORDERS_TAB ? `${text} ${tAll("dashboard.producer.search.orders_words")}` : text });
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
    for (const [anchor, titleKey] of EDIT_CARDS) {
      const label = tAll(titleKey);
      const href = `${EDIT_HREF}#${anchor}`;
      byHref.set(href, { key: `edit:${anchor}`, href, label, haystack: `${label} ${tAll(`dashboard.producer.search.card_words.${anchor}`)}` });
    }
    const news = tAll("dashboard.producer.whats_new.row_title");
    byHref.set(WHATS_NEW_HREF, { key: "whats_new", href: WHATS_NEW_HREF, label: news, haystack: news });
    for (const [key, href] of ACCOUNT_ROWS) {
      const label = tAll(`dashboard.producer.search.account_labels.${key}`);
      byHref.set(`account:${key}`, { key: `account:${key}`, href, // two rows open the security tab
        label, haystack: `${label} ${tAll(`dashboard.producer.search.account_words.${key}`)}` });
    }
    // After the tools, so doing comes before reading. The same list as «מדריכים» on «כלים».
    for (const guide of dashboardGuideRows()) {
      const label = tAll(`dashboard.producer.guides.rows.${guide.key}`);
      byHref.set(guide.href, { key: `guide:${guide.key}`, href: guide.href, label, guide: true, haystack: `${label} ${tAll(`dashboard.producer.search.guide_words.${guide.key}`)}` });
    }
    return [...byHref.values()];
  }, [tItem, tTab, tAll, ordersTab]);
}

const ROW = "flex w-full items-center justify-between gap-3 min-h-touch py-2 text-start text-base text-text hover:text-primary focus-ring";

/**
 * Before she types: up to three guides that fit her shop and the screen she is
 * on, none she already opened. With none left the section goes; «all guides» stays.
 * The rows keep their height while the shop is read, so nothing moves under
 * her finger; a failed read still gives the guides that fit everyone.
 * @param {{ close: () => void }} props
 */
function SuggestedGuides({ close }) {
  const t = useTranslations("dashboard.producer");
  const tGuide = useTranslations("dashboard.producer.guides.rows");
  const pathname = usePathname();
  const { data, error } = useUserApi("/producers/me");
  const headingId = useId();
  const ready = data || error;
  const guides = ready ? suggestedGuides(data, pathname, readGuides()) : [];
  if (ready && !guides.length) return null;
  return (
    <section aria-labelledby={headingId} data-testid="dashboard-search-suggested">
      <p id={headingId} className="pt-2 text-sm font-semibold text-fg-muted">{t("search.suggested_guides")}</p>
      <ul className="divide-y divide-border">
        {ready
          ? guides.map((guide) => (
            <li key={guide.key}>
              <Link href={guide.href} onClick={close} data-testid="dashboard-search-suggestion" className={ROW}>
                {tGuide(guide.key)}
                <CaretLeft size={16} aria-hidden="true" className="ltr:rotate-180 text-fg-muted shrink-0" />
              </Link>
            </li>
          ))
          : Array.from({ length: SUGGESTED_GUIDES }, (_, row) => (
            <li key={row} className="flex min-h-touch items-center" aria-hidden="true"><SkeletonBlock watch={row === 0} className="h-4 w-40 rounded-sm" /></li>
          ))}
      </ul>
    </section>
  );
}

/** A pause this long on a search with no result is a search that failed, not a word half typed. */
const MISS_PAUSE_MS = 1500;

/**
 * The search itself, drawn inside the header's search sheet (Header.jsx).
 * Empty: guides that fit her shop, all the guides and the assistant. Typing: tools and guides, then the
 * assistant with her words, always last.
 * @param {{ label: string, canAsk?: boolean, ordersTab?: boolean, close: () => void, searchSite: (query: string) => void }} props
 */
export default function DashboardSearch({ label, canAsk = false, ordersTab = false, close, searchSite }) {
  const t = useTranslations("dashboard.producer.search");
  const tScope = useTranslations("search.offer_scope");
  const items = useSearchItems(ordersTab);
  const [query, setQuery] = useState("");
  const listId = useId();
  const typed = query.trim();
  const found = typed ? matchDashboardTools(query, items) : [];
  const pathname = usePathname();
  const missed = typed.length > 1 && found.length === 0;
  const counted = useRef(false);
  // Once per opening, and only the screen: what she typed stays with her.
  const countMiss = () => {
    if (!missed || counted.current) return;
    counted.current = true;
    trackEvent("owner_search_no_result", { section: ownerSectionFor(pathname) });
  };
  useEffect(() => {
    if (!missed) return undefined;
    const pause = setTimeout(countMiss, MISS_PAUSE_MS);
    return () => clearTimeout(pause);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- each keystroke starts the pause again
  }, [missed, typed]);
  // A card on the «עריכה» screen she is already on opens through openEditCard.
  const follow = (/** @type {any} */ event, /** @type {string} */ href) => {
    const [path, anchor] = href.split("#");
    close();
    if (!anchor || path !== pathname) return;
    event.preventDefault();
    // After the sheet is gone, so its focus trap does not scroll the page back.
    requestAnimationFrame(() => openEditCard(anchor));
  };
  const ask = () => {
    countMiss();
    close();
    // The sheet's focus trap lets go first.
    requestAnimationFrame(() => openOwnerAssistant(undefined, typed));
  };

  return (
    <div role="search" data-testid="dashboard-search">
      <Input
        type="search"
        label={label}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        startAdornment={<MagnifyingGlass size={18} aria-hidden="true" />}
        aria-controls={listId}
        autoComplete="off"
        maxLength={CHAT_INPUT_MAX}
        data-autofocus
      />
      <p role="status" className="sr-only">
        {typed ? t("count", { count: found.length }) : ""}
      </p>
      <div id={listId} className="mt-1 -mx-1 max-h-[55dvh] overflow-y-auto overscroll-contain divide-y divide-border p-1">
        {typed && found.length === 0 && (
          <p data-testid="dashboard-search-empty" className="py-3 text-base text-fg-muted">{t("none")}</p>
        )}
        {found.length > 0 && (
          <ul data-testid="dashboard-search-results" className="divide-y divide-border">
            {found.map((item) => (
              <li key={item.key}>
                <Link href={item.href} onClick={(event) => follow(event, item.href)} data-testid="dashboard-search-result" className={ROW}>
                  <span className="min-w-0">
                    <span className="block">{item.label}</span>
                    {item.guide && <span className="block text-sm text-fg-muted">{t("guide")}</span>}
                  </span>
                  <CaretLeft size={16} aria-hidden="true" className="ltr:rotate-180 text-fg-muted shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {!typed && canAsk && <SuggestedGuides close={close} />}
        {!typed && (
          <Link href={GUIDES_INDEX_PATH} onClick={close} data-testid="dashboard-search-guides" className={ROW}>
            <span className="flex items-center gap-2"><BookOpenText size={20} aria-hidden="true" className="text-primary shrink-0" />{t("all_guides")}</span>
            <CaretLeft size={16} aria-hidden="true" className="ltr:rotate-180 text-fg-muted shrink-0" />
          </Link>
        )}
        {canAsk && (
          <Pressable type="button" onClick={ask} data-testid="dashboard-search-ask" className={ROW}>
            <span className="flex min-w-0 items-center gap-2">
              <Sparkle size={20} aria-hidden="true" className="text-primary shrink-0" />
              <span className="min-w-0 break-words">{typed ? t("ask_query", { query: typed }) : t("ask")}</span>
            </span>
          </Pressable>
        )}
      </div>
      <Button variant="text" className="-ms-5 underline underline-offset-4" onClick={() => { countMiss(); searchSite(typed); }}>{tScope("site_wide")}</Button>
    </div>
  );
}
