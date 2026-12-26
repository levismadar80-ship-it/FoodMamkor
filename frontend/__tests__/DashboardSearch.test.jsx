import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

/**
 * MEH-4037 — «מה תרצו לעשות?», the owner's search in the site header: one local
 * search over the tools that have a dashboard page (business-features.js
 * `dashboard.href`), the tabs and the guides. States: empty (all guides + the
 * assistant) · 0 results («לא מצאנו») · 1 result · many results. The assistant
 * row is last in every one. Escape and focus belong to HeaderSearchSheet.
 */

let pathname = "/producer/dashboard";
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => pathname,
  Link: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));
const { openAssistant } = vi.hoisted(() => ({ openAssistant: vi.fn() }));
vi.mock("@/lib/owner-page-updated", async (orig) => ({ ...(await orig()), openOwnerAssistant: openAssistant }));

const shop = vi.hoisted(() => ({ answer: /** @type {any} */ ({ data: undefined, error: undefined }) }));
vi.mock("@/lib/use-api", () => ({ useUserApi: () => shop.answer }));

const { trackEvent } = vi.hoisted(() => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackEvent }));

import DashboardSearch, { matchDashboardTools, ACCOUNT_ROWS, EDIT_CARDS } from "@/components/producer/DashboardSearch";
import { ANCHOR_TO_KEY } from "@/lib/dashboard-edit-anchors";
import { dashboardGuideRows } from "@/lib/owner-guides";
import { visibleBusinessFeatures } from "@/lib/business-features";

const close = vi.fn();
const searchSite = vi.fn();
function show(props = {}) {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <DashboardSearch canAsk label={he.search.offer_scope.owner_label} close={close} searchSite={searchSite} {...props} />
    </NextIntlClientProvider>,
  );
}
const box = () => screen.getByRole("searchbox", { name: "מה תרצו לעשות?" });
const type = (v) => fireEvent.change(box(), { target: { value: v } });
const results = () => screen.queryAllByTestId("dashboard-search-result");

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); pathname = "/producer/dashboard"; shop.answer = { data: undefined, error: undefined }; });

describe("matchDashboardTools (MEH-4037)", () => {
  const items = [
    { key: "a", href: "/a", label: "קבוצות רכישה", haystack: "קבוצות רכישה" },
    { key: "b", href: "/b", label: "ביקורות", haystack: "ביקורות אמיתיות" },
  ];
  it("every word must match, case and spaces ignored", () => {
    expect(matchDashboardTools("  קבוצות  ", items).map((i) => i.key)).toEqual(["a"]);
    expect(matchDashboardTools("קבוצות ביקורות", items)).toEqual([]);
    expect(matchDashboardTools("", items)).toEqual([]);
  });
});

describe("<DashboardSearch> (MEH-4037)", () => {
  it("empty: a labelled search box, all the guides and the assistant, no results", () => {
    show();
    expect(box()).toBeTruthy();
    expect(screen.getByTestId("dashboard-search-guides")).toHaveAttribute("href", "/about/for-businesses/guides");
    expect(screen.getByTestId("dashboard-search-ask")).toHaveTextContent("לשאול את העוזרת");
    expect(screen.queryByTestId("dashboard-search-results")).toBeNull();
    expect(screen.queryByTestId("dashboard-search-empty")).toBeNull();
  });

  it("one result: a link to the tool's page, and the count is announced", () => {
    show();
    type("כשרות");
    expect(results().map((r) => r.getAttribute("href"))).toEqual(["/producer/dashboard/edit#license"]);
    expect(screen.getByRole("status").textContent).toBe("נמצאה תוצאה אחת");
  });

  it("the tool comes before the guides about it", () => {
    show();
    type("קבוצות רכישה");
    expect(results()[0]).toHaveAttribute("href", "/producer/dashboard/group-buys");
    expect(results().length).toBeGreaterThan(1);
    const names = results().map((r) => r.textContent);
    expect(names.findIndex((n) => n.includes(he.dashboard.producer.search.guide))).toBeGreaterThan(0);
  });

  it("many results: every match is listed", () => {
    show();
    type("אירוע");
    const hrefs = results().map((r) => r.getAttribute("href"));
    expect(hrefs.length).toBeGreaterThan(1);
    expect(hrefs).toContain("/producer/dashboard/events");
    // Hebrew has a dual: exactly two reads «שני», not «2» (ICU `two` branch).
    const expected = hrefs.length === 2 ? "נמצאו שתי תוצאות" : `נמצאו ${hrefs.length} תוצאות`;
    expect(screen.getByRole("status").textContent).toBe(expected);
  });

  it("the tabs are found by what is inside them", () => {
    show();
    type("שעות");
    expect(results().map((r) => r.getAttribute("href"))).toContain("/producer/dashboard/edit");
  });

  it("0 results: «לא מצאנו», and the assistant opens with the words typed", async () => {
    show();
    type("זזזזז");
    expect(results()).toHaveLength(0);
    expect(screen.getByTestId("dashboard-search-empty")).toHaveTextContent("לא מצאנו תוצאות.");
    fireEvent.click(screen.getByTestId("dashboard-search-ask"));
    expect(close).toHaveBeenCalledOnce();
    await waitFor(() => expect(openAssistant).toHaveBeenCalledWith(undefined, "זזזזז"));
  });

  it("without the assistant: no row for it", () => {
    show({ canAsk: false });
    type("זזזזז");
    expect(screen.queryByTestId("dashboard-search-ask")).toBeNull();
  });

  it("the assistant is the last row after many results too", () => {
    show();
    type("משלוח");
    expect(results().length).toBeGreaterThan(1);
    const ask = screen.getByTestId("dashboard-search-ask");
    expect(results().at(-1).compareDocumentPosition(ask) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ask).toHaveTextContent("״משלוח״");
  });

  it("a result closes the sheet; «חיפוש בכל האתר» carries the words", () => {
    show();
    type("משלוח");
    fireEvent.click(results()[0]);
    expect(close).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: he.search.offer_scope.site_wide }));
    expect(searchSite).toHaveBeenCalledWith("משלוח");
  });

  it("every guide on «כלים» is found by its own title, marked as a guide, in both languages", () => {
    const rows = dashboardGuideRows();
    expect(rows.length).toBeGreaterThan(10);
    for (const [locale, m] of [["he", he], ["en", en]]) {
      const { unmount } = render(
        <NextIntlClientProvider locale={locale} messages={m}>
          <DashboardSearch label="x" close={close} searchSite={searchSite} />
        </NextIntlClientProvider>,
      );
      for (const row of rows) {
        expect(m.dashboard.producer.search.guide_words[row.key], `${locale} ${row.key}`).toBeTruthy();
        fireEvent.change(screen.getByRole("searchbox"), { target: { value: m.dashboard.producer.guides.rows[row.key] } });
        const hit = results().find((r) => r.getAttribute("href") === row.href);
        expect(hit, `${locale} ${row.key}`).toBeTruthy();
        expect(hit).toHaveTextContent(m.dashboard.producer.search.guide);
      }
      unmount();
    }
  });

  it("a question in her words finds the guide: «איך מצלמים»", () => {
    show();
    type("איך מצלמים");
    expect(results().map((r) => r.getAttribute("href"))).toContain("/about/for-businesses/guides/product-photography");
  });

  it("every live tool with a dashboard page can be found by its own name", () => {
    show();
    const tools = visibleBusinessFeatures().filter((f) => f.dashboard?.href);
    expect(tools.length).toBeGreaterThan(5); // the registry, not this file, decides the list
    for (const f of tools) {
      type(he.business_features.items[f.id].label);
      expect(results().map((r) => r.getAttribute("href")), f.id).toContain(f.dashboard.href);
    }
  });
  it("a tool is found by its tile title and line too, and shows its name", () => {
    show();
    const tools = visibleBusinessFeatures().filter((f) => f.dashboard?.href && f.status === "live");
    let checked = 0;
    for (const f of tools) {
      const copy = he.business_features.items[f.id];
      const label = copy.label.toLocaleLowerCase();
      const extra = `${copy.tile_title || ""} ${copy.tile_line || ""}`.split(/\s+/)
        .find((w) => w.length > 3 && !label.includes(w.toLocaleLowerCase()));
      if (!extra) continue;
      type(extra);
      expect(results().map((r) => r.getAttribute("href")), `${f.id}: ${extra}`).toContain(f.dashboard.href);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0); // at least one tool has a tile word its label lacks
  });

  it("two entries on one page give one result, under the page's name", () => {
    show();
    type(he.business_features.items.follower_updates.label);
    const insights = results().filter((r) => r.getAttribute("href") === "/producer/dashboard/insights");
    expect(insights).toHaveLength(1);
    expect(insights[0].textContent).toBe(he.dashboard.producer.search.tabs.insights);
  });

  // Found on the preview 30/11: «הזמנות» answered «לא מצאנו» while the tab sat one tap away.
  it("the «הזמנות» tab is found when it is shown, and not when it is hidden", () => {
    const orders = () => results().filter((r) => r.getAttribute("href") === "/producer/dashboard/orders");
    const { unmount } = show({ ordersTab: true });
    type("הזמנות");
    expect(orders()).toHaveLength(1);
    expect(orders()[0].textContent).toBe(he.dashboard.producer.search.tabs.orders);
    unmount();
    show({ ordersTab: false });
    type("הזמנות");
    expect(orders()).toHaveLength(0);
  });
});

// MEH-4055: Meshek 24 asked where to add a delivery message (30/11); «משלוח»
// answered «לא מצאנו» because the delivery settings are an «עריכה» card.
describe("«עריכה» cards in the search (MEH-4055)", () => {
  const hrefs = () => results().map((r) => r.getAttribute("href"));
  const get = (path) => path.split(".").reduce((o, k) => o?.[k], he);

  it("«משלוח» finds the delivery card, by its deep link and its own title", () => {
    show();
    type("משלוח");
    const hit = results().find((r) => r.getAttribute("href") === "/producer/dashboard/edit#delivery");
    expect(hit).toBeTruthy();
    expect(hit.textContent).toBe(he.dashboard.producer.delivery.heading);
  });

  it("the owner's own words reach the delivery card: «משלוח חינם», «מינימום», «אזור»", () => {
    show();
    for (const q of ["משלוח חינם", "מינימום", "אזור"]) {
      type(q);
      expect(hrefs(), q).toContain("/producer/dashboard/edit#delivery");
    }
  });

  it("on «עריכה» itself the card opens in place, the second time too", async () => {
    pathname = "/producer/dashboard/edit";
    const heard = vi.fn();
    window.addEventListener("hashchange", heard);
    show();
    type("כשרות");
    for (const times of [1, 2]) {
      expect(fireEvent.click(results()[0])).toBe(false); // the router does not follow the link
      await waitFor(() => expect(heard).toHaveBeenCalledTimes(times));
      expect(window.location.hash).toBe("#license");
    }
    window.removeEventListener("hashchange", heard);
    window.history.replaceState(null, "", "/");
  });

  it("every card opens through a registered deep link and has a title and words", () => {
    expect(EDIT_CARDS.length).toBeGreaterThan(10);
    for (const [anchor, titleKey] of EDIT_CARDS) {
      expect(ANCHOR_TO_KEY[anchor], anchor).toBeTruthy();
      expect(typeof get(titleKey), titleKey).toBe("string");
      expect(he.dashboard.producer.search.card_words[anchor], anchor).toBeTruthy();
    }
  });

  // Written out by hand, not read from EDIT_CARDS: a card pointed at the wrong
  // anchor (hours → #delivery) passes every check that derives from the list.
  it("each word opens the card it names", () => {
    show();
    const cases = [
      ["שעות פתיחה", "hours"],
      ["תמונות", "images"],
      ["מחירים", "pricing"],
      ["כשרות", "license"],
      ["שם העסק", "business-name"],
    ];
    for (const [q, anchor] of cases) {
      type(q);
      expect(hrefs(), q).toContain(`/producer/dashboard/edit#${anchor}`);
    }
  });

  it("in English too: «delivery» finds the delivery card by its English title", () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <DashboardSearch canAsk label={en.search.offer_scope.owner_label} close={close} searchSite={searchSite} />
      </NextIntlClientProvider>,
    );
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "free delivery" } });
    const hit = results().find((r) => r.getAttribute("href") === "/producer/dashboard/edit#delivery");
    expect(hit?.textContent).toBe(en.dashboard.producer.delivery.heading);
  });

  it("every card is found by its own title", () => {
    show();
    for (const [anchor, titleKey] of EDIT_CARDS) {
      type(get(titleKey));
      expect(hrefs(), anchor).toContain(`/producer/dashboard/edit#${anchor}`);
    }
  });
});

// The account is outside the dashboard, and an owner looks for it here too.
describe("her account in the search (MEH-4467)", () => {
  it.each([
    ["לשנות סיסמה", "/settings?tab=security"],
    ["סיסמא", "/settings?tab=security"],
    ["כניסה", "/settings?tab=security"],
    ["אימייל", "/settings#email-change"],
    ["לשנות מייל", "/settings#email-change"],
    ["פרופיל", "/settings"],
    ["למחוק חשבון", "/settings?tab=security"],
    ["התראות", "/producer/dashboard/orders"],
    ["מה חדש", "/producer/dashboard/whats-new"],
  ])("«%s» leads to %s", (words, href) => {
    show({ ordersTab: true });
    type(words);
    expect(results().map((r) => r.getAttribute("href"))).toContain(href);
  });

  it("every account row has its own label, in both languages, and is found by it", () => {
    for (const messages of [he, en]) {
      const { account_labels: labels, account_words: words } = messages.dashboard.producer.search;
      expect(Object.keys(labels)).toEqual(ACCOUNT_ROWS.map(([key]) => key));
      expect(Object.keys(words)).toEqual(Object.keys(labels));
    }
    show();
    for (const [key, href] of ACCOUNT_ROWS) {
      const label = he.dashboard.producer.search.account_labels[key];
      type(label);
      expect(results().find((r) => r.textContent === label)).toHaveAttribute("href", href);
    }
  });
});

describe("guides offered before she types (MEH-4467)", () => {
  const suggestions = () => screen.queryAllByTestId("dashboard-search-suggestion");

  it("reading the shop: three rows wait; read: three links; typing hides them", () => {
    const { unmount } = show();
    expect(within(screen.getByTestId("dashboard-search-suggested")).getAllByRole("listitem", { hidden: true })).toHaveLength(3);
    expect(suggestions()).toHaveLength(0);
    unmount();
    shop.answer = { data: { images: [], products: [{}] } };
    show();
    expect(suggestions()).toHaveLength(3);
    expect(suggestions()[0]).toHaveTextContent("איך לצלם את המוצרים");
    type("כשרות");
    expect(screen.queryByTestId("dashboard-search-suggested")).toBeNull();
  });

  it("a failed read still offers guides", () => {
    shop.answer = { error: new Error("no answer") };
    show();
    expect(suggestions()).toHaveLength(3);
  });

  it("without a business: none", () => {
    show({ canAsk: false });
    expect(screen.queryByTestId("dashboard-search-suggested")).toBeNull();
  });
});

describe("a search that found nothing is counted (26/12)", () => {
  const MISS = ["owner_search_no_result", { section: "/producer/dashboard" }];

  it("after a pause, once per opening, without her words", () => {
    vi.useFakeTimers();
    try {
      show();
      type("קקטוס");
      expect(trackEvent).not.toHaveBeenCalled();
      vi.advanceTimersByTime(2000);
      type("קקטוסים");
      vi.advanceTimersByTime(2000);
      expect(trackEvent.mock.calls).toEqual([MISS]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a word half typed on the way to a result is not", () => {
    vi.useFakeTimers();
    try {
      show();
      type("קקטוס");
      vi.advanceTimersByTime(500);
      type("כשרות");
      vi.advanceTimersByTime(3000);
      expect(trackEvent).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("asking the assistant right away counts it too; with a result it does not", () => {
    show();
    type("כשרות");
    fireEvent.click(screen.getByTestId("dashboard-search-ask"));
    expect(trackEvent).not.toHaveBeenCalled();
    type("קקטוס");
    fireEvent.click(screen.getByTestId("dashboard-search-ask"));
    expect(trackEvent.mock.calls).toEqual([MISS]);
  });
});

describe("guides already opened (26/12)", () => {
  const suggested = () => screen.queryAllByTestId("dashboard-search-suggestion").map((row) => row.getAttribute("href"));

  it("are not offered again; with none left the section goes and «all guides» stays", () => {
    shop.answer = { data: { products: [], images: [], status: "approved" }, error: undefined };
    const { unmount } = show();
    const [first] = suggested();
    unmount();
    localStorage.setItem("mehamakor.guides_read", JSON.stringify([first]));
    const { unmount: closeAgain } = show();
    expect(suggested()).toHaveLength(3);
    expect(suggested()).not.toContain(first);
    closeAgain();
    localStorage.setItem("mehamakor.guides_read", JSON.stringify(dashboardGuideRows().map((row) => row.href)));
    show();
    expect(screen.queryByTestId("dashboard-search-suggested")).toBeNull();
    expect(screen.getByTestId("dashboard-search-guides")).toBeTruthy();
  });
});
