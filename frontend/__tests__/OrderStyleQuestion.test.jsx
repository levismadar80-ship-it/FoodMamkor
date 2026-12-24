/**
 * MEH-4011 — «איך מזמינים אצלכם?» above the order settings. Three answers;
 * a tap fills the settings card (timings, auto-confirm) and the hand-over
 * windows' kind. Nothing is saved until she presses each card's save.
 *
 * States covered: no answer tapped / one tapped / a second tap; the page with
 * 0 / 1 / many hand-over windows; the category default (cakes → coordinated,
 * anything else → fixed hours); the answer read back from saved settings.
 * REUSES: __tests__/OrderSettingsSetupSteps.test.jsx (page mocks and reads).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { role: "producer", producer_id: "p-1" } }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/dashboard/orders/OrderCustomersCard", () => ({ default: () => <div data-testid="customers-card" /> }));

import OrdersPage from "@/app/[locale]/producer/dashboard/orders/page";
import { applyStyle, COORDINATED_CATEGORIES, defaultStyleId, styleOf, ORDER_STYLES } from "@/lib/order-style";
import { CATEGORY_TAXONOMY } from "@/lib/category-taxonomy";

const Q = he.dashboard.producer.orders.style;
const S = he.dashboard.producer.orders.settings;
const SETTINGS = {
  producer_id: "11111111-1111-4111-8111-111111111111",
  alcohol_licensed: false,
  enabled: false,
  business_id_number: "512345678",
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  shabbat_observant: false,
  min_order_agorot: null,
  slot_minutes: 30,
  lead_time_hours: 24,
  cancel_cutoff_hours: 24,
};
const WINDOW = { weekday: 5, start_time: "08:00:00", end_time: "12:00:00", fulfilment: "pickup" };

const intl = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
    {ui}
  </NextIntlClientProvider>
);

function reads({ windows = [], settings = SETTINGS, categories = [] } = {}) {
  apiMock.get.mockImplementation((url) => {
    if (url === "/producers/me/order-settings") return Promise.resolve({ data: settings });
    if (url === "/producers/me/order-windows") return Promise.resolve({ data: { windows } });
    if (url === "/producers/me/product-orders" || url === "/producers/me/product-orders/board") return Promise.resolve({ data: { orders: [], total: 0 } });
    if (url === "/producers/me/products/ordering") return Promise.resolve({ data: { products: [] } });
    if (url === "/producers/me") return Promise.resolve({ data: { id: "p-1", name: "x", slug: "x", categories } });
    return Promise.resolve({ data: null });
  });
}

const answer = (id) => screen.getByTestId(`order-style-${id}`);
const pressed = () => ["hours", "coordinated", "delivery"].filter((id) => answer(id).getAttribute("aria-pressed") === "true");
const leadSelect = () => screen.getByLabelText(S.lead_time);
const kinds = () => screen.getAllByTestId("order-window-row").map((row) => row.querySelectorAll("select")[1].value);

beforeEach(() => {
  apiMock.get.mockReset();
  apiMock.put.mockReset();
});

describe("MEH-4011 — the question on the page", () => {
  it("shows the three answers with their hints", async () => {
    reads();
    render(intl(<OrdersPage />));
    await screen.findByTestId("order-style");
    expect(screen.getByText(Q.title)).toBeTruthy();
    for (const id of ["hours", "coordinated", "delivery"]) {
      expect(answer(id).textContent).toContain(Q[id]);
      expect(answer(id).textContent).toContain(Q[`${id}_hint`]);
    }
  });

  it.each([
    ["a cake designer → by arrangement", [{ slug: "cakes-desserts" }], "coordinated"],
    ["a bakery → set hours", [{ slug: "bakery" }], "hours"],
    ["no category → set hours", [], "hours"],
  ])("not set up (0 windows), %s is marked suggested and nothing is filled", async (_name, categories, id) => {
    reads({ categories });
    render(intl(<OrdersPage />));
    await screen.findByTestId("order-style");
    expect(pressed()).toEqual([]);
    const marks = screen.getAllByTestId("order-style-suggested");
    expect(marks).toHaveLength(1);
    expect(answer(id).contains(marks[0])).toBe(true);
    expect(marks[0].textContent).toBe(Q.suggested);
    // Review, MEH-4011: a guess never fills a value, least of all auto-confirm.
    expect(leadSelect().value).toBe("24");
    expect(screen.getByTestId("orders-auto")).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByText(Q.filled)).toBeNull();
    expect(apiMock.put).not.toHaveBeenCalled();
  });

  it("tapping the suggested answer fills it and takes the mark away", async () => {
    reads({ categories: [{ slug: "bakery" }] });
    render(intl(<OrdersPage />));
    await screen.findByTestId("order-style");
    fireEvent.click(answer("hours"));
    expect(pressed()).toEqual(["hours"]);
    expect(screen.queryByTestId("order-style-suggested")).toBeNull();
    expect(leadSelect().value).toBe("2");
    expect(screen.getByTestId("orders-auto")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText(Q.filled)).toBeTruthy();
  });

  it("set up (1 window) and matching no answer: nothing pressed, nothing filled", async () => {
    reads({ windows: [WINDOW], settings: { ...SETTINGS, enabled: true } });
    render(intl(<OrdersPage />));
    await screen.findByTestId("order-style");
    expect(pressed()).toEqual([]);
    expect(screen.queryByTestId("order-style-suggested")).toBeNull();
    expect(screen.queryByText(Q.filled)).toBeNull();
    expect(leadSelect().value).toBe("24");
  });

  it("many saved delivery windows show «במשלוח» pressed, without filling", async () => {
    const d = { ...WINDOW, fulfilment: "delivery" };
    reads({ windows: [d, { ...d, weekday: 4 }, { ...d, weekday: 3 }], settings: { ...SETTINGS, enabled: true } });
    render(intl(<OrdersPage />));
    await screen.findByTestId("order-style");
    expect(pressed()).toEqual(["delivery"]);
    expect(screen.queryByText(Q.filled)).toBeNull();
    expect(leadSelect().value).toBe("24");
  });

  it("saved settings that match an answer show it pressed, without filling", async () => {
    const saved = { ...SETTINGS, enabled: true, slot_minutes: 120, lead_time_hours: 48, auto_confirm: false };
    reads({ windows: [WINDOW], settings: saved });
    render(intl(<OrdersPage />));
    await screen.findByTestId("order-style");
    expect(pressed()).toEqual(["coordinated"]);
    expect(screen.queryByText(Q.filled)).toBeNull();
  });

  it("a tap fills the settings and every window (many windows); nothing is saved", async () => {
    reads({ windows: [WINDOW, { ...WINDOW, weekday: 4 }, { ...WINDOW, weekday: 3 }], settings: { ...SETTINGS, enabled: true } });
    render(intl(<OrdersPage />));
    await screen.findByTestId("order-style");
    fireEvent.click(answer("delivery"));
    expect(pressed()).toEqual(["delivery"]);
    expect(kinds()).toEqual(["delivery", "delivery", "delivery"]);
    fireEvent.click(answer("hours"));
    expect(kinds()).toEqual(["pickup", "pickup", "pickup"]);
    expect(leadSelect().value).toBe("2");
    expect(document.getElementById("orders-auto")?.textContent).toBe(S.auto_confirm.replace("{count}", "3"));
    expect(apiMock.put).not.toHaveBeenCalled();
  });

  it("a second tap on the same answer puts back a value she changed", async () => {
    reads({ windows: [WINDOW], settings: { ...SETTINGS, enabled: true } });
    render(intl(<OrdersPage />));
    await screen.findByTestId("order-style");
    fireEvent.click(answer("coordinated"));
    fireEvent.change(leadSelect(), { target: { value: "72" } });
    expect(leadSelect().value).toBe("72");
    fireEvent.click(answer("coordinated"));
    expect(leadSelect().value).toBe("48");
  });

  it("0 windows: a new row starts as the answer's kind", async () => {
    reads();
    render(intl(<OrdersPage />));
    await screen.findByTestId("order-style");
    fireEvent.click(answer("delivery"));
    // MEH-4467: «הוספת שעות» lives inside each day row; Sunday's is the first.
    fireEvent.click(screen.getAllByText(he.dashboard.producer.orders.windows.add)[0]);
    expect(kinds()).toEqual(["delivery"]);
  });
});

describe("MEH-4011 — lib/order-style.js", () => {
  it("defaultStyleId", () => {
    expect(defaultStyleId([{ slug: "cooked-to-order" }])).toBe("coordinated");
    expect(defaultStyleId([{ slug: "bakery" }, { slug: "cakes-desserts" }])).toBe("coordinated");
    expect(defaultStyleId([{ slug: "bakery" }])).toBe("hours");
    expect(defaultStyleId(null)).toBe("hours");
  });

  // "catering" sat in the list and matched no business (found 23/12): every
  // slug it names has to be a category that exists.
  it("every made-to-order category is a real one", () => {
    expect(COORDINATED_CATEGORIES.length).toBeGreaterThan(0);
    const real = CATEGORY_TAXONOMY.map((c) => c.slug);
    expect(COORDINATED_CATEGORIES.filter((slug) => !real.includes(slug))).toEqual([]);
  });

  it("styleOf: delivery needs every window to be delivery, and at least one", () => {
    const d = { fulfilment: "delivery" };
    expect(styleOf(SETTINGS, [d, d])).toBe("delivery");
    expect(styleOf(SETTINGS, [d, { fulfilment: "pickup" }])).toBeNull();
    expect(styleOf(SETTINGS, [])).toBeNull();
    expect(styleOf({ slot_minutes: 60, lead_time_hours: 2, auto_confirm: true }, [])).toBe("hours");
    expect(styleOf(null, null)).toBeNull();
  });

  it("applyStyle: auto on fills 3 only when the cap is empty, off gives the field back", () => {
    const on = applyStyle({ auto_confirm: false, cap: "" }, ORDER_STYLES.hours);
    expect(on).toMatchObject({ auto_confirm: true, cap: "3", slot_minutes: 60, lead_time_hours: 2 });
    expect(applyStyle({ auto_confirm: false, cap: "7" }, ORDER_STYLES.hours).cap).toBe("7");
    expect(applyStyle(on, ORDER_STYLES.coordinated)).toMatchObject({ auto_confirm: false, cap: "" });
    const untouched = { auto_confirm: true, cap: "5", slot_minutes: 30 };
    expect(applyStyle(untouched, ORDER_STYLES.delivery)).toEqual(untouched);
  });
});
