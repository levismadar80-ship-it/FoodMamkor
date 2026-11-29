// MEH-3993 — the homepage holiday shelf: around a holiday, 3–5 businesses for
// the holiday's search, or nothing at all. Replaces the dismissable
// HolidayBanner (MEH-3986's dismissal test lived in this file's place).
import { contractRow, uuidFor } from "./helpers/contract-row";
import { GetFavoritesUsersMeFavoritesGetResponseItem as FAV } from "@/lib/generated/api.zod";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, cleanup } from "@testing-library/react";

const MESSAGES = {
  "group_buys.holiday_banner.eyebrow": "לקראת {name}",
  "holidays.chanuka.name": "חנוכה",
  "holidays.chanuka.shelf_heading": "שמן זית מהמסיק של השנה",
  "holidays.chanuka.tagline": "כתית מעולה, ישר מבית הבד.",
  "holidays.chanuka.cta": "לכל השמנים",
  "holidays.sukkot.name": "סוכות",
  "holidays.sukkot.tagline": "פירות העונה",
  "holidays.sukkot.cta": "הצגת פירות",
};
vi.mock("next-intl", () => ({
  useTranslations: (ns) => {
    const t = (key, vars) => {
      const msg = MESSAGES[`${ns}.${key}`] ?? `${ns}.${key}`;
      return vars ? msg.replace("{name}", vars.name) : msg;
    };
    t.has = (key) => `${ns}.${key}` in MESSAGES;
    return t;
  },
  useLocale: () => "he",
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/hooks/useScrollAffordance", () => ({
  default: () => ({ scrollRef: { current: null }, canScrollStart: false, canScrollEnd: false }),
  ScrollArrows: () => null,
}));
vi.mock("@/components/BusinessCtaLink", () => ({ default: () => null }));
// ProducerCard is reused as-is (its own suites cover it); here it only has to
// say which business it got.
vi.mock("@/components/ProducerCard", () => ({
  default: ({ producer }) => <article data-testid="card">{producer.name}</article>,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt, src }) => <img alt={alt} src={src} />,
}));
const apiGet = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a) } }));
const getActiveHoliday = vi.fn();
vi.mock("@/lib/holidays", () => ({ getActiveHoliday: (...a) => getActiveHoliday(...a) }));

import HomeHolidayShelf, { HOLIDAY_SHELF_MAX } from "@/app/[locale]/home/HomeHolidayShelf";

const SUKKOT = { key: "sukkot", icon: "Leaf", upcoming: false, searchParams: { q: "פירות" } };
const FORCED = { sukkot: SUKKOT };
const CHANUKA = { key: "chanuka", icon: "Flame", upcoming: true, searchParams: { q: "שמן זית" } };
const producer = (i) =>
  contractRow(FAV._zod.def.shape.producer, { id: uuidFor(`p${i}`), name: `בית בד ${i}`, city: "גליל", slug: `oil-${i}`, images: [] });
const many = (n) => Array.from({ length: n }, (_, i) => producer(i + 1));

/** @param {{ rows?: any[], fail?: boolean, holiday?: any, mode?: any }} opts */
async function mount({ rows = [], fail = false, holiday = CHANUKA, mode = Promise.resolve({ data: { enabled: false } }) } = {}) {
  getActiveHoliday.mockImplementation((key) => (key ? FORCED[key] ?? null : holiday));
  apiGet.mockImplementation((url, opts) => {
    if (url === "/holiday-mode") return mode;
    if (url === "/producers") {
      if (fail) return Promise.reject(new Error("503"));
      return Promise.resolve({ data: typeof rows === "function" ? rows(opts.params.q) : rows });
    }
    return Promise.resolve({ data: [] });
  });
  await act(async () => {
    render(<HomeHolidayShelf />);
  });
}
const shelf = () => screen.queryByTestId("home-holiday-shelf");
const producersCalls = () => apiGet.mock.calls.filter(([url]) => url === "/producers");

beforeEach(() => {
  cleanup();
  apiGet.mockReset();
  getActiveHoliday.mockReset();
});

describe("HomeHolidayShelf (MEH-3993)", () => {
  it("3 businesses → eyebrow, heading, subline, 3 cards and the link to all results", async () => {
    await mount({ rows: many(3) });
    expect(shelf()).not.toBeNull();
    expect(screen.getByText("לקראת חנוכה")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "שמן זית מהמסיק של השנה" })).toBeTruthy();
    expect(screen.getByText("כתית מעולה, ישר מבית הבד.")).toBeTruthy();
    expect(shelf().querySelectorAll("li")).toHaveLength(3);
    const all = screen.getByRole("link", { name: /לכל השמנים/ });
    expect(all.getAttribute("href")).toBe(`/producers?q=${encodeURIComponent("שמן זית")}`);
  });

  it("asks for the holiday's query with a limit of 5, and shows at most 5", async () => {
    await mount({ rows: many(7) });
    expect(producersCalls()).toHaveLength(1);
    expect(producersCalls()[0][1]).toEqual({ params: { q: "שמן זית", limit: HOLIDAY_SHELF_MAX } });
    expect(HOLIDAY_SHELF_MAX).toBe(5);
    expect(shelf().querySelectorAll("li")).toHaveLength(5);
  });

  it("2 businesses → renders nothing", async () => {
    await mount({ rows: many(2) });
    expect(producersCalls(), "control: the shelf did ask").toHaveLength(1);
    expect(shelf()).toBeNull();
    expect(screen.queryByText("לקראת חנוכה")).toBeNull();
  });

  it("the request fails → renders nothing", async () => {
    await mount({ fail: true });
    expect(producersCalls(), "control: the shelf did ask").toHaveLength(1);
    expect(shelf()).toBeNull();
  });

  it("no holiday → no request and nothing on screen", async () => {
    await mount({ rows: many(3), holiday: null });
    expect(producersCalls()).toHaveLength(0);
    expect(shelf()).toBeNull();
  });

  it("no close button, no colour, no border or shadow — content, not an alert", async () => {
    await mount({ rows: many(3) });
    expect(screen.queryByRole("button", { name: /סגרו|close/i })).toBeNull();
    // ProducerCard is mocked, so every element here is the shelf's own markup.
    const own = [shelf(), ...shelf().querySelectorAll("*")];
    expect(own.length, "control: the shelf has children").toBeGreaterThan(5);
    expect(own.filter((el) => el.hasAttribute("style"))).toEqual([]);
    const bad = own.filter((el) => /(^|\s)(border|shadow)(-|\s|$)|#[0-9a-f]{3,8}/i.test(el.getAttribute("class") ?? ""));
    expect(bad.map((el) => el.getAttribute("class"))).toEqual([]);
  });

  it("an override that swaps the holiday never shows the old holiday's businesses", async () => {
    let releaseMode;
    const mode = new Promise((res) => { releaseMode = res; });
    // Chanuka's query answers at once; the override's query never answers.
    const pending = new Promise(() => {});
    apiGet.mockReset();
    await mount({ holiday: CHANUKA, mode, rows: () => many(3) });
    expect(screen.getByText("לקראת חנוכה"), "control: the date-based shelf rendered").toBeTruthy();
    apiGet.mockImplementation((url) => (url === "/producers" ? pending : Promise.resolve({ data: [] })));
    await act(async () => { releaseMode({ data: { enabled: true, key: "sukkot" } }); });
    expect(producersCalls().at(-1)[1].params.q, "control: the override's query was asked").toBe("פירות");
    expect(shelf()).toBeNull();
  });

  it("/holiday-mode failing leaves the date-based shelf in place", async () => {
    await mount({ rows: many(3), mode: Promise.reject(new Error("502")) });
    expect(shelf()).not.toBeNull();
  });
  it("a holiday without shelf words falls back: heading = name, link = cta; during the holiday no repeated eyebrow", async () => {
    await mount({ rows: many(3), holiday: SUKKOT });
    expect(screen.getByRole("heading", { name: "סוכות" })).toBeTruthy();
    expect(screen.getAllByText("סוכות")).toHaveLength(1);
    expect(screen.getByText("פירות העונה")).toBeTruthy();
    expect(screen.getByRole("link", { name: /הצגת פירות/ })).toBeTruthy();
  });
});

describe("HomeHolidayShelf — fetches only near the viewport", () => {
  let observers;
  class FakeIO {
    constructor(cb, opts) { this.cb = cb; this.opts = opts; this.els = []; observers.push(this); }
    observe(el) { this.els.push(el); }
    disconnect() { this.els = []; }
    fire() { this.cb([{ isIntersecting: true }]); }
  }
  beforeEach(() => { observers = []; window.IntersectionObserver = FakeIO; });
  afterEach(() => { delete window.IntersectionObserver; });

  it("first paint: a sentinel, an observer on it, and no request until it nears the screen", async () => {
    await mount({ rows: many(3) });
    expect(producersCalls(), "no request before the shelf is near").toHaveLength(0);
    const sentinel = screen.getByTestId("home-holiday-shelf-sentinel");
    expect(observers).toHaveLength(1);
    expect(observers[0].els).toEqual([sentinel]);
    expect(observers[0].opts.rootMargin).toBe("600px 0px");
    await act(async () => { observers[0].fire(); });
    expect(producersCalls()).toHaveLength(1);
    expect(shelf()).not.toBeNull();
  });

  it("no holiday → no observer at all", async () => {
    await mount({ rows: many(3), holiday: null });
    expect(observers).toHaveLength(0);
    expect(producersCalls()).toHaveLength(0);
  });
});
