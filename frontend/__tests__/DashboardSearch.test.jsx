import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

/**
 * MEH-4037 — «מה תרצו לעשות?» on the dashboard home: one local search over the
 * tools that have a dashboard page (business-features.js `dashboard.href`) and
 * the three tabs. States: closed (empty query, no list) · 0 results («לא
 * מצאנו» + ask the assistant) · 1 result · many results. Escape closes.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));
const { openAssistant } = vi.hoisted(() => ({ openAssistant: vi.fn() }));
vi.mock("@/lib/owner-page-updated", async (orig) => ({ ...(await orig()), openOwnerAssistant: openAssistant }));

import DashboardSearch, { matchDashboardTools, EDIT_CARDS } from "@/components/producer/DashboardSearch";
import { ANCHOR_TO_KEY } from "@/lib/dashboard-edit-anchors";
import { visibleBusinessFeatures } from "@/lib/business-features";

function show(props = {}) {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <DashboardSearch canAsk {...props} />
    </NextIntlClientProvider>,
  );
}
const box = () => screen.getByRole("searchbox", { name: "מה תרצו לעשות?" });
const type = (v) => fireEvent.change(box(), { target: { value: v } });
const results = () => screen.queryAllByTestId("dashboard-search-result");

beforeEach(() => openAssistant.mockClear());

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
  it("closed: a labelled search box and no list", () => {
    show();
    expect(box()).toBeTruthy();
    expect(screen.queryByTestId("dashboard-search-results")).toBeNull();
    expect(screen.queryByTestId("dashboard-search-empty")).toBeNull();
  });

  it("one result: a link to the tool's page, and the count is announced", () => {
    show();
    type("קבוצות רכישה");
    expect(results()).toHaveLength(1);
    expect(results()[0].getAttribute("href")).toBe("/producer/dashboard/group-buys");
    expect(screen.getByRole("status").textContent).toBe("נמצא כלי אחד");
  });

  it("many results: every match is listed", () => {
    show();
    type("אירוע");
    const hrefs = results().map((r) => r.getAttribute("href"));
    expect(hrefs.length).toBeGreaterThan(1);
    expect(hrefs).toContain("/producer/dashboard/events");
    // Hebrew has a dual: exactly two reads «שני», not «2» (ICU `two` branch).
    const expected = hrefs.length === 2 ? "נמצאו שני כלים" : `נמצאו ${hrefs.length} כלים`;
    expect(screen.getByRole("status").textContent).toBe(expected);
  });

  it("the tabs are found by what is inside them", () => {
    show();
    type("שעות");
    expect(results().map((r) => r.getAttribute("href"))).toContain("/producer/dashboard/edit");
  });

  it("0 results: «לא מצאנו» and a button that opens the assistant", () => {
    show();
    type("זזזזז");
    expect(results()).toHaveLength(0);
    const empty = screen.getByTestId("dashboard-search-empty");
    expect(empty.textContent).toContain("לא מצאנו כלי כזה");
    fireEvent.click(within(empty).getByRole("button", { name: "לשאול את העוזרת" }));
    expect(openAssistant).toHaveBeenCalledTimes(1);
  });

  it("0 results without the assistant: no button", () => {
    show({ canAsk: false });
    type("זזזזז");
    expect(within(screen.getByTestId("dashboard-search-empty")).queryByRole("button")).toBeNull();
  });

  it("Escape clears the box and closes the list", () => {
    show();
    type("קבוצות");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(box().value).toBe("");
    expect(screen.queryByTestId("dashboard-search-results")).toBeNull();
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
        <DashboardSearch canAsk />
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
