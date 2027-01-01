/**
 * MEH-3823 — simpler rescue screens for a new business (the Too Good To Go
 * study, Sapir 24/11).
 *
 * Rendered with the real next-intl provider and the real he.json, so ICU
 * plurals («סל אחד» / «4 סלים») are what ships, not a stub's output.
 *
 * Cells (rule «state × count»): allergen chips 0 / 1 / many marked × the
 * optional-fields row closed / open; cancellable bags 0 / 1 / many; the publish
 * form with 0 / 1 / many bags out × closed / open (MEH-4480).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

const get = vi.fn();
const post = vi.fn();
const put = vi.fn();
// The heart of the row (CardHeart) reads the session.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }), useOptionalAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({
  default: { get: (...a) => get(...a), post: (...a) => post(...a), put: (...a) => put(...a) },
}));

const { default: RescueTab } = await import("@/components/dashboard/RescueTab");
const { default: TimeOfDaySelect } = await import("@/components/ui/TimeOfDaySelect");
const { default: BagRow } = await import("@/components/rescue/BagRow");
const { default: AllergenSection } = await import("@/components/offer-detail/AllergenSection");

const HOUR = 3_600_000;
const D = he.rescue.dashboard;
const LOCS = [{ id: "loc1", location_precision: "exact", is_primary: true }];

const ROUTINE = {
  producer_location_id: "11111111-1111-4111-8111-111111111111",
  label: "הסניף בכרמל",
  address: "הנשיא 1",
  city: "חיפה",
  exact: true,
  publishing: true,
  closed_days: [],
  schedule: { weekdays: 127, pickup_start: "18:00", pickup_end: "20:00", cancel_minutes: 60, qty: 4, price_agorot: 1500, value_min_agorot: null, value_max_agorot: null, paused: false, skip_dates: [] },
};

function wrap(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );
}

function liveBag(over = {}) {
  return {
    id: "of1",
    date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date()),
    qty_total: 4,
    qty_left: 4,
    status: "active",
    leftover: 0,
    qty_donated: 0,
    pickup_start: new Date(Date.now() + HOUR).toISOString(),
    pickup_end: new Date(Date.now() + 2 * HOUR).toISOString(),
    ...over,
  };
}

function mockDay({ offers = [], orders = [], allergens = [] } = {}) {
  get.mockImplementation((url) => {
    if (url.includes("typical-items")) return Promise.resolve({ data: { items: ["לחם"], allergens } });
    if (url === "/producers/me/locations") return Promise.resolve({ data: LOCS });
    if (url === "/producers/me/rescue/offers") return Promise.resolve({ data: offers });
    if (url === "/producers/me/rescue/orders") return Promise.resolve({ data: orders });
    if (url === "/producers/me") return Promise.resolve({ data: { name: "מאפיית הכרמל", status: "approved" } });
    if (url === "/producers/me/rescue/schedules") return Promise.resolve({ data: [] });
    return Promise.resolve({ data: { location_ids: ["loc1"] } });
  });
}

async function loaded() {
  await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/me/rescue/offers"));
  // Quiet: the form itself. A bag out: the button that opens it.
  await screen.findByTestId(/^rescue-publish-(today|open)$/);
  await act(async () => {});
}

/** DOM order: true when `a` comes before `b`. */
const before = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ data: {} });
  put.mockResolvedValue({ data: { items: [] } });
});

describe("the optional fields behind one closed row (owner)", () => {
  const more = () => screen.getByTestId("rescue-publish-more");

  it.each([
    [0, [], undefined],
    [1, ["milk"], "· סומן אחד"],
    [3, ["milk", "gluten", "sesame"], "· סומנו 3"],
  ])("starts closed with %i allergens marked, and the opened row shows them", async (_n, codes, said) => {
    mockDay({ allergens: codes });
    wrap(<RescueTab />);
    await loaded();
    expect(more().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("rescue-publish-worth")).toBeNull();
    expect(screen.queryByTestId("rescue-allergen-milk")).toBeNull();
    fireEvent.click(more());
    expect(more().getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByTestId("rescue-allergens-count")?.textContent.trim()).toBe(said);
  });

  it("the closed row says how long free cancellation runs, and follows the pick", async () => {
    mockDay();
    wrap(<RescueTab />);
    await loaded();
    expect(more().textContent).toContain(D.field.cancel_half_hour);
    fireEvent.click(more());
    fireEvent.change(screen.getByTestId("rescue-publish-cancel"), { target: { value: "120" } });
    fireEvent.click(more());
    expect(more().textContent).toContain(D.field.cancel_two_hours);
  });

  it("allergens ticked in the fold are saved with the publish", async () => {
    mockDay({ allergens: ["milk"] });
    wrap(<RescueTab />);
    await loaded();
    fireEvent.click(more());
    fireEvent.click(screen.getByTestId("rescue-allergen-sesame"));
    fireEvent.click(screen.getByTestId("rescue-publish-today"));
    await waitFor(() => expect(put.mock.calls.at(-1)[1].allergens).toEqual(["milk", "sesame"]));
  });
});

describe("what is in the bag, when one item is published", () => {
  it("asks for no allergens of the bag, and leaves them as they are", async () => {
    mockDay({ allergens: ["milk"] });
    wrap(<RescueTab />);
    await loaded();
    fireEvent.change(screen.getByTestId("rescue-publish-kind"), { target: { value: "item" } });
    const more = screen.getByTestId("rescue-publish-more");
    expect(more.textContent).not.toContain("אלרגנים");
    fireEvent.click(more);
    expect(screen.queryByTestId("rescue-allergens-group")).toBeNull();
  });
});

describe("what was typed in the bag's contents", () => {
  it("is saved when a settings link leaves the screen", async () => {
    mockDay();
    wrap(<RescueTab />);
    await loaded();
    fireEvent.change(screen.getByTestId("rescue-items-input"), { target: { value: "לחם, פוקצ׳ה" } });
    fireEvent.click(screen.getByTestId("rescue-schedule-edit-link"));
    await waitFor(() => expect(put.mock.calls.at(-1)[1].items).toEqual(["לחם", "פוקצ׳ה"]));
  });

  it("the settings row says what buyers read now, not what is being typed", async () => {
    mockDay({ offers: [liveBag()] });
    wrap(<RescueTab />);
    await loaded();
    const row = screen.getByTestId("rescue-items-toggle");
    fireEvent.click(row);
    fireEvent.change(screen.getByTestId("rescue-items-input"), { target: { value: "עוגה" } });
    expect(row.textContent).toContain("לחם");
    fireEvent.click(screen.getByTestId("rescue-items-save"));
    await waitFor(() => expect(row.textContent).toContain("עוגה"));
  });
});

describe("the publish card's place", () => {
  it("nothing out today or tomorrow: open, and before the settings", async () => {
    mockDay({ offers: [], orders: [] });
    wrap(<RescueTab />);
    await loaded();
    expect(screen.queryByTestId("rescue-publish-open")).toBeNull();
    expect(before(screen.getByTestId("rescue-publish-today"), screen.getByTestId("rescue-settings"))).toBe(true);
  });

  it("a failed bags read is not «nothing out»: says so, and the form waits behind its button", async () => {
    mockDay();
    const base = get.getMockImplementation();
    get.mockImplementation((url) => (url === "/producers/me/rescue/offers" ? Promise.reject(new Error("500")) : base(url)));
    wrap(<RescueTab />);
    await loaded();
    expect(screen.getByTestId("rescue-load-failed")).toBeTruthy();
    expect(screen.queryByTestId("rescue-publish-today")).toBeNull();
    fireEvent.click(screen.getByTestId("rescue-publish-open"));
    expect(screen.getByTestId("rescue-publish-today")).toBeTruthy();
  });

  it("draws nothing under the orders until every read has answered, so nothing is pushed down", async () => {
    mockDay();
    const base = get.getMockImplementation();
    let answer;
    const slow = new Promise((resolve) => { answer = () => resolve({ data: LOCS }); });
    get.mockImplementation((url) => (url === "/producers/me/locations" ? slow : base(url)));
    wrap(<RescueTab />);
    await act(async () => {});
    expect(screen.queryByTestId("rescue-settings")).toBeNull();
    await act(async () => answer());
    expect(screen.getByTestId("rescue-settings")).toBeTruthy();
  });

  it("two bags with the same hours: each cancel button names its point", async () => {
    const two = [{ id: "l1", label: "חדרה" }, { id: "l2", label: "קיסריה" }].map((l) => ({ ...l, location_precision: "exact" }));
    mockDay({ offers: two.map((l) => ({ ...liveBag(), id: `bag-${l.id}`, producer_location_id: l.id })) });
    const base = get.getMockImplementation();
    get.mockImplementation((url) => (url === "/producers/me/locations" ? Promise.resolve({ data: two }) : base(url)));
    wrap(<RescueTab />);
    await loaded();
    const names = screen.getAllByTestId("rescue-offer-cancel").map((b) => b.getAttribute("aria-label"));
    expect(names[0]).toContain("חדרה");
    expect(names[1]).toContain("קיסריה");
  });

  it.each([
    ["the routine's own bag is skipped", 1500, 1, 0],
    ["a bag published by hand is cancelled, after its question", 2000, 0, 1],
  ])("tomorrow, at a point with a routine: %s", async (_name, price, skips, cancels) => {
    // Noon in Israel on Wednesday 23/12/2026; every day is the routine's.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
    const bag = liveBag({ date: "2026-12-24", price_agorot: price, pickup_start: "2026-12-24T16:00:00Z", pickup_end: "2026-12-24T18:00:00Z" });
    mockDay({ offers: [{ ...bag, producer_location_id: ROUTINE.producer_location_id }] });
    const base = get.getMockImplementation();
    get.mockImplementation((url) => (url === "/producers/me/rescue/schedules" ? Promise.resolve({ data: [ROUTINE] }) : base(url)));
    wrap(<RescueTab />);
    await loaded();
    expect(screen.queryAllByTestId("rescue-schedule-skip")).toHaveLength(skips);
    expect(screen.queryAllByTestId("rescue-offer-cancel")).toHaveLength(cancels);
    vi.useRealTimers();
  });

  it("«נסו שוב» after a failed read reads the lists again and the message goes", async () => {
    mockDay();
    const base = get.getMockImplementation();
    let down = true;
    get.mockImplementation((url) => (down && url === "/producers/me/rescue/offers" ? Promise.reject(new Error("500")) : base(url)));
    wrap(<RescueTab />);
    await loaded();
    down = false;
    fireEvent.click(screen.getByTestId("rescue-load-retry"));
    await waitFor(() => expect(screen.queryByTestId("rescue-load-failed")).toBeNull());
  });

  it.each([
    ["orders", 0],
    ["schedules", 1],
  ])("a failed %s read is said, and nothing claims to be empty", async (list, cancels) => {
    mockDay({ offers: [liveBag()] });
    const base = get.getMockImplementation();
    get.mockImplementation((url) => (url === `/producers/me/rescue/${list}` ? Promise.reject(new Error("500")) : base(url)));
    wrap(<RescueTab />);
    await loaded();
    expect(screen.getByTestId("rescue-load-failed")).toBeTruthy();
    expect(screen.queryAllByTestId("rescue-orders-empty")).toHaveLength(cancels);
    expect(screen.queryAllByTestId("rescue-offer-cancel")).toHaveLength(cancels);
  });

  it("a re-read that fails keeps the bags and orders already on the screen", async () => {
    const bag = liveBag();
    mockDay({ offers: [bag], orders: [{ ...bag, id: "o1", offer_id: bag.id, qty: 1, status: "reserved", pickup_code: "4821" }] });
    const base = get.getMockImplementation();
    wrap(<RescueTab />);
    await loaded();
    get.mockImplementation((url) => (url === "/producers/me/rescue/orders" ? Promise.reject(new Error("500")) : base(url)));
    fireEvent.click(screen.getByTestId("rescue-offer-cancel"));
    fireEvent.click(screen.getByTestId("rescue-offer-cancel-yes"));
    await screen.findByTestId("rescue-load-failed");
    expect(screen.getByTestId("rescue-order-code").textContent).toBe("4821");
  });

  it.each([
    [["reserved", "handed"], "עוד הזמנה אחת שכבר טופלה"],
    [["reserved", "handed", "no_show", "cancelled"], "עוד 3 הזמנות שכבר טופלו"],
    [["handed", "no_show"], "שתי הזמנות שכבר טופלו"],
  ])("what was dealt with is one row that says how many: %s", async (statuses, text) => {
    const bag = liveBag();
    mockDay({ offers: [bag], orders: statuses.map((status, i) => ({ ...bag, id: String(i), offer_id: bag.id, qty: 1, status, handed_at: status === "handed" ? bag.date : null, pickup_code: `000${i}` })) });
    wrap(<RescueTab />);
    await loaded();
    expect(screen.getByTestId("rescue-orders-done").querySelector("summary").textContent).toBe(text);
  });

  it("after a publish the form closes, the new bag is there and the message has the focus", async () => {
    let out = [];
    mockDay();
    const base = get.getMockImplementation();
    get.mockImplementation((url) => (url === "/producers/me/rescue/offers" ? Promise.resolve({ data: out }) : base(url)));
    wrap(<RescueTab />);
    await loaded();
    out = [liveBag()];
    fireEvent.click(screen.getByTestId("rescue-publish-today"));
    const notice = await screen.findByTestId("rescue-tab-notice");
    expect(notice.textContent).toBe(D.published);
    await waitFor(() => expect(notice).toHaveFocus());
    expect(screen.queryByTestId("rescue-publish-today")).toBeNull();
    expect(screen.getAllByTestId("rescue-today-card")).toHaveLength(1);
  });

  it.each([1, 3])("%i bags out: the button comes after today's cards, closed until tapped", async (n) => {
    mockDay({ offers: ["a", "b", "c"].slice(0, n).map((id) => liveBag({ id })) });
    wrap(<RescueTab />);
    await loaded();
    const open = screen.getByTestId("rescue-publish-open");
    expect(before(screen.getAllByTestId("rescue-today-card").at(-1), open)).toBe(true);
    expect(open.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("rescue-publish-today")).toBeNull();
    fireEvent.click(open);
    expect(open.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("rescue-publish-today")).toBeTruthy();
    fireEvent.click(open);
    expect(screen.queryByTestId("rescue-publish-today")).toBeNull();
  });
});

describe("the first read", () => {
  it("is not repeated because a window ended before the screen was opened", async () => {
    const over = { pickup_start: new Date(Date.now() - 2 * HOUR).toISOString(), pickup_end: new Date(Date.now() - HOUR).toISOString() };
    mockDay({ offers: [liveBag(over)] });
    wrap(<RescueTab />);
    await loaded();
    expect(get.mock.calls.filter(([url]) => url === "/producers/me/rescue/offers")).toHaveLength(1);
  });

  it("says it is loading until everything is drawn", async () => {
    mockDay({ offers: [liveBag()] });
    const base = get.getMockImplementation();
    let answer;
    const slow = new Promise((resolve) => { answer = () => resolve({ data: LOCS }); });
    get.mockImplementation((url) => (url === "/producers/me/locations" ? slow : base(url)));
    wrap(<RescueTab />);
    await screen.findByTestId("rescue-today-card");
    expect(screen.getByText(D.loading)).toBeTruthy();
    await act(async () => answer());
    expect(screen.queryByText(D.loading)).toBeNull();
  });
});

describe("a pickup window that ends while the screen is open", () => {
  afterEach(() => vi.useRealTimers());

  it("the lists are read again, so what was not collected shows with no reload", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-12-23T17:00:00Z"));
    const bag = liveBag();
    let leftover = 0;
    mockDay();
    const base = get.getMockImplementation();
    get.mockImplementation((url) => (url === "/producers/me/rescue/offers" ? Promise.resolve({ data: [{ ...bag, leftover }] }) : base(url)));
    wrap(<RescueTab />);
    await loaded();
    expect(screen.queryByTestId("rescue-leftover")).toBeNull();
    leftover = 4;
    await act(async () => {
      vi.setSystemTime(new Date("2026-12-23T19:01:00Z"));
      document.dispatchEvent(new Event("visibilitychange"));
      vi.advanceTimersByTime(60_000);
    });
    expect(await screen.findByTestId("rescue-leftover")).toBeTruthy();
    expect(screen.queryByTestId("rescue-code-box")).toBeNull();
  });
});

describe("«שווי הסל»", () => {
  it("is sent as value_min_agorot when filled", async () => {
    mockDay();
    wrap(<RescueTab />);
    await loaded();
    fireEvent.click(screen.getByTestId("rescue-publish-more"));
    fireEvent.change(screen.getByTestId("rescue-publish-worth"), { target: { value: "45" } });
    fireEvent.click(screen.getByTestId("rescue-publish-today"));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][1].value_min_agorot).toBe(4500);
  });

  it("is left out when not above the price — buyers would never see it", async () => {
    mockDay();
    wrap(<RescueTab />);
    await loaded();
    fireEvent.click(screen.getByTestId("rescue-publish-more"));
    fireEvent.change(screen.getByTestId("rescue-publish-worth"), { target: { value: "15" } });
    fireEvent.click(screen.getByTestId("rescue-publish-today"));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect("value_min_agorot" in post.mock.calls[0][1]).toBe(false);
  });

  it("is left out when empty — no struck price is invented", async () => {
    mockDay();
    wrap(<RescueTab />);
    await loaded();
    fireEvent.click(screen.getByTestId("rescue-publish-today"));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect("value_min_agorot" in post.mock.calls[0][1]).toBe(false);
  });
});

describe("24-hour times", () => {
  it("offers 00–23 and no AM/PM, and sends the picked hour", async () => {
    mockDay();
    wrap(<RescueTab />);
    await loaded();
    const hour = screen.getByTestId("rescue-publish-from-hour");
    const labels = [...hour.querySelectorAll("option")].map((o) => o.textContent);
    expect(labels).toHaveLength(24);
    expect(labels[0]).toBe("00");
    expect(labels[23]).toBe("23");
    expect(screen.getByTestId("rescue-publish-from").textContent).not.toMatch(/AM|PM/);
    expect(screen.getByTestId("rescue-tab").querySelector('input[type="time"]')).toBeNull();
    fireEvent.change(hour, { target: { value: "17" } });
    fireEvent.change(screen.getByTestId("rescue-publish-from-minute"), { target: { value: "30" } });
    fireEvent.click(screen.getByTestId("rescue-publish-today"));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const start = new Date(post.mock.calls[0][1].pickup_start);
    const wall = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(start);
    expect(wall).toBe("17:30");
  });

  it("keeps a value that is off the minute step", () => {
    const onChange = vi.fn();
    wrap(<TimeOfDaySelect value="18:07" onChange={onChange} hourLabel="h" minuteLabel="m" testId="t" />);
    expect(screen.getByTestId("t-minute").value).toBe("07");
    fireEvent.change(screen.getByTestId("t-hour"), { target: { value: "09" } });
    expect(onChange).toHaveBeenCalledWith("09:07");
  });
});

describe("each cancel link names its bag", () => {
  it("shows no cancel box with no live bag", async () => {
    mockDay({ offers: [] });
    wrap(<RescueTab />);
    await loaded();
    expect(screen.queryByTestId("rescue-offer-cancel")).toBeNull();
  });

  it("one bag: its card says the pickup window and how many are reserved", async () => {
    mockDay({ offers: [liveBag({ qty_total: 1, qty_left: 1 })] });
    wrap(<RescueTab />);
    await loaded();
    const label = screen.getByTestId("rescue-today-line").textContent;
    expect(label).toContain("שוריינו 0 מתוך 1");
    // The window is isolated left-to-right, or RTL text shows it reversed.
    expect(label).toMatch(/\u2066\d{2}:\d{2}–\d{2}:\d{2}\u2069/);
    expect(screen.getByTestId("rescue-offer-cancel").getAttribute("aria-label")).toMatch(/^לבטל את הסל, איסוף \u2066\d{2}:\d{2}–\d{2}:\d{2}\u2069$/);
  });

  it("many bags: one card each, and no two cancel links read the same", async () => {
    mockDay({
      offers: [
        liveBag({ id: "a", qty_total: 4 }),
        liveBag({ id: "b", qty_total: 2, pickup_start: new Date(Date.now() + 3 * HOUR).toISOString(), pickup_end: new Date(Date.now() + 4 * HOUR).toISOString() }),
      ],
    });
    wrap(<RescueTab />);
    await loaded();
    expect(screen.getAllByTestId("rescue-today-card")).toHaveLength(2);
    const names = screen.getAllByTestId("rescue-offer-cancel").map((n) => n.getAttribute("aria-label"));
    expect(new Set(names).size).toBe(2);
  });
});

describe("the buyer side", () => {
  const offer = {
    id: "of1",
    price_agorot: 1500,
    value_min_agorot: 4500,
    qty_left: 2,
    pickup_start: new Date(Date.now() + HOUR).toISOString(),
    pickup_end: new Date(Date.now() + 2 * HOUR).toISOString(),
    typical_items: ["לחם מחמצת", "בורקס גבינה", "עוגיות חמאה", "רוגלך שוקולד", "חלה מתוקה"],
    producer: { id: "p1", name: "מאפיית הכרמל", city: "חיפה" },
  };

  it("the bag row wraps its contents to two lines instead of cutting them", () => {
    wrap(<BagRow offer={offer} />);
    const where = screen.getByTestId("rescue-row-where");
    expect(where.className).toContain("line-clamp-2");
    expect(where.className).not.toContain("truncate");
  });

  it("the bag row says «שווי 45 ₪, משלמים 15 ₪» to everyone, in words", () => {
    wrap(<BagRow offer={offer} />);
    expect(screen.getByTestId("rescue-row-worth").textContent).toBe("שווי 45\u00A0₪, משלמים 15\u00A0₪");
  });

  it("the bag row reads no worth when the business gave none", () => {
    wrap(<BagRow offer={{ ...offer, value_min_agorot: null }} />);
    expect(screen.queryByTestId("rescue-row-worth")).toBeNull();
  });

  it.each([
    ["declared", ["milk"]],
    ["not declared", null],
  ])("the bag page always shows the «ask at pickup» line (%s)", (_name, allergens) => {
    wrap(<AllergenSection allergens={allergens} headingId="h" testId="x" askAtPickup />);
    expect(screen.getByTestId("x-ask").textContent).toBe(he.rescue.section.allergens_ask);
  });

  it("the group buy, which does not ask for it, has no such line", () => {
    wrap(<AllergenSection allergens={null} headingId="h" testId="x" />);
    expect(screen.queryByTestId("x-ask")).toBeNull();
    expect(screen.getByTestId("x-none").textContent).toBe(he.rescue.section.allergens_undeclared);
  });
});
