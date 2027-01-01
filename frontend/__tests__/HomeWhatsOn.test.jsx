/**
 * MEH-2859 — the home «מה קורה אצל בתי העסק» strip: one row list over four
 * date-bound types (events, experiences, group buys, surprise baskets).
 *
 * What each test here would have caught, stated so a green is readable:
 *   - the strip asking its four endpoints on mount (MEH-2233: the home page's
 *     first paint spends no request on a section below the fold);
 *   - a section rendered around an empty list;
 *   - the ordering collapsing to "all events, then all experiences" — the
 *     round-robin is the feature, not the sort;
 *   - a group buy growing a countdown.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, act, waitFor, within } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, vars) => {
    const key = ns ? `${ns}.${k}` : k;
    const flat = {
      "home.whats_on.more": "עוד",
      "home.whats_on.lead": "שווקים, סדנאות וחוויות.",
      "home.whats_on.lead_with_group_buys": "שווקים, סדנאות, חוויות וקבוצות רכישה.",
      "home.whats_on.heading": "מה קורה אצל בתי העסק",
      "home.whats_on.all": "לכל מה שקורה",
      "home.whats_on.type.event": "אירוע",
      "home.whats_on.type.experience": "חוויה",
      "home.whats_on.type.group_buy": "קבוצת רכישה",
      "home.whats_on.type.rescue": "סל הפתעה",
      // MEH-2962: the cards and the row headings reuse strings that already
      // exist under their own features.
      "events.detail.when_today": "היום",
      "events.detail.when_tomorrow": "מחר",
      "events.list.free": "כניסה חופשית",
      "product_price.varies": "מחיר בפנייה", // MEH-4423
      "events.categories.market": "שוק",
      "events.experience_categories.workshop": "סדנה",
      "group_buys.list.hero_title": "קבוצות רכישה",
      "group_buys.list.hero_subtitle": "קנו ביחד וחסכו: מוצרים מקומיים במחיר קבוצתי",
      "rescue.home.title": "התפנה היום",
      "rescue.home.lead": "סלים של מה שלא נמכר היום, במחיר מוזל. איסוף עצמי.",
      "rescue.home.all": "לכל הסלים",
      "producer.detail.sections.group_buys.show_all": "הצגת כל קבוצות הרכישה",
    };
    if (key === "home.whats_on.until") return `עד ${vars.date}`;
    return flat[key] ?? key;
  },
  useLocale: () => "he",
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a data-intl-link="" href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
}));

// MEH-2962: a card says «היום» / «מחר» for a date that close, so the strip now
// READS the Israel clock. Frozen here (testing.md, MEH-2290) at 01.08.2026:
// every fixture below is on or after it, and only the two cases that mean to
// be "today" / "tomorrow" sit on 01.08 / 02.08.
vi.mock("@/lib/israel-date", async (original) => ({
  ...(await original()),
  israelToday: () => "2026-08-01",
}));

// One response per endpoint, so a test says what each of the four answered.
// A path with no entry answers [] — the "this type has nothing" case.
const responses = { current: {} };
const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a) } }));
// mockReset, not mockClear: one test below replaces the implementation with a
// rejection, and mockClear would leave that rejection in place for every test
// after it — which is exactly how this harness first read green-then-red.
function resetApi() {
  get.mockReset();
  get.mockImplementation((url) => Promise.resolve({ data: responses.current[url] ?? [] }));
}

let observers = [];
class FakeIO {
  constructor(cb, opts) {
    this.cb = cb;
    this.opts = opts;
    this.observed = [];
    this.disconnected = false;
    observers.push(this);
  }
  observe(el) { this.observed.push(el); }
  disconnect() { this.disconnected = true; }
  fire(isIntersecting) { this.cb([{ isIntersecting, target: this.observed[0] }]); }
}

const EVENTS = "/events/upcoming";
const EXPERIENCES = "/experiences";
const GROUP_BUYS = "/group-buys";
const RESCUE = "/rescue/offers";

// Fixed dates, never derived from the clock. Since MEH-2962 a card DOES ask
// "is it today?" — against the frozen `israelToday` above, never the runner's
// clock, so there is still nothing to go wrong at 21:30 UTC
// (.claude/rules/testing.md, MEH-2290).
const event = (id, date, time = "18:30:00") => ({ id, title: `אירוע ${id}`, event_date: date, event_time: time });
const experience = (id, date) => ({ id, title: `חוויה ${id}`, event_date: date, event_time: "10:00:00" });
const groupBuy = (id, deadline) => ({ id, title: `רכישה ${id}`, deadline });
// 15:00Z in August is 18:00 in Israel (IDT, UTC+3) — the whole point of
// formatting a pickup window in Asia/Jerusalem and not the visitor's zone.
const basket = (id, date, pickupStart) => ({ id, date, pickup_start: pickupStart, producer: { name: "מחלבה" } });

/** Renders, then scrolls the strip into reach, which is what starts the fetches. */
async function renderNear(Component) {
  const out = render(<Component />);
  await act(async () => observers[0].fire(true));
  return out;
}

// MEH-3516: every test imports the component inside its own body, so the
// FIRST test used to pay for the cold load of the whole module graph inside
// its 5 s budget — on a loaded CI runner that load alone ran past 5 s and the
// test timed out with nothing wrong in the component. Load it once here, under
// a hook timeout of its own; each test's `await import` then reads the cache.
// Safe because nothing here calls `vi.resetModules` and the component reads
// its env flag at call time (`rescueOn()`), not at import.
beforeAll(async () => {
  await import("@/components/HomeWhatsOn");
}, 60_000);

beforeEach(() => {
  observers = [];
  responses.current = {};
  resetApi();
  window.IntersectionObserver = FakeIO;
  vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
});
afterEach(() => {
  delete window.IntersectionObserver;
  vi.unstubAllEnvs();
});

describe("HomeWhatsOn — fetches only near the viewport (MEH-2233)", () => {
  it("first paint: no section, no request, one observer on its own sentinel", async () => {
    const { default: HomeWhatsOn, WHATS_ON_PRELOAD_MARGIN } = await import("@/components/HomeWhatsOn");
    render(<HomeWhatsOn />);
    expect(get, "zero requests before the strip is anywhere near the screen").not.toHaveBeenCalled();
    expect(screen.queryByTestId("home-whats-on")).toBeNull();
    const sentinel = screen.getByTestId("home-whats-on-sentinel");
    expect(observers).toHaveLength(1);
    expect(observers[0].observed[0]).toBe(sentinel);
    expect(observers[0].opts.rootMargin).toBe(WHATS_ON_PRELOAD_MARGIN);
  });

  it("still out of reach: still no request", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    render(<HomeWhatsOn />);
    await act(async () => observers[0].fire(false));
    expect(get).not.toHaveBeenCalled();
  });

  it("near the viewport: asks all four public lists once, then stops observing", async () => {
    responses.current = { [EVENTS]: [event(1, "2026-08-15")] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    expect(await screen.findByTestId("home-whats-on")).toBeTruthy();
    expect(get.mock.calls.map((c) => c[0]).sort()).toEqual([EVENTS, GROUP_BUYS, RESCUE, EXPERIENCES].sort());
    expect(get).toHaveBeenCalledTimes(4);
    expect(observers[0].disconnected).toBe(true);
  });

  it("no IntersectionObserver (old browser): fetches at once rather than never", async () => {
    delete window.IntersectionObserver;
    responses.current = { [EVENTS]: [event(1, "2026-08-15")] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    render(<HomeWhatsOn />);
    expect(await screen.findByTestId("home-whats-on")).toBeTruthy();
  });

  it("the pilot being off asks nothing of /rescue (lib/use-hub-nav-gate.js:81's rule)", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    responses.current = { [EVENTS]: [event(1, "2026-08-15")] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    expect(await screen.findByTestId("home-whats-on")).toBeTruthy();
    expect(get.mock.calls.map((c) => c[0])).not.toContain(RESCUE);
  });
});

describe("HomeWhatsOn — nothing to show means no section at all", () => {
  it("all four lists empty: the section is absent, not an empty heading", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(4));
    expect(screen.queryByTestId("home-whats-on")).toBeNull();
    expect(screen.queryByText("מה קורה אצל בתי העסק")).toBeNull();
    expect(screen.queryByText("לכל מה שקורה")).toBeNull();
  });

  it("every list failing is the same answer as every list being empty", async () => {
    get.mockImplementation(() => Promise.reject(new Error("network")));
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(4));
    expect(screen.queryByTestId("home-whats-on")).toBeNull();
  });

  it("a body that is not a list contributes nothing (rule 19) instead of throwing", async () => {
    responses.current = { [EVENTS]: { oops: true }, [GROUP_BUYS]: [groupBuy(9, "2026-08-10T12:00:00Z")] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    expect(await screen.findByTestId("home-whats-on")).toBeTruthy();
    const types = screen.getAllByTestId("whats-on-row").map((r) => r.getAttribute("data-type"));
    expect(types).toEqual(["groupBuy"]);
  });
});

describe("HomeWhatsOn — three rows, each only when it has something (MEH-2962)", () => {
  const groups = () => screen.getAllByTestId("whats-on-group").map((g) => g.getAttribute("data-group"));
  const typesIn = (id) =>
    [...screen.getByTestId("home-whats-on").querySelectorAll(`[data-group="${id}"] [data-testid="whats-on-row"]`)].map(
      (r) => r.getAttribute("data-type"),
    );

  it("events and experiences share the first row, one per type before a type repeats", async () => {
    // Events hold the two soonest dates. A plain date sort would put both of
    // them first; the round-robin spends the second card on the experience.
    responses.current = {
      [EVENTS]: [event(1, "2026-08-01"), event(2, "2026-08-02")],
      [EXPERIENCES]: [experience(3, "2026-08-20")],
      [GROUP_BUYS]: [4, 5, 6].map((id) => groupBuy(id, "2026-08-10T12:00:00Z")),
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(6));
    expect(groups()).toEqual(["go", "groupBuy"]);
    expect(typesIn("go")).toEqual(["event", "experience", "event"]);
    expect(typesIn("groupBuy")).toEqual(["groupBuy", "groupBuy", "groupBuy"]);
  });

  it.each([1, 2])("%i group buys join the first row, named as what they are (Sapir 1/1/2027)", async (n) => {
    responses.current = {
      [EVENTS]: [event(1, "2026-08-01"), event(2, "2026-08-02")],
      [GROUP_BUYS]: Array.from({ length: n }, (_, i) => groupBuy(10 + i, "2026-08-10T12:00:00Z")),
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(2 + n));
    expect(groups()).toEqual(["go"]);
    expect(typesIn("go").slice(0, 2)).toEqual(["event", "groupBuy"]);
    expect(screen.getAllByText("קבוצת רכישה")).toHaveLength(n);
    expect(screen.getByTestId("whats-on-group-lead")).toHaveTextContent(/^שווקים, סדנאות, חוויות וקבוצות רכישה\.$/);
  });

  it("all four types in supply: three rows, in a fixed order whatever the dates", async () => {
    // The basket is the soonest and the event the latest — row order is by
    // KIND, not by date, so a reader finds each thing in the same place.
    responses.current = {
      [EVENTS]: [event(1, "2026-08-04")],
      [EXPERIENCES]: [experience(2, "2026-08-03")],
      [GROUP_BUYS]: [3, 5, 6].map((id) => groupBuy(id, "2026-08-02T12:00:00Z")),
      [RESCUE]: [basket(4, "2026-08-01", "2026-08-01T15:00:00Z")],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(6));
    expect(groups()).toEqual(["go", "groupBuy", "rescue"]);
    expect(typesIn("go")).toEqual(["experience", "event"]);
  });

  it("a row with nothing in it is absent — heading, explanation and link included", async () => {
    responses.current = { [GROUP_BUYS]: [groupBuy(3, "2026-08-02T12:00:00Z")] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(1));
    expect(groups()).toEqual(["groupBuy"]);
    // Control: the row that IS there says its heading, so the absences below
    // are not a page that rendered no headings at all.
    expect(screen.getByRole("heading", { name: "קבוצות רכישה" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "מה קורה אצל בתי העסק" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "התפנה היום" })).toBeNull();
    expect(screen.queryByText("סלים של מה שלא נמכר היום, במחיר מוזל. איסוף עצמי.")).toBeNull();
    expect(screen.queryByRole("link", { name: "עוד: מה קורה אצל בתי העסק" })).toBeNull();
    expect(screen.queryByRole("link", { name: "עוד: התפנה היום" })).toBeNull();
  });

  it("uses the same title, lead and navigation link for every shelf", async () => {
    responses.current = {
      [EVENTS]: [event(1, "2026-08-04")],
      [GROUP_BUYS]: [3, 5, 6].map((id) => groupBuy(id, "2026-08-02T12:00:00Z")),
      [RESCUE]: [basket(4, "2026-08-01", "2026-08-01T15:00:00Z")],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(5));
    const group = (id) => screen.getByTestId("home-whats-on").querySelector(`[data-group="${id}"]`);
    // The rows are siblings: every heading is an h2, whichever renders first.
    const heading = (id) => within(group(id)).getByRole("heading", { level: 2 });
    const lead = (id) => within(group(id)).getByTestId("whats-on-group-lead");
    expect(heading("go")).toHaveTextContent(/^מה קורה אצל בתי העסק$/);
    expect(lead("go")).toHaveTextContent(/^שווקים, סדנאות וחוויות\.$/);
    expect(heading("groupBuy")).toHaveTextContent(/^קבוצות רכישה$/);
    expect(lead("groupBuy")).toHaveTextContent(/^קנו ביחד וחסכו: מוצרים מקומיים במחיר קבוצתי$/);
    expect(heading("rescue")).toHaveTextContent(/^התפנה היום$/);
    expect(within(screen.getByTestId("home-whats-on")).queryByRole("heading", { level: 3 }), "no row is nested under another").toBeNull();
    expect(lead("rescue")).toHaveTextContent(/^סלים של מה שלא נמכר היום, במחיר מוזל\. איסוף עצמי\.$/);
    const destinations = { go: "/events", groupBuy: "/group-buys", rescue: "/rescue" };
    for (const [id, href] of Object.entries(destinations)) {
      const shelf = within(group(id));
      const header = shelf.getByTestId("whats-on-group-header");
      const link = shelf.getByTestId("whats-on-group-more");
      expect(header).toContainElement(link);
      expect(header).toContainElement(heading(id));
      expect(link).toHaveTextContent(/^עוד$/);
      expect(link).toHaveAccessibleName(`עוד: ${heading(id).textContent}`);
      expect(link).toHaveClass("min-h-touch");
      expect(link).toHaveAttribute("href", href);
      expect(heading(id).innerHTML, "no icon inside the heading").not.toContain("<svg");
      expect(shelf.getAllByRole("link").filter((a) => a.getAttribute("href") === href)).toHaveLength(1);
    }
  });

  it("a row holds at most WHATS_ON_MAX_CARDS cards", async () => {
    const many = Array.from({ length: 9 }, (_, i) =>
      groupBuy(i + 1, `2026-08-${String(10 + i).padStart(2, "0")}T12:00:00Z`),
    );
    responses.current = { [GROUP_BUYS]: many };
    const { default: HomeWhatsOn, WHATS_ON_MAX_CARDS } = await import("@/components/HomeWhatsOn");
    expect(many.length, "control: the fixture holds more than the cap").toBeGreaterThan(WHATS_ON_MAX_CARDS);
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(WHATS_ON_MAX_CARDS));
    // Soonest first: the first card is the one closing on the 10th.
    expect(screen.getAllByTestId("whats-on-row")[0].textContent).toContain("רכישה 1");
  });

  it("one type with everything: it repeats, in its own date order", async () => {
    responses.current = { [EVENTS]: [event(1, "2026-08-09"), event(2, "2026-08-07"), event(3, "2026-08-08")] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(3));
    expect(screen.getAllByTestId("whats-on-row").map((r) => r.textContent)).toEqual([
      expect.stringContaining("אירוע 2"),
      expect.stringContaining("אירוע 3"),
      expect.stringContaining("אירוע 1"),
    ]);
  });

  it("same type, same day: the earlier time leads", async () => {
    responses.current = { [EVENTS]: [event(1, "2026-08-05", "20:00:00"), event(2, "2026-08-05", "09:15:00")] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(2));
    expect(screen.getAllByTestId("whats-on-row")[0].textContent).toContain("אירוע 2");
  });
});

describe("HomeWhatsOn — what one row says", () => {
  beforeEach(() => {
    responses.current = {
      [EVENTS]: [event(1, "2026-08-15", "18:30:00")],
      [EXPERIENCES]: [experience(2, "2026-08-20")],
      [GROUP_BUYS]: [groupBuy(3, "2026-08-10T12:00:00Z")],
    };
  });

  it("label, title, when, and a link to the item's own page", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    const { container } = await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(3));
    // No category on these fixtures ⇒ the label falls back to the type. A single
    // group buy stands in this row too, so it says what it is.
    expect(screen.getAllByTestId("whats-on-label").map((l) => l.textContent)).toEqual(["קבוצת רכישה", "אירוע", "חוויה"]);
    expect(screen.getByText("אירוע 1")).toBeInTheDocument();
    // Every link is next-intl's, so /en keeps its prefix (MEH-2497).
    const hrefs = [...container.querySelectorAll("a")].map((a) => [
      a.getAttribute("href"),
      a.hasAttribute("data-intl-link"),
    ]);
    // The shelf destination precedes its cards in each group.
    expect(hrefs).toEqual([
      ["/events", true],
      ["/group-buys/3", true],
      ["/events/1", true],
      ["/experiences/2", true],
    ]);
  });

  it("an event and an experience show weekday + time; a group buy shows «עד» + a date", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(3));
    const when = (type) =>
      screen.getByTestId("home-whats-on").querySelector(`[data-type="${type}"] [data-testid="whats-on-when"]`)
        .textContent;
    // 15.08.2026 is a Saturday, 20.08.2026 a Thursday. The day of the month is
    // on the card's date tile, so the line does not repeat it.
    expect(when("event")).toBe("יום שבת · 18:30");
    expect(when("experience")).toBe("יום חמישי · 10:00");
    expect(when("groupBuy")).toBe("עד 10.08");
    const tile = (type) =>
      screen.getByTestId("home-whats-on").querySelector(`[data-type="${type}"] [data-testid="whats-on-date-tile"]`);
    expect(tile("event").textContent).toMatch(/15$/);
    expect(tile("groupBuy"), "a closing date is not an occasion — no tile").toBeNull();
  });

  it("«היום» and «מחר» replace the weekday when the date is that close", async () => {
    // Against the frozen israelToday (01.08.2026), not the runner's clock.
    responses.current = {
      [EVENTS]: [
        event(1, "2026-08-01", "18:30:00"),
        event(2, "2026-08-02", "09:00:00"),
        event(3, "2026-08-03", "09:00:00"),
      ],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(3));
    expect(screen.getAllByTestId("whats-on-when").map((w) => w.textContent)).toEqual([
      "היום · 18:30",
      "מחר · 09:00",
      "יום שני · 09:00",
    ]);
  });

  it("the label is the category a visitor knows; «אחר» falls back to the type", async () => {
    responses.current = {
      [EVENTS]: [
        { ...event(1, "2026-08-05"), category: "שוק" },
        { ...event(2, "2026-08-06"), category: "אחר" },
      ],
      [EXPERIENCES]: [{ ...experience(3, "2026-08-07"), category: "סדנה" }],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(3));
    const label = (title) =>
      screen.getByText(title).closest('[data-testid="whats-on-row"]').querySelector('[data-testid="whats-on-label"]')
        .textContent;
    expect(label("אירוע 1")).toBe("שוק");
    expect(label("אירוע 2")).toBe("אירוע");
    expect(label("חוויה 3")).toBe("סדנה");
  });

  it("MEH-2997: the city joins the gold label («שוק · חיפה»); the muted line keeps the organizer alone", async () => {
    responses.current = {
      [EVENTS]: [
        { ...event(1, "2026-08-05"), category: "שוק", producer_name: "מארגנת", city: "חיפה" },
        // A labelled card with no city: the label alone, no dangling « · ».
        { ...event(2, "2026-08-06"), producer_name: "מארגנת" },
      ],
      // Among events a group buy is labelled, so its city moves up as well.
      [GROUP_BUYS]: [{ ...groupBuy(3, "2026-08-10T12:00:00Z"), producer_name: "חווה", city: "עכו" }],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(3));
    const row = (title) => screen.getByText(title).closest('[data-testid="whats-on-row"]');
    const muted = (title) => row(title).querySelector(".text-fg-muted.line-clamp-1")?.textContent;

    expect(row("אירוע 1").querySelector('[data-testid="whats-on-label"]').textContent).toBe("שוק · חיפה");
    expect(muted("אירוע 1")).toBe("מארגנת");

    expect(row("אירוע 2").querySelector('[data-testid="whats-on-label"]').textContent).toBe("אירוע");
    expect(row("אירוע 2").querySelector('[data-testid="whats-on-city"]')).toBeNull();
    expect(muted("אירוע 2")).toBe("מארגנת");

    expect(row("רכישה 3").querySelector('[data-testid="whats-on-label"]').textContent).toBe("קבוצת רכישה · עכו");
    expect(muted("רכישה 3")).toBe("חווה");
  });

  it("a group buy in its own row has no label: the heading says it, and the city stays with the organizer", async () => {
    responses.current = { [GROUP_BUYS]: [{ ...groupBuy(3, "2026-08-10T12:00:00Z"), producer_name: "חווה", city: "עכו" }] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    const row = await screen.findByTestId("whats-on-row");
    expect(row.querySelector('[data-testid="whats-on-label"]')).toBeNull();
    expect(row.querySelector(".text-fg-muted.line-clamp-1").textContent).toBe("חווה · עכו");
  });

  it("price: a number when there is one, «כניסה חופשית» for a free event, nothing for a priceless group buy", async () => {
    responses.current = {
      [EVENTS]: [
        { ...event(1, "2026-08-05"), price: 90 },
        { ...event(2, "2026-08-06"), price: 0 },
      ],
      [EXPERIENCES]: [{ ...experience(3, "2026-08-07"), price_per_person: "180.00" }],
      [GROUP_BUYS]: [
        {
          ...groupBuy(4, "2026-08-10T12:00:00Z"),
          price_per_unit_group: "38.00",
          price_per_unit_regular: "48.00",
        },
        groupBuy(5, "2026-08-11T12:00:00Z"),
      ],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(5));
    const price = (title) =>
      screen.getByText(title).closest('[data-testid="whats-on-row"]').querySelector('[data-testid="whats-on-price"]');
    expect(price("אירוע 1").textContent).toBe("90\u00A0₪");
    expect(price("אירוע 2").textContent).toBe("כניסה חופשית");
    expect(price("חוויה 3").textContent).toBe("180\u00A0₪ price_unit.person");
    // The group price, with the regular one struck through before it.
    expect(price("רכישה 4").textContent).toBe("48\u00A0₪38\u00A0₪");
    expect(price("רכישה 4").querySelector(".line-through").textContent).toBe("48\u00A0₪");
    expect(price("רכישה 5"), "no price on record ⇒ no price shown, and never «free»").toBeNull();
  });

  it("MEH-4423: an event or a workshop on request says «מחיר בפנייה», never «כניסה חופשית»", async () => {
    responses.current = {
      [EVENTS]: [
        { ...event(1, "2026-08-05"), price: 0, price_on_request: true },
        { ...event(2, "2026-08-06"), price: 0 },
      ],
      [EXPERIENCES]: [{ ...experience(3, "2026-08-07"), price_per_person: null, price_on_request: true }],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(3));
    const price = (title) =>
      screen.getByText(title).closest('[data-testid="whats-on-row"]').querySelector('[data-testid="whats-on-price"]');
    expect(price("אירוע 1").textContent).toBe("מחיר בפנייה");
    expect(price("חוויה 3").textContent).toBe("מחיר בפנייה");
    expect(price("אירוע 2").textContent, "control: a free event keeps the free label").toBe("כניסה חופשית");
  });

  it("agorot are kept, and a regular price that is not higher is not struck (MEH-2962 review)", async () => {
    responses.current = {
      [GROUP_BUYS]: [
        { ...groupBuy(1, "2026-08-10T12:00:00Z"), price_per_unit_group: "37.50", price_per_unit_regular: "38.40" },
        { ...groupBuy(2, "2026-08-11T12:00:00Z"), price_per_unit_group: "40.00", price_per_unit_regular: "40.00" },
      ],
      [RESCUE]: [{ ...basket(3, "2026-08-01", "2026-08-01T15:00:00Z"), price_agorot: 2550 }],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(3));
    const price = (type, at) =>
      screen.getAllByTestId("whats-on-row").filter((row) => row.dataset.type === type)[at].querySelector('[data-testid="whats-on-price"]');
    // 37.50 is not «38₪», and 38.40 beside it is not a second «38₪».
    expect(price("groupBuy", 0).textContent).toBe("38.40\u00A0₪37.50\u00A0₪");
    expect(price("groupBuy", 1).textContent).toBe("40\u00A0₪");
    expect(price("groupBuy", 1).querySelector(".line-through")).toBeNull();
    expect(price("rescue", 0).textContent).toBe("25.50\u00A0₪");
  });

  it("a basket with no photo shows the business once: the seed alone on the plate", async () => {
    responses.current = { [RESCUE]: [basket(4, "2026-08-01", "2026-08-01T15:00:00Z")] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(1));
    const plate = screen.getByTestId("whats-on-plate");
    expect(plate.textContent).toBe("");
    expect(plate.querySelector("svg")).toBeTruthy();
    expect(screen.getAllByText("מחלבה")).toHaveLength(1);
  });

  it("a dated card says its date in words a screen reader gets, not only on the tile", async () => {
    responses.current = { [EVENTS]: [event(1, "2026-08-04")] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(1));
    const spoken = screen.getByTestId("whats-on-date-spoken");
    expect(spoken.textContent).toBe("04.08");
    expect(spoken.closest('[aria-hidden="true"]'), "said, so not inside the hidden picture").toBeNull();
    // The tile that shows the same day is inside the hidden picture.
    expect(screen.getByTestId("whats-on-date-tile").closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("a picture when there is one; otherwise the business's name on the plate, never an empty frame", async () => {
    responses.current = {
      [EVENTS]: [
        {
          ...event(1, "2026-08-05"),
          image_url: "https://res.cloudinary.com/x/image/upload/a.jpg",
        },
        {
          ...event(2, "2026-08-06"),
          owner_image_url: "https://res.cloudinary.com/x/image/upload/b.jpg",
        },
        { ...event(3, "2026-08-07"), producer_name: "משק ברק" },
        event(4, "2026-08-08"),
      ],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(4));
    const card = (title) => screen.getByText(title).closest('[data-testid="whats-on-row"]');
    const image = (title) => card(title).querySelector('[data-testid="whats-on-image"]');
    const plate = (title) => card(title).querySelector('[data-testid="whats-on-plate"]');
    expect(image("אירוע 1").style.backgroundImage).toContain("a.jpg");
    expect(image("אירוע 2").style.backgroundImage, "the owner's photo stands in").toContain("b.jpg");
    expect(image("אירוע 3")).toBeNull();
    expect(plate("אירוע 3").textContent).toBe("משק ברק");
    // No picture and no business to name: the seed alone, not the title twice.
    expect(plate("אירוע 4").textContent).toBe("");
    expect(plate("אירוע 4").querySelector("svg")).toBeTruthy();
  });

  // Review #3726 / the MEH-2859 reviewer: `GroupBuy.deadline` is a NAIVE
  // datetime — models.py:2352 `Column(DateTime)` with no UTC validator on
  // GroupBuyOut — so the API sends "2026-08-10T22:30:00" with NO `Z`, and a
  // bare `new Date()` reads it in the VISITOR's zone.
  //
  // The runner's TZ is pinned to Asia/Jerusalem for these two, deliberately:
  // CI runs in UTC, where local == UTC and the bug is INVISIBLE. A test that
  // only ever sees a `Z`-suffixed deadline (as every other case in this file
  // does) is green under both the broken and the fixed code — exactly the
  // "green with two possible causes" testing.md rules out.
  describe("a naive deadline is read as UTC, not as the visitor's clock", () => {
    /**
     * `GroupBuy.deadline` is a NAIVE datetime — models.py:2352
     * `Column(DateTime)` with no UTC validator on GroupBuyOut — so the API
     * sends "2026-08-10T22:30:00" with NO `Z`, and a bare `new Date()` reads it
     * in the VISITOR's zone. For an Israeli reader that renders a cut-off
     * between midnight and 03:00 as the PREVIOUS day.
     *
     * WHY THERE IS NO RENDERED-OUTPUT TEST FOR THE WRONG DAY, stated instead of
     * quietly shipping a green that proves nothing. CI runs in UTC, where
     * local == UTC and the broken parse and the correct one AGREE — so a
     * component-level assertion is green under both and discriminates nothing
     * (.claude/rules/testing.md: "a green that has two possible causes").
     * Pinning the zone does not help either: `process.env.TZ` is not honoured
     * inside vitest's worker — measured, the control below came back UTC.
     *
     * Out-of-band measurement, plain node, same Intl path the component uses,
     * deadline "2026-08-10T22:30:00" whose true Israel date is 11.08:
     *     TZ=Asia/Jerusalem -> 10.08   (wrong day — what shipped first)
     *     TZ=UTC            -> 11.08
     *     TZ=America/LA     -> 11.08
     *
     * So the two guards below are what CI can actually falsify: the parse is
     * pinned at its call site, and the two wire shapes are pinned to agree.
     */
    it("the deadline goes through parseNaiveUtc, not a bare new Date()", () => {
      const src = fs.readFileSync(path.resolve(__dirname, "../components/HomeWhatsOn.jsx"), "utf8");
      expect(src).toMatch(/import \{ parseNaiveUtc \} from "@\/lib\/dates"/);
      expect(src, "the group buy's deadline is parsed as naive UTC").toMatch(
        /at: parseNaiveUtc\(row\.deadline\)/,
      );
      // Control: the thing this would have to become to regress.
      expect(src, "no API date string is handed to a bare new Date()").not.toMatch(/new Date\(row\./);
    });

    it("the naive form and the same instant written with Z render identically", async () => {
      const renderOne = async (deadline) => {
        resetApi();
        observers = [];
        responses.current = { [GROUP_BUYS]: [{ id: 12, title: "שמן זית", deadline }] };
        const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
        const view = await renderNear(HomeWhatsOn);
        await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(1));
        const text = screen.getByTestId("whats-on-when").textContent;
        view.unmount();
        return text;
      };
      const naive = await renderOne("2026-08-10T22:30:00");
      const zulu = await renderOne("2026-08-10T22:30:00Z");
      expect(naive, "the wire shape must not change which day is shown").toBe(zulu);
      expect(naive).toBe("עד 11.08");
    });
  });

  it("an event with no time shows its day alone", async () => {
    responses.current = { [EVENTS]: [{ id: 7, title: "יום פתוח", event_date: "2026-08-15", event_time: null }] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(1));
    // No time ⇒ the weekday alone; the date itself is on the tile.
    expect(screen.getByTestId("whats-on-when").textContent).toBe("יום שבת");
    expect(screen.getByTestId("whats-on-date-tile").textContent).toMatch(/15$/);
  });

  it("an EXPERIENCE with no time shows its day alone too", async () => {
    // The date fallback was covered for events only; an experience reaches it
    // through the same branch but by a different source record, and nothing
    // asserted that until the MEH-2859 reviewer pointed at the gap.
    responses.current = {
      [EXPERIENCES]: [{ id: 8, title: "קטיף זיתים", event_date: "2026-08-22", event_time: null }],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(1));
    expect(screen.getByTestId("whats-on-row").getAttribute("data-type")).toBe("experience");
    expect(screen.getByTestId("whats-on-when").textContent).toBe("יום שבת");
    expect(screen.getByTestId("whats-on-date-tile").textContent).toMatch(/22$/);
  });

  it("a row whose date is unusable is dropped, not rendered with a hole", async () => {
    responses.current = {
      [EVENTS]: [
        { id: 9, title: "תאריך שבור", event_date: "not-a-date", event_time: "10:00:00" },
        { id: 10, title: "תאריך תקין", event_date: "2026-08-15", event_time: "10:00:00" },
      ],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(1));
    expect(screen.getByText("תאריך תקין")).toBeInTheDocument();
    expect(screen.queryByText("תאריך שבור")).toBeNull();
  });

  it("a basket shows its pickup time in Israel's zone, not the visitor's", async () => {
    responses.current = { [RESCUE]: [basket(5, "2026-08-01", "2026-08-01T15:00:00Z")] };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(1));
    // 15:00Z + IDT(+3). A visitor-zone read would print 15:00 on a UTC runner.
    // «היום»: the basket is dated the frozen israelToday.
    expect(screen.getByTestId("whats-on-when").textContent).toBe("היום · 18:00");
    expect(screen.getByTestId("whats-on-row").getAttribute("data-type")).toBe("rescue");
  });

  it("a basket with a pickup window shows both ends of it, in Israel's zone", async () => {
    responses.current = {
      [RESCUE]: [
        {
          ...basket(5, "2026-08-03", "2026-08-03T15:00:00Z"),
          pickup_end: "2026-08-03T16:30:00Z",
        },
      ],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(1));
    expect(screen.getByTestId("whats-on-when").textContent).toBe("03.08 · \u206618:00–19:30\u2069");
  });

  it("a basket links to its own bag page", async () => {
    responses.current = {
      [RESCUE]: [
        {
          ...basket(5, "2026-08-01", "2026-08-01T15:00:00Z"),
          producer: { id: "11111111-1111-4111-8111-111111111111", slug: "ruach-hasadeh", name: "מאפייה" },
        },
      ],
    };
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    const { container } = await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(1));
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    // The card goes to the bag; the «all» link still goes to the list.
    expect(hrefs).toEqual(["/rescue", "/rescue/5"]);
  });

  // MEH-3586: a bag row always has an id (the response schema drops one
  // without), so the old «no slug» fallback is gone; rescueOfferPath's null
  // case is covered in ProducerPathGuard.test.js.

  it("no countdown and no urgency copy anywhere in the strip", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    const { container } = await renderNear(HomeWhatsOn);
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(3));
    expect(container.textContent).not.toMatch(/נסגר בעוד|נותרו|ממש עוד מעט|מהרו/);
  });

  it("«לכל מה שקורה» goes to the hub", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    const all = await screen.findByRole("link", { name: "עוד: מה קורה אצל בתי העסק" });
    expect(all.getAttribute("href")).toBe("/events");
  });

  it("does not add an eyebrow or a second navigation row", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    await renderNear(HomeWhatsOn);
    expect(await screen.findByTestId("home-whats-on")).toBeTruthy();
    expect(screen.queryByText("קרוב לבית")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "מה קורה אצל בתי העסק" })).toBeTruthy();
    const more = screen.getByRole("link", { name: "עוד: מה קורה אצל בתי העסק" });
    expect(screen.getAllByTestId("whats-on-group-header").some((header) => header.contains(more))).toBe(true);
  });
});

describe("HomeWhatsOn — it is what the home page renders, in the old strip's place", () => {
  // MEH-4110: «HomeClient renders it after the businesses grid» was a read of
  // the source text; it now renders HomeClient, in
  // HomeClientSections.test.jsx («sits after the businesses grid»).
  it("the replaced component no longer exists in the tree", () => {
    expect(fs.existsSync(path.resolve(__dirname, "../app/[locale]/home/UpcomingEventsPreview.jsx"))).toBe(false);
  });
});

describe("HomeWhatsOn — rows the server already read are in the first render (MEH-4110)", () => {
  const SEED = {
    event: [event(1, "2026-08-20")],
    experience: [],
    groupBuy: [groupBuy(3, "2026-08-25T12:00:00")],
    rescue: [],
  };

  it("the strip is in the server HTML, with a row per seeded type", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    const { renderToString } = await import("react-dom/server");
    const html = renderToString(<HomeWhatsOn initialSeed={SEED} />);
    expect(html).toContain('data-testid="home-whats-on"');
    expect(html).toContain("אירוע 1");
    expect(html).toContain("רכישה 3");
    expect(html).not.toContain("home-whats-on-sentinel");
  });

  it("first render in the browser: the rows show and nothing was asked", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    render(<HomeWhatsOn initialSeed={SEED} />);
    expect(screen.getByText("אירוע 1")).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });

  it("every seeded list empty: no section, as with no seed", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    render(<HomeWhatsOn initialSeed={{ event: [], experience: [], groupBuy: [], rescue: [] }} />);
    expect(screen.queryByTestId("home-whats-on")).toBeNull();
  });

  it("near the viewport: one refresh, and a newer list replaces the seeded one", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    responses.current = { [EVENTS]: [event(9, "2026-08-21")], [GROUP_BUYS]: [groupBuy(3, "2026-08-25T12:00:00")] };
    render(<HomeWhatsOn initialSeed={SEED} />);
    await act(async () => observers[0].fire(true));
    expect(get).toHaveBeenCalledTimes(4);
    expect(screen.getByText("אירוע 9")).toBeInTheDocument();
    expect(screen.queryByText("אירוע 1")).toBeNull();
  });

  // Run 52979390826, flows/88 on Safari: a kind of thing the page's copy did not
  // have yet came in above a reader at the footer, and pushed the link in focus 464px down.
  it.each([
    ["below the strip: what is drawn stays", -1, false],
    ["at the strip: the new row comes in", 300, true],
  ])("an answer with a new row, the reader %s", async (_name, bottom, added) => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    responses.current = { [EVENTS]: [event(1, "2026-08-20")], [GROUP_BUYS]: [groupBuy(3, "2026-08-25T12:00:00")] };
    render(<HomeWhatsOn initialSeed={{ event: [event(1, "2026-08-20")], experience: [], groupBuy: [], rescue: [] }} />);
    vi.spyOn(screen.getByTestId("home-whats-on"), "getBoundingClientRect").mockReturnValue(/** @type {any} */ ({ bottom }));
    await act(async () => observers[0].fire(true));
    expect(get).toHaveBeenCalledTimes(4);
    expect(screen.queryAllByText("רכישה 3")).toHaveLength(added ? 1 : 0);
  });

  // Train 3 (04/12): shown red on the old `return next`, which took the whole
  // section off the screen (flows/65 load guard, CLS 0.565 on a phone).
  it("a refresh where every list is empty keeps the strip that is drawn", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    responses.current = {};
    render(<HomeWhatsOn initialSeed={SEED} />);
    await act(async () => observers[0].fire(true));
    expect(get).toHaveBeenCalledTimes(4);
    expect(screen.getByTestId("home-whats-on")).toBeInTheDocument();
    expect(screen.getByText("אירוע 1")).toBeInTheDocument();
    expect(screen.getByText("רכישה 3")).toBeInTheDocument();
  });

  it("a refresh that fails keeps the rows already shown", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    get.mockImplementation(() => Promise.reject(new Error("down")));
    render(<HomeWhatsOn initialSeed={SEED} />);
    await act(async () => observers[0].fire(true));
    expect(screen.getByText("אירוע 1")).toBeInTheDocument();
    expect(screen.getByText("רכישה 3")).toBeInTheDocument();
  });

  it("a list the server could not read (null) is asked from the browser, and the others still show", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    responses.current = { [EVENTS]: [event(7, "2026-08-22")], [GROUP_BUYS]: [groupBuy(3, "2026-08-25T12:00:00")] };
    render(<HomeWhatsOn initialSeed={{ ...SEED, event: null }} />);
    expect(screen.getByText("רכישה 3")).toBeInTheDocument();
    expect(screen.queryByText("אירוע 1")).toBeNull();
    await act(async () => observers[0].fire(true));
    expect(get.mock.calls.map((call) => call[0])).toContain(EVENTS);
    expect(screen.getByText("אירוע 7")).toBeInTheDocument();
  });

  it("a refresh that answers with an empty list removes the seeded rows of that type", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    responses.current = { [GROUP_BUYS]: [groupBuy(3, "2026-08-25T12:00:00")] };
    render(<HomeWhatsOn initialSeed={SEED} />);
    await act(async () => observers[0].fire(true));
    expect(screen.queryByText("אירוע 1")).toBeNull();
    expect(screen.getByText("רכישה 3")).toBeInTheDocument();
  });

  it("one seeded row, and all three: a heading per row that has something", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    const one = render(<HomeWhatsOn initialSeed={{ event: [event(1, "2026-08-20")], experience: [], groupBuy: [], rescue: [] }} />);
    expect(screen.getAllByRole("heading")).toHaveLength(1);
    one.unmount();
    const groupBuys = [5, 6, 7].map((id) => groupBuy(id, "2026-08-10T12:00:00Z"));
    render(<HomeWhatsOn initialSeed={{ ...SEED, groupBuy: groupBuys, rescue: [basket(4, "2026-08-21", "2026-08-21T15:00:00")] }} />);
    expect(screen.getAllByRole("heading")).toHaveLength(3);
  });

  it("the pictures wait for the strip to come near: a plate first, the photo after", async () => {
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    const withPhoto = { ...event(1, "2026-08-20"), image_url: "https://res.cloudinary.com/demo/image/upload/a.jpg" };
    responses.current = { [EVENTS]: [withPhoto] };
    const { container } = render(<HomeWhatsOn initialSeed={{ ...SEED, event: [withPhoto] }} />);
    expect(container.innerHTML).not.toContain("res.cloudinary.com");
    await act(async () => observers[0].fire(true));
    expect(container.innerHTML).toContain("res.cloudinary.com");
  });
});
