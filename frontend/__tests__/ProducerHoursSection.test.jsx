/**
 * MEH-2803 — the business page says its hours ONCE: one «שעות» section, each
 * set under its own label (Google Business Profile «More hours»), one set when
 * the two are identical.
 *
 * Rendered through the REAL ProducerSections + OrderWindowStrip
 * under the real NextIntlClientProvider + he.json, so a missing key reds the
 * run (onError is collected, not swallowed) and the page text is the text a
 * visitor reads.
 *
 * Cells (CLAUDE.md 5-state rule, state × disclosure is a MATRIX):
 *   orders-only / store-only / both-different / both-identical / neither
 *   × closed / open.
 * Plus guard 11 («one fact, one place») and the demo-seed shape.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

vi.mock("next/image", () => ({ default: (p) => <img alt={p.alt} src={p.src} /> }));
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="minimap" /> }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => new Promise(() => {})) } }));
vi.mock("@/app/[locale]/producer/[id]/components/ProducerActivities", () => ({ default: () => null }));
vi.mock("@/lib/cloudinary", async (importOriginal) => ({
  ...(await importOriginal()),
  optimizeCloudinary: (u) => u,
}));
vi.mock("@phosphor-icons/react", () => {
  const Icon = () => <span />;
  return {
    ShoppingBag: Icon, // MEH-4000
    Leaf: Icon, SealCheck: Icon, Truck: Icon, Package: Icon, Certificate: Icon, Carrot: Icon,
    GrainsSlash: Icon, Barn: Icon, Medal: Icon, HandHeart: Icon, DropSlash: Icon, Cube: Icon,
    Clock: Icon, Storefront: Icon, CaretLeft: Icon, MapPin: Icon, WhatsappLogo: Icon, X: Icon,
    Phone: Icon, Globe: Icon, EnvelopeSimple: Icon, InstagramLogo: Icon, FacebookLogo: Icon,
    Receipt: Icon, CalendarCheck: Icon, CaretDown: Icon, CaretUp: Icon,
    Info: Icon, // MEH-2999: fine-print icon
    Basket: Icon, ShoppingBagOpen: Icon, UsersThree: Icon, CalendarBlank: Icon, CookingPot: Icon, NavigationArrow: Icon, // MEH-3824: offer-switch icons (lib/chip-icons.js)
  };
});
vi.mock("@/components/DeliveryBlock", () => ({ default: () => <div data-testid="delivery" /> }));
vi.mock("@/components/ReviewsSection", () => ({ default: () => <div data-testid="reviews" /> }));
vi.mock("@/components/DirectoryDisclaimer", () => ({ default: () => <div data-testid="disclaimer" /> }));
vi.mock("@/components/ReportButton", () => ({ default: () => <div data-testid="report" /> }));
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/ProducerCard", () => ({ default: () => null }));
vi.mock("@/components/public/RecipeCard", () => ({ default: () => null }));
vi.mock("@/components/FadeInSection", () => ({
  default: ({ children, ...rest }) => <section {...rest}>{children}</section>,
  REVEAL_PRESET: {},
}));

import ProducerSections from "@/app/[locale]/producer/[id]/components/ProducerSections";
import { ProducerHoursSection } from "@/app/[locale]/producer/[id]/components/OrderWindowStrip";

const HOURS = he.producer.detail.hours ?? {};
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const range = (open, close) => [{ open, close }];
const everyDay = (open, close) => Object.fromEntries(DAYS.map((d) => [d, range(open, close)]));
// Same seven days as a store-hours string. Every day open, so the collapsed
// OpeningHours row («היום · …») shows a range whatever day the suite runs on.
const EVERY_DAY_STORE = "Sun-Sat 07:00-14:00";
const PIN = { kind: "branch", is_primary: true, lat: 32, lng: 34, precision: "exact", id: 1 };

// The demo business (backend/scripts/seed_demo_business.py): Friday differs.
const SEED_ORDER_WINDOW = {
  ...Object.fromEntries(DAYS.slice(0, 5).map((d) => [d, range("07:00", "14:00")])),
  friday: [
    { open: "06:30", close: "10:00" },
    { open: "11:00", close: "13:00" },
  ],
};
const SEED_STORE = "א'-ה' 07:00-14:00, ו' 06:30-13:00";

function renderPage(extra) {
  const onError = vi.fn();
  const utils = render(
    <NextIntlClientProvider locale="he" messages={he} onError={onError}>
      <ProducerSections
        producer={{
          id: 7,
          name: "חוות",
          slug: "h",
          description: "תיאור",
          products: [],
          offers_delivery: false,
          delivery_areas: [],
          categories: [],
          ...extra,
        }}
        events={[]}
        similarProducers={[]}
       
        reviewsContainerRef={{ current: null }}
        reviewsVisible={true}
      />
    </NextIntlClientProvider>,
  );
  return { onError, ...utils };
}

const sets = () => screen.queryAllByTestId("hours-set");
const labelOf = (set) => set.querySelector("h3")?.textContent;
const occurrences = (text, needle) => text.split(needle).length - 1;

describe("«שעות» — one fact, one place (MEH-2803 guard 11)", () => {
  it("identical order window + store hours → ONE set, and each time range is said once", () => {
    renderPage({
      order_window: everyDay("07:00", "14:00"),
      opening_hours: EVERY_DAY_STORE,
      has_physical_location: true,
      locations: [PIN],
    });
    // The row's own line («היום פתוח למבקרים …») sits above the details and is
    // what a closed row says; the details themselves say each range once.
    const details = screen.getByTestId("producer-hours");
    // Split so a red names the defect: the duplicate first, the structure second.
    expect(occurrences(details.textContent, "7:00–14:00"), "\"7:00–14:00\" in the details").toBe(1);
    expect(sets()).toHaveLength(1);
    expect(labelOf(sets()[0])).toBe(HOURS.label_both);
  });
});

describe("«שעות» states × disclosure (MEH-2803)", () => {
  it("orders-only, closed: one section, one «מקבלים הזמנות» set, no location section", () => {
    const { onError } = renderPage({
      order_window: Object.fromEntries(DAYS.slice(0, 5).map((d) => [d, range("09:00", "14:00")])),
    });
    expect(screen.getAllByRole("heading", { name: HOURS.heading })).toHaveLength(1);
    expect(sets().map(labelOf)).toEqual([HOURS.label_orders]);
    expect(screen.queryByTestId("order-window-week")).toBeNull();
    expect(document.querySelector("#section-location")).toBeNull();
    expect(onError).not.toHaveBeenCalled();
  });

  it("orders-only, open: the full week replaces the summary inside the same set", () => {
    renderPage({
      order_window: Object.fromEntries(DAYS.slice(0, 5).map((d) => [d, range("09:00", "14:00")])),
    });
    fireEvent.click(screen.getByTestId("order-window-week-toggle"));
    const set = sets()[0];
    expect(within(set).getByTestId("order-window-week")).toBeTruthy();
    expect(within(set).getAllByTestId("order-window-week-row")).toHaveLength(5);
    expect(within(set).queryAllByTestId("order-window-schedule-row")).toHaveLength(0);
  });

  it("store-only, closed: one «פתוח למבקרים» set with today's row; location keeps city + map, no hours card", () => {
    renderPage({
      opening_hours: EVERY_DAY_STORE,
      has_physical_location: true,
      city: "חיפה",
      locations: [PIN],
    });
    expect(sets().map(labelOf)).toEqual([HOURS.label_visit]);
    // Option ב׳ (07/11): the visit set shows its week at once, like the orders
    // set — not a collapsed «היום · …» row that on a closed day says only «סגור».
    const visitRows = within(sets()[0]).getAllByTestId("visit-hours-schedule-row");
    expect(visitRows).toHaveLength(1);
    expect(visitRows[0].textContent).toContain("7:00–14:00");
    expect(screen.queryByTestId("hours-toggle")).toBeNull();
    const location = document.querySelector("#section-location");
    expect(location).toBeTruthy();
    // The map waits for the row to open, in its held box (Leaflet cannot size
    // itself inside a closed row).
    expect(within(location).queryByTestId("minimap")).toBeNull();
    fireEvent.click(screen.getByTestId("info-location-toggle"));
    expect(within(location).getByTestId("minimap")).toBeTruthy();
    expect(within(location).getByText("חיפה")).toBeTruthy();
    expect(within(location).queryByTestId("hours-toggle")).toBeNull();
    expect(within(location).queryByTestId("location-no-hours")).toBeNull();
  });

  it("MEH-2447: by arrangement with hours → «ביקור בתיאום מראש» set + the arrangement line", () => {
    renderPage({
      opening_hours: EVERY_DAY_STORE,
      has_physical_location: true,
      by_arrangement: true,
      city: "חיפה",
      locations: [PIN],
    });
    expect(sets().map(labelOf)).toEqual([HOURS.label_visit_arranged]);
    const location = document.querySelector("#section-location");
    expect(within(location).getByTestId("location-by-arrangement")).toBeTruthy();
    expect(within(location).queryByTestId("location-no-hours")).toBeNull();
  });

  it("store-only, open: the weekly table opens inside the set", () => {
    renderPage({ opening_hours: EVERY_DAY_STORE });
    fireEvent.click(screen.getByTestId("visit-hours-week-toggle"));
    const set = sets()[0];
    expect(within(set).getAllByTestId("visit-hours-week-row")).toHaveLength(7);
    expect(within(set).queryAllByTestId("visit-hours-schedule-row")).toHaveLength(0);
  });

  it("store hours with no location: the «שעות» section renders and the location section does not", () => {
    renderPage({ opening_hours: EVERY_DAY_STORE, has_physical_location: false, locations: [] });
    expect(sets()).toHaveLength(1);
    expect(document.querySelector("#section-location")).toBeNull();
  });

  // Design pass 09/12 (Sapir chose it): two readable weekly sets that differ
  // are ONE table — a row per day, a column per set — not two cards.
  it("both-different (the demo seed, Friday differs): one table, matching days merged, orders column first", () => {
    const { onError } = renderPage({
      order_window: SEED_ORDER_WINDOW,
      opening_hours: SEED_STORE,
      has_physical_location: true,
      locations: [PIN],
    });
    expect(sets()).toHaveLength(0);
    const table = screen.getByTestId("hours-table");
    const heads = within(table).getAllByRole("columnheader").map((h) => h.textContent);
    expect(heads).toEqual([HOURS.label_orders, HOURS.label_visit]);
    // Closed: Sunday–Thursday match in both columns → one row; Friday its own.
    const merged = within(table).getAllByTestId("hours-table-row");
    expect(merged.map((r) => [r.dataset.day, r.dataset.dayTo])).toEqual([["0", "4"], ["5", undefined]]);
    expect(merged[0].children[1].textContent).toContain("7:00–14:00");
    // Open: «כל השבוע» shows a row per day (MEH-1917's second layer).
    const toggle = within(table.parentElement.parentElement).getByTestId("hours-table-week-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const rows = within(table).getAllByTestId("hours-table-row");
    expect(rows.map((r) => r.dataset.day)).toEqual(["0", "1", "2", "3", "4", "5"]);
    const [, orders, visit] = rows[5].children; // Friday: day · orders · visit
    expect(orders.textContent).toContain("6:30–10:00");
    expect(orders.textContent).toContain("11:00–13:00");
    expect(visit.textContent).toContain("6:30–13:00");
    expect(rows[0].children[1].textContent).toContain("7:00–14:00");
    expect(screen.queryByTestId("hours-raw")).toBeNull();
    expect(screen.getAllByRole("heading", { name: HOURS.heading })).toHaveLength(1);
    expect(onError).not.toHaveBeenCalled();
  });

  // The daily list order (MEH-4467) put a business with this table in front of
  // e2e spec 57: «היום» came in only after the page was drawn.
  it("«היום» is in the server HTML, so it does not arrive after the first frame", () => {
    expect(occurrences(renderToString(
      <NextIntlClientProvider locale="he" messages={he}>
        <ProducerHoursSection
          producer={{
            id: 7,
            name: "חוות",
            order_window: { ...SEED_ORDER_WINDOW, saturday: range("09:00", "12:00") },
            opening_hours: SEED_STORE,
          }}
        />
      </NextIntlClientProvider>,
    ), 'data-testid="hours-table-today-chip"')).toBe(1);
  });

  it("a day only one set is open: «סגור» in the other column", () => {
    renderPage({
      order_window: { ...SEED_ORDER_WINDOW, saturday: range("09:00", "12:00") },
      opening_hours: SEED_STORE,
    });
    fireEvent.click(screen.getByTestId("hours-table-week-toggle"));
    const rows = within(screen.getByTestId("hours-table")).getAllByTestId("hours-table-row");
    const sat = rows.find((r) => r.dataset.day === "6");
    expect(sat.children[1].textContent).toContain("9:00–12:00");
    expect(sat.children[2].textContent).toBe(he.opening_hours.closed_day);
    // Seven rows, so today is one of them whatever the day: marked in words.
    const today = rows.filter((r) => r.dataset.today === "true");
    expect(today).toHaveLength(1);
    expect(within(today[0]).getByTestId("hours-table-today-chip").textContent).toBe(
      he.producer.detail.order_window.today,
    );
    // The product page wraps its content in `overflow-wrap:anywhere`, which lets
    // a table cell shrink until «היום» breaks into «היו» / «ם» (PR 6576, VRT).
    // jsdom has no layout, so the guard is the class that forbids the break.
    const chipClass = within(today[0]).getByTestId("hours-table-today-chip").className;
    expect(chipClass).toContain("whitespace-nowrap");
  });

  // 5-state: no day merges (every row already its own day) → no «כל השבוע».
  it("no two neighbouring days match: a row per day and no week toggle", () => {
    renderPage({
      order_window: { sunday: range("08:00", "12:00"), tuesday: range("08:00", "12:00") },
      opening_hours: "א' 09:00-13:00, ג' 10:00-14:00",
    });
    const rows = within(screen.getByTestId("hours-table")).getAllByTestId("hours-table-row");
    expect(rows.map((r) => r.dataset.day)).toEqual(["0", "2"]);
    expect(screen.queryByTestId("hours-table-week-toggle")).toBeNull();
  });

  it("a business with stored special dates keeps the two cards (no layout swap after mount)", () => {
    renderPage({
      order_window: SEED_ORDER_WINDOW,
      opening_hours: SEED_STORE,
      special_hours: { "2020-01-01": { ranges: [] } }, // past: never listed, still decides the layout
    });
    expect(screen.queryByTestId("hours-table")).toBeNull();
    expect(sets().map(labelOf)).toEqual([HOURS.label_orders, HOURS.label_visit]);
  });

  it("a store string that parses to no well-formed range keeps its card, shown as typed", () => {
    // English grammar does not check close > open; the shared card drops such
    // ranges (normalizeDayEntries), so without the fallback the whole
    // «פתוח למבקרים» card would vanish (review on #4128).
    renderPage({ opening_hours: "Sun-Sat 22:00-02:00" });
    expect(sets().map(labelOf)).toEqual([HOURS.label_visit]);
    expect(within(sets()[0]).getByTestId("hours-raw").textContent).toContain("22:00-02:00");
  });

  it("one overnight day in a good week is shown as typed, not dropped or «סגור» (MEH-4467)", () => {
    renderPage({ opening_hours: "Sun-Wed 10:00-18:00, Thu 18:00-02:00" });
    expect(sets().map(labelOf)).toEqual([HOURS.label_visit]);
    expect(within(sets()[0]).getByTestId("hours-raw").textContent).toContain("18:00-02:00");
  });

  it("beside different ordering hours the overnight day is not a «סגור» cell either (MEH-4467)", () => {
    renderPage({
      order_window: SEED_ORDER_WINDOW,
      opening_hours: "Sun-Wed 10:00-18:00, Thu 18:00-02:00",
      has_physical_location: true,
      locations: [PIN],
    });
    expect(screen.queryByTestId("hours-table")).toBeNull();
    expect(screen.getByTestId("hours-raw").textContent).toContain("18:00-02:00");
  });

  it("a closed day is simply absent from the visit card — never a lone «סגור» row (option ב׳)", () => {
    renderPage({ opening_hours: SEED_STORE });
    const set = sets()[0];
    const text = set.textContent;
    expect(within(set).getAllByTestId("visit-hours-schedule-row")).toHaveLength(2);
    expect(text).not.toContain("שבת");
    expect(text).not.toContain("סגור");
  });

  it("an unparseable store string is never merged: both sets, the store set shows the text as typed", () => {
    renderPage({ order_window: everyDay("07:00", "14:00"), opening_hours: "בתיאום מראש" });
    expect(sets().map(labelOf)).toEqual([HOURS.label_orders, HOURS.label_visit]);
    expect(within(sets()[1]).getByTestId("hours-raw").textContent).toContain("בתיאום מראש");
  });

  it("both-identical, closed: one «הזמנות וביקור במקום» set rendered with the order-window card", () => {
    renderPage({ order_window: everyDay("07:00", "14:00"), opening_hours: EVERY_DAY_STORE });
    expect(sets()).toHaveLength(1);
    expect(labelOf(sets()[0])).toBe(HOURS.label_both);
    expect(within(sets()[0]).getByTestId("order-window-schedule")).toBeTruthy();
    expect(screen.queryByTestId("hours-toggle")).toBeNull();
  });

  it("identical weeks but an upcoming special date → NOT merged (an order override is not a visit fact)", () => {
    // Clock pinned so «upcoming» is deterministic: Sunday 01/11/2026 10:00 Israel.
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-11-01T08:00:00Z") });
    try {
      renderPage({
        order_window: everyDay("07:00", "14:00"),
        opening_hours: EVERY_DAY_STORE,
        special_hours: { "2026-11-20": { ranges: [], note: "סגור להזמנות" } },
      });
      expect(sets().map(labelOf)).toEqual([HOURS.label_orders, HOURS.label_visit]);
      expect(within(sets()[0]).getByTestId("order-window-special")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("both-identical with merged days, open: the disclosure still works in the merged set", () => {
    const weekdays = Object.fromEntries(DAYS.slice(0, 5).map((d) => [d, range("09:00", "14:00")]));
    renderPage({ order_window: weekdays, opening_hours: "א׳–ה׳ 9:00–14:00" });
    expect(sets()).toHaveLength(1);
    fireEvent.click(screen.getByTestId("order-window-week-toggle"));
    expect(within(sets()[0]).getAllByTestId("order-window-week-row")).toHaveLength(5);
  });

  it("neither: no «שעות» heading and no set at all", () => {
    renderPage({ has_physical_location: true, locations: [PIN] });
    expect(screen.queryByRole("heading", { name: HOURS.heading ?? "שעות" })).toBeNull();
    expect(sets()).toHaveLength(0);
    // The location still renders, with its no-hours note.
    expect(screen.getByTestId("location-no-hours")).toBeTruthy();
  });

  it("the order-window subtitle that restated its heading is gone", () => {
    const { container } = renderPage({ order_window: everyDay("07:00", "14:00") });
    expect(container.textContent).not.toContain("הימים והשעות שבהם בית העסק מקבל הזמנות");
    expect(he.producer.detail.order_window.schedule_subtitle).toBeUndefined();
  });

  it("the four strings are the approved wording (COPY_BANK §14)", async () => {
    const en = (await import("@/messages/en.json")).default;
    expect(he.producer.detail.hours).toEqual({
      heading: "שעות",
      label_orders: "מקבלים הזמנות",
      label_visit: "פתוח למבקרים",
      // MEH-2447: the visit set's header when the owner answered «בתיאום מראש».
      label_visit_arranged: "ביקור בתיאום מראש",
      label_both: "הזמנות וביקור במקום",
    });
    expect(en.producer.detail.hours).toEqual({
      heading: "Hours",
      label_orders: "Taking orders",
      label_visit: "Open to visitors",
      label_visit_arranged: "Visits by arrangement",
      label_both: "Orders and visits",
    });
  });
});

// MEH-2810: moved from HoursTextFreeText.test.jsx, which rendered the deleted
// components/OpeningHours.jsx. The free-text cases of MEH-2604 / MEH-2803 now
// run against the card the page actually shows.
describe("«פתוח למבקרים» — free-text store hours (MEH-2604, moved in MEH-2810)", () => {
  const UNREADABLE = "בתיאום: א'–ה' 07:00–14:00, ו' 07:00–13:00";

  it("unreadable text is shown as the owner typed it", () => {
    renderPage({ opening_hours: UNREADABLE });
    expect(within(sets()[0]).getByTestId("hours-raw").textContent).toContain(UNREADABLE);
  });

  it("each time range inside the typed text is isolated left-to-right", () => {
    renderPage({ opening_hours: UNREADABLE });
    const ltr = [...within(sets()[0]).getByTestId("hours-raw").querySelectorAll('[dir="ltr"]')].map(
      (el) => el.textContent,
    );
    expect(ltr).toEqual(["07:00–14:00", "07:00–13:00"]);
  });

  it("Hebrew hours the parser reads become schedule rows, not raw text (MEH-2803)", () => {
    renderPage({ opening_hours: "א'–ה' 07:00–14:00, ו' 07:00–13:00" });
    const set = sets()[0];
    expect(within(set).queryByTestId("hours-raw")).toBeNull();
    expect(within(set).getAllByTestId("visit-hours-schedule-row").length).toBeGreaterThan(0);
  });

  it("a whitespace-only string renders no hours set", () => {
    renderPage({ opening_hours: "   " });
    expect(sets()).toHaveLength(0);
  });
});
