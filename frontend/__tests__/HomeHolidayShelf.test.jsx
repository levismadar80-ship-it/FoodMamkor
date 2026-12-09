// MEH-3993 — the homepage holiday shelf: around a holiday, 3–5 businesses for
// the holiday's search, or nothing at all. Replaces the dismissable
// HolidayBanner (MEH-3986's dismissal test lived in this file's place).
// MEH-4051 — the shelf lists the holiday's DB category, not a free-text match.
import { contractRow, uuidFor } from "./helpers/contract-row";
import { GetFavoritesUsersMeFavoritesGetResponseItem as FAV } from "@/lib/generated/api.zod";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, cleanup, fireEvent } from "@testing-library/react";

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
// MEH-4088: data-prefetch shows what the Link was asked to do on sight; the
// router spy shows what loads on intent.
const routerPrefetch = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch, ...rest }) => <a href={href} data-prefetch={String(prefetch)} {...rest}>{children}</a>,
  useRouter: () => ({ prefetch: routerPrefetch, push: () => {}, replace: () => {} }),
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
import { israelToday } from "@/lib/israel-date";

const SUKKOT = { key: "sukkot", icon: "Leaf", upcoming: false, searchParams: { q: "פירות" }, categorySlug: "fruit" };
const FORCED = { sukkot: SUKKOT };
const CHANUKA = { key: "chanuka", icon: "Flame", upcoming: true, searchParams: { q: "שמן זית" }, categorySlug: "oil" };
// A holiday with no category (pesach's «כשר לפסח») keeps the free-text search.
const PESACH = { key: "pesach", icon: "Sparkle", upcoming: false, searchParams: { q: "כשר לפסח" } };
// Ids differ per environment, so the shelf resolves them by slug.
const CATEGORIES = [{ id: 19, slug: "oil" }, { id: 7, slug: "fruit" }, { id: 4, slug: "bread" }];
const producer = (i, extra = {}) =>
  contractRow(FAV._zod.def.shape.producer, { id: uuidFor(`p${i}`), name: `בית בד ${i}`, city: "גליל", slug: `oil-${i}`, images: [], ...extra });
const many = (n) => Array.from({ length: n }, (_, i) => producer(i + 1));
// The free text's two kinds of hit, as measured on prod 30/11: a greengrocer
// whose description names «שמן זית», and a bakery that has «שמן» and «זיתים»
// only as separate words («בלי סוכר, שמן ושמרים» · «עם זיתים»).
const NAMES_IT = producer(50, { name: "סנדרה", description: "טחינה וחלבה, שמן זית, נבטים ודבש" });
const WORDS_APART = producer(51, { name: "מאפייה", description: "בלי סוכר, שמן ושמרים. אפשר להוסיף זיתים" });

/** @param {{ rows?: any, text?: any[], fail?: boolean, holiday?: any, mode?: any, categories?: any }} opts */
async function mount({ rows = [], text = [], fail = false, holiday = CHANUKA, mode = Promise.resolve({ data: { enabled: false } }), categories = Promise.resolve({ data: CATEGORIES }) } = {}) {
  getActiveHoliday.mockImplementation((key) => (key ? FORCED[key] ?? null : holiday));
  apiGet.mockImplementation((url, opts) => {
    if (url === "/holiday-mode") return mode;
    if (url === "/categories") return categories;
    if (url === "/producers") {
      if (fail) return Promise.reject(new Error("503"));
      // `rows` answers the category (or a category-less holiday's search);
      // `text` answers the free-text fill of a holiday that has a category.
      const fill = opts.params.category == null && holiday?.categorySlug;
      if (fill) return Promise.resolve({ data: text });
      const data = typeof rows === "function" ? rows(opts.params) : rows;
      return data instanceof Promise ? data : Promise.resolve({ data });
    }
    return Promise.resolve({ data: [] });
  });
  await act(async () => {
    render(<HomeHolidayShelf />);
  });
  await settle();
}
// The shelf's load is a chain (categories → category → fill); let it finish.
async function settle() {
  for (let i = 0; i < 3; i += 1) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}
const shelf = () => screen.queryByTestId("home-holiday-shelf");
const producersCalls = () => apiGet.mock.calls.filter(([url]) => url === "/producers");
const categoryCalls = () => producersCalls().filter(([, o]) => o.params.category != null);
const textCalls = () => producersCalls().filter(([, o]) => o.params.q != null);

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
    // MEH-4285: rows from the category → the holiday's own page.
    expect(all.getAttribute("href")).toBe("/producers/holiday/hanukkah");
  });

  it("MEH-4088: the link to all results loads /producers on intent, not on sight", async () => {
    routerPrefetch.mockClear();
    await mount({ rows: many(3) });
    const all = screen.getByRole("link", { name: /לכל השמנים/ });
    expect(all.getAttribute("data-prefetch")).toBe("false");
    expect(routerPrefetch).not.toHaveBeenCalled();
    fireEvent.touchStart(all);
    expect(routerPrefetch).toHaveBeenCalledWith("/producers/holiday/hanukkah");
  });

  it("asks for the holiday's category (by its id here) with a limit of 5; a full category needs no free text; shows at most 5", async () => {
    await mount({ rows: many(7), text: [NAMES_IT] });
    expect(producersCalls()).toHaveLength(1);
    expect(producersCalls()[0][1]).toEqual({ params: { category: 19, limit: HOLIDAY_SHELF_MAX } });
    expect(HOLIDAY_SHELF_MAX).toBe(5);
    expect(shelf().querySelectorAll("li")).toHaveLength(5);
  });

  it("2 in the category + the free text → fills with the business that names «שמן זית», never the one with the words apart", async () => {
    await mount({ rows: many(2), text: [WORDS_APART, NAMES_IT] });
    expect(textCalls()[0][1]).toEqual({ params: { q: "שמן זית", limit: 20 } });
    expect(screen.getAllByTestId("card").map((c) => c.textContent)).toEqual(["בית בד 1", "בית בד 2", "סנדרה"]);
    expect(screen.queryByText("מאפייה")).toBeNull();
    // MEH-4285: only 2 from the category — the holiday page would be thin
    // (noindex), so the link keeps the category list.
    expect(shelf().querySelector("a[href]").getAttribute("href")).toBe("/producers?category=19");
  });

  it("text that says it does NOT sell the phrase, or uses it as an ingredient, does not fill the shelf", async () => {
    const said = (i, description) => producer(60 + i, { name: `עסק ${i}`, description });
    await mount({
      rows: many(2),
      text: [
        said(1, "לחם בלי שמן זית"),
        said(2, "מאפים ללא סוכר ושמן זית"),
        said(3, "פוקאצ'ה אפויה בשמן זית"),
        said(4, "טחינה, ושמן זית מהגליל"),
      ],
    });
    expect(screen.getAllByTestId("card").map((c) => c.textContent)).toEqual(["בית בד 1", "בית בד 2", "עסק 4"]);
  });

  it.each([
    ["a negation with a prefix", "מאפים שאין בהם שמן זית", 0],
    ["«מבלי»", "מבלי שמן זית", 0],
    ["the phrase running into more letters («שמן זיתים»)", "עוגה עם שמן זיתים", 0],
    ["a joined letter that is not a prefix («מ», like «מדבש»)", "ממשמן זית", 0],
    ["a negation in the sentence before", "אנחנו ללא סוכר. שמן זית כתית מהגליל", 1],
    ["«ה» prefix", "השמן זית שלנו", 1],
  ])("%s → counts: %s", async (_label, description, extra) => {
    await mount({ rows: many(2), text: [producer(80, { name: "עסק", description }), NAMES_IT] });
    // NAMES_IT always fills one slot; the probe adds a fourth card only if it counts.
    expect(screen.getAllByTestId("card")).toHaveLength(3 + extra);
    expect(screen.queryByText("עסק") !== null).toBe(extra === 1);
  });

  it("a business that negates the phrase once and sells it elsewhere still counts", async () => {
    await mount({ rows: many(2), text: [producer(70, { name: "עסק", description: "עוגות בלי שמן זית. בחנות גם שמן זית כתית" })] });
    expect(screen.getAllByTestId("card")).toHaveLength(3);
  });

  it("a business both in the category and in the free text appears once", async () => {
    const both = producer(1, { description: "שמן זית מבית הבד" });
    await mount({ rows: [both, producer(2)], text: [both, NAMES_IT] });
    expect(screen.getAllByTestId("card").map((c) => c.textContent)).toEqual(["בית בד 1", "בית בד 2", "סנדרה"]);
  });

  it("the category alone is short and the free text names it nowhere → nothing on screen", async () => {
    await mount({ rows: many(2), text: [WORDS_APART] });
    expect(textCalls(), "control: the shelf did try to fill").toHaveLength(1);
    expect(shelf()).toBeNull();
  });

  it("the holiday's category is missing from /categories → only businesses naming the phrase; the link searches it", async () => {
    const named = [NAMES_IT, producer(52, { short_description: "שמן זית כתית" }), producer(53, { top_product_name: "שמן זית 750 מ״ל" })];
    await mount({ rows: many(3), text: [...named, WORDS_APART], categories: Promise.resolve({ data: CATEGORIES.filter((c) => c.slug !== "oil") }) });
    expect(categoryCalls()).toHaveLength(0);
    expect(screen.getAllByTestId("card")).toHaveLength(3);
    expect(screen.queryByText("מאפייה")).toBeNull();
    expect(shelf().querySelector("a[href]").getAttribute("href")).toBe(`/producers?q=${encodeURIComponent("שמן זית")}`);
  });

  it("/categories fails → the free-text fill still runs; with 3 businesses naming the phrase the shelf shows", async () => {
    await mount({ text: [NAMES_IT, producer(52, { name: "שמן זית מהגליל" }), producer(53, { description: "שמן זית" })], categories: Promise.reject(new Error("503")) });
    expect(categoryCalls()).toHaveLength(0);
    expect(screen.getAllByTestId("card")).toHaveLength(3);
  });

  it("the category request fails → the fill still counts", async () => {
    await mount({ rows: () => Promise.reject(new Error("503")), text: [NAMES_IT] });
    expect(textCalls(), "control: the fill ran").toHaveLength(1);
    expect(shelf()).toBeNull();
  });

  it("a holiday with no category keeps its free-text search, and its link", async () => {
    await mount({ rows: many(3), holiday: PESACH });
    expect(producersCalls()[0][1]).toEqual({ params: { q: "כשר לפסח", limit: HOLIDAY_SHELF_MAX } });
    expect(apiGet.mock.calls.filter(([url]) => url === "/categories")).toHaveLength(0);
    expect(shelf().querySelector("a[href]").getAttribute("href")).toBe(`/producers?q=${encodeURIComponent("כשר לפסח")}`);
  });

  it("1 business → renders nothing", async () => {
    await mount({ rows: many(1) });
    expect(categoryCalls(), "control: the shelf did ask").toHaveLength(1);
    expect(shelf()).toBeNull();
  });

  it("0 businesses → renders nothing", async () => {
    await mount({ rows: [] });
    expect(categoryCalls(), "control: the shelf did ask").toHaveLength(1);
    expect(shelf()).toBeNull();
  });

  it("2 businesses → renders nothing", async () => {
    await mount({ rows: many(2) });
    expect(categoryCalls(), "control: the shelf did ask").toHaveLength(1);
    expect(shelf()).toBeNull();
    expect(screen.queryByText("לקראת חנוכה")).toBeNull();
  });

  it("the requests fail → renders nothing", async () => {
    await mount({ fail: true });
    expect(producersCalls(), "control: the shelf did ask, category and fill").toHaveLength(2);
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
    apiGet.mockImplementation((url) => {
      if (url === "/producers") return pending;
      return Promise.resolve({ data: url === "/categories" ? CATEGORIES : [] });
    });
    await act(async () => { releaseMode({ data: { enabled: true, key: "sukkot" } }); });
    expect(producersCalls().at(-1)[1].params.category, "control: the override's category was asked").toBe(7);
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
    await settle();
    expect(categoryCalls()).toHaveLength(1);
    expect(shelf()).not.toBeNull();
  });

  it("no holiday → no observer at all", async () => {
    await mount({ rows: many(3), holiday: null });
    expect(observers).toHaveLength(0);
    expect(producersCalls()).toHaveLength(0);
  });
});

// MEH-3993, 05/12: from 04/12 (Hanukkah) the shelf read its rows when the reader
// scrolled near it and then inserted a ~450px section, in view, above
// «מה קורה» (CLS 0.565, spec 65 [mobile]). With the server's seed it is in
// the server HTML and never reads or observes anything.
describe("HomeHolidayShelf — rows that came with the page (MEH-3993, 05/12)", () => {
  let observers;
  class FakeIO {
    constructor(cb, opts) { this.cb = cb; this.opts = opts; this.els = []; observers.push(this); }
    observe(el) { this.els.push(el); }
    disconnect() { this.els = []; }
  }
  beforeEach(() => { observers = []; window.IntersectionObserver = FakeIO; });
  afterEach(() => { delete window.IntersectionObserver; });

  const SEED = {
    day: israelToday(),
    holiday: CHANUKA,
    shelf: { query: "category:oil", href: "/producers?category=19", rows: many(3), categoryCount: 3 },
  };

  it("the server HTML already holds the section with its cards, not a 1px sentinel", async () => {
    const { renderToString } = await import("react-dom/server");
    const html = renderToString(<HomeHolidayShelf initialSeed={SEED} />);
    expect(html).toContain('data-testid="home-holiday-shelf"');
    expect(html).not.toContain("home-holiday-shelf-sentinel");
    expect(html.match(/data-testid="card"/g)).toHaveLength(3);
  });

  it("hydrating the server HTML raises no mismatch (React 418)", async () => {
    const { renderToString } = await import("react-dom/server");
    const { hydrateRoot } = await import("react-dom/client");
    const html = renderToString(<HomeHolidayShelf initialSeed={SEED} />);
    const box = document.createElement("div");
    box.innerHTML = html;
    document.body.appendChild(box);
    const errors = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...a) => errors.push(a.join(" ")));
    await act(async () => {
      hydrateRoot(box, <HomeHolidayShelf initialSeed={SEED} />, { onRecoverableError: (e) => errors.push(String(e)) });
    });
    spy.mockRestore();
    expect(errors).toEqual([]);
    expect(box.querySelectorAll("li")).toHaveLength(3);
    box.remove();
  });

  it("a cached page from an earlier Israel day: the shelf decides the holiday again in the browser", async () => {
    getActiveHoliday.mockImplementation((key) => (key ? null : null));
    apiGet.mockResolvedValue({ data: { enabled: false } });
    await act(async () => { render(<HomeHolidayShelf initialSeed={{ ...SEED, day: "2000-01-01" }} />); });
    await settle();
    expect(apiGet.mock.calls.map((c) => c[0])).toEqual(["/holiday-mode"]);
    expect(shelf(), "the holiday ended since the page was cached").toBeNull();
  });

  it("after hydration: no request, no observer, the same three cards", async () => {
    apiGet.mockResolvedValue({ data: [] });
    await act(async () => { render(<HomeHolidayShelf initialSeed={SEED} />); });
    await settle();
    expect(apiGet, "neither /holiday-mode nor the rows are read again").not.toHaveBeenCalled();
    expect(observers).toHaveLength(0);
    expect(shelf().querySelectorAll("li")).toHaveLength(3);
  });

  it("the server knew there is no holiday → nothing, and nothing is read", async () => {
    await act(async () => { render(<HomeHolidayShelf initialSeed={{ day: israelToday(), holiday: null, shelf: null }} />); });
    expect(shelf()).toBeNull();
    expect(apiGet).not.toHaveBeenCalled();
    expect(observers).toHaveLength(0);
  });

  it("the server could not read the rows → the shelf reads them near the viewport, as before", async () => {
    getActiveHoliday.mockReturnValue(CHANUKA);
    apiGet.mockImplementation((url) => {
      if (url === "/categories") return Promise.resolve({ data: CATEGORIES });
      if (url === "/producers") return Promise.resolve({ data: many(3) });
      return Promise.resolve({ data: { enabled: false } });
    });
    await act(async () => { render(<HomeHolidayShelf initialSeed={{ day: israelToday(), holiday: CHANUKA, shelf: null }} />); });
    expect(screen.getByTestId("home-holiday-shelf-sentinel")).toBeTruthy();
    expect(observers).toHaveLength(1);
    await act(async () => { observers[0].cb([{ isIntersecting: true }]); });
    await settle();
    expect(shelf().querySelectorAll("li")).toHaveLength(3);
  });
});
