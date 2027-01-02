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
  "home.seasonal.heading": "עכשיו בעונה",
  "stories.items.oil_press.eyebrow": "סיפור לחנוכה",
  "stories.items.oil_press.title": "השמן של השנה כבר בבקבוקים",
};
vi.mock("next-intl", () => ({
  useTranslations: (ns) => {
    const t = (key, vars) => {
      const full = ns ? `${ns}.${key}` : key;
      const msg = MESSAGES[full] ?? full;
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

// MEH-3080 (11/12): the shelf is now the ONE seasonal section; it also picks
// the holiday's story (through useActiveHoliday, which reads /holiday-mode
// and the layout's clock). No story holiday unless a test sets one.
const storyHoliday = vi.hoisted(() => vi.fn(() => null));
vi.mock("@/lib/use-active-holiday", () => ({ default: () => storyHoliday() }));

import HomeHolidayShelf, { HOLIDAY_SHELF_MAX, withoutShown } from "@/app/[locale]/home/HomeHolidayShelf";

const SUKKOT = { key: "sukkot", icon: "Leaf", upcoming: false, searchParams: { q: "פירות" }, categorySlug: "fruit" };
const FORCED = { sukkot: SUKKOT };
const CHANUKA = { key: "chanuka", icon: "Flame", upcoming: true, searchParams: { q: "שמן זית" }, categorySlug: "oil" };
// A holiday with no category (pesach's «כשר לפסח») keeps the free-text search.
const PESACH = { key: "pesach", icon: "Wine", upcoming: false, searchParams: { q: "כשר לפסח" } };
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

/** @param {{ rows?: any, text?: any[], fail?: boolean, holiday?: any, mode?: any, categories?: any, props?: any, before?: () => void, options?: any }} opts */
async function mount({ rows = [], text = [], fail = false, holiday = CHANUKA, mode = Promise.resolve({ data: { enabled: false } }), categories = Promise.resolve({ data: CATEGORIES }), props = {}, before = () => {}, options = {} } = {}) {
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
  before();
  await act(async () => {
    render(<HomeHolidayShelf {...props} />, options);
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
  storyHoliday.mockReset();
  storyHoliday.mockReturnValue(null);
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

  it("asks for the holiday's category (by its id here), 20 rows to choose from; a full category needs no free text; shows at most 5", async () => {
    await mount({ rows: many(7), text: [NAMES_IT] });
    expect(producersCalls()).toHaveLength(1);
    expect(producersCalls()[0][1]).toEqual({ params: { category: 19, limit: 20 } });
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

  it("MEH-3080: a business with the category only as a side line (vegetables first) yields to the category's own", async () => {
    const oil = (i) => producer(i, { categories: [{ id: 19, name: "שמנים", slug: "oil" }] });
    const greengrocer = producer(60, { name: "ירקן", categories: [{ id: 1, name: "ירקות", slug: "vegetables" }, { id: 19, name: "שמנים", slug: "oil" }] });
    await mount({ rows: [greengrocer, oil(1), oil(2), oil(3)] });
    expect(screen.getAllByTestId("card").map((c) => c.textContent)).toEqual(["בית בד 1", "בית בד 2", "בית בד 3"]);
  });

  it("MEH-3080: a side-line business still fills the shelf up to its minimum of 3", async () => {
    const oil = (i) => producer(i, { categories: [{ id: 19, name: "שמנים", slug: "oil" }] });
    const greengrocer = producer(60, { name: "ירקן", categories: [{ id: 1, name: "ירקות", slug: "vegetables" }, { id: 19, name: "שמנים", slug: "oil" }] });
    await mount({ rows: [greengrocer, oil(1), oil(2)] });
    expect(screen.getAllByTestId("card").map((c) => c.textContent)).toEqual(["בית בד 1", "בית בד 2", "ירקן"]);
  });

  it("MEH-3080: a free-text match that names the phrase comes before a side-line business", async () => {
    const oil = (i) => producer(i, { categories: [{ id: 19, name: "שמנים", slug: "oil" }] });
    const greengrocer = producer(60, { name: "ירקן", categories: [{ id: 1, name: "ירקות", slug: "vegetables" }, { id: 19, name: "שמנים", slug: "oil" }] });
    await mount({ rows: [greengrocer, oil(1), oil(2)], text: [NAMES_IT] });
    expect(screen.getAllByTestId("card").map((c) => c.textContent)).toEqual(["בית בד 1", "בית בד 2", "סנדרה"]);
  });

  it("MEH-3080: a side-line business whose own description names the phrase leads (read before parsing)", async () => {
    const oil = (i) => producer(i, { categories: [{ id: 19, name: "שמנים", slug: "oil" }] });
    const farm = producer(61, { name: "משק", description: "ירקות, פירות ושמן זית מהמסיק", categories: [{ id: 1, name: "ירקות", slug: "vegetables" }, { id: 19, name: "שמנים", slug: "oil" }] });
    await mount({ rows: [farm, oil(1), oil(2), oil(3)] });
    expect(screen.getAllByTestId("card").map((c) => c.textContent)).toEqual(["משק", "בית בד 1", "בית בד 2", "בית בד 3"]);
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

  // 02/01/2027: the page came with tu bishvat's rows, so no sentinel was there
  // to watch; the browser's date said another holiday, whose rows never loaded.
  it("the server's holiday is not the browser's → the browser's rows still load near the screen", async () => {
    const seed = { key: "sukkot", asOf: "2026-10-05T09:00:00.000Z", rows: many(3), href: "/producers?category=7", categoryCount: 3 };
    // Hydrated, as in a browser: a plain render() reads the browser's date at
    // once and never meets the seeded rows.
    const { renderToString } = await import("react-dom/server");
    const container = document.createElement("div");
    document.body.append(container);
    await mount({ rows: many(4), props: { seed }, before: () => { container.innerHTML = renderToString(<HomeHolidayShelf seed={seed} />); }, options: { container, hydrate: true } });
    expect(shelf(), "the seeded rows answer another holiday").toBeNull();
    const sentinel = screen.getByTestId("home-holiday-shelf-sentinel");
    expect(observers.flatMap((o) => o.els)).toEqual([sentinel]);
    await act(async () => { observers.at(-1).fire(); });
    await settle();
    expect(categoryCalls().map(([, o]) => o.params.category)).toEqual([19]);
    expect(shelf().querySelectorAll("li")).toHaveLength(4);
  });

  it("no holiday → no observer at all", async () => {
    await mount({ rows: many(3), holiday: null });
    expect(observers).toHaveLength(0);
    expect(producersCalls()).toHaveLength(0);
  });
});

// 05/12 (MEH-4110 pattern) — the shelf's rows come with the page. Without them the shelf drew
// a 1px sentinel, read its rows when it neared the viewport, and then pushed
// «מה קורה» off a phone screen (CLS 0.57, flows/65 load guard, 05/12).
describe("HomeHolidayShelf — server seed (05/12, MEH-4110 pattern)", () => {
  const SEED = { key: "sukkot", asOf: "2026-10-05T09:00:00.000Z", rows: many(3), href: "/producers?category=7", categoryCount: 3 };

  it("a seed puts the shelf in the server HTML, before any effect runs", async () => {
    const { renderToString } = await import("react-dom/server");
    getActiveHoliday.mockImplementation((key) => (key ? FORCED[key] ?? null : SUKKOT));
    const html = renderToString(<HomeHolidayShelf seed={SEED} />);
    expect(html).toContain('data-testid="home-holiday-shelf"');
    expect(html.match(/data-testid="card"/g)).toHaveLength(3);
    // Control: the same render with no seed has no rows yet (it holds the
    // holiday's heading and reads them in the browser).
    const bare = renderToString(<HomeHolidayShelf />);
    expect(bare).not.toContain('data-testid="home-holiday-shelf"');
  });

  it("a seed of an upcoming holiday keeps its eyebrow «לקראת …» in the server HTML", async () => {
    const { renderToString } = await import("react-dom/server");
    // A key alone resolves like an admin override, which is never upcoming.
    getActiveHoliday.mockImplementation((key) => (key === "chanuka" ? { ...CHANUKA, upcoming: false } : CHANUKA));
    const html = renderToString(<HomeHolidayShelf seed={{ key: "chanuka", upcoming: true, asOf: "2026-12-01T09:00:00.000Z", rows: many(3), href: "/producers?category=19", categoryCount: 3 }} />);
    expect(html).toContain("לקראת חנוכה");
  });

  it("a seeded shelf does not read its rows again in the browser", async () => {
    getActiveHoliday.mockImplementation((key) => (key ? FORCED[key] ?? null : SUKKOT));
    apiGet.mockImplementation((url) =>
      url === "/holiday-mode" ? Promise.resolve({ data: { enabled: false } }) : Promise.resolve({ data: [] }),
    );
    await act(async () => {
      render(<HomeHolidayShelf seed={SEED} />);
    });
    await settle();
    expect(shelf()).not.toBeNull();
    expect(shelf().querySelectorAll("li")).toHaveLength(3);
    expect(producersCalls()).toHaveLength(0);
  });
});

describe("withoutShown — the shelf skips what the grid already shows (MEH-3080)", () => {
  const r = (id) => ({ id });
  it("drops businesses the grid shows while 3 or more remain", () => {
    expect(withoutShown([r(1), r(2), r(3), r(4), r(5)], [2, "5"]).map((p) => p.id)).toEqual([1, 3, 4]);
  });
  it("keeps just enough shown ones, after the fresh ones, to reach 3", () => {
    expect(withoutShown([r(1), r(2), r(3), r(4)], [1, 2, 3]).map((p) => p.id)).toEqual([4, 1, 2]);
  });
  it("nothing shown → the rows as they were", () => {
    expect(withoutShown([r(1), r(2)], [])).toEqual([r(1), r(2)]);
  });
});

// MEH-3080 (11/12): the holiday's shelf and its story are one section under one
// heading. «עכשיו בעונה» left it for the businesses list on 28/12/2026
// (HomeSeasonalNow.test.jsx).
describe("HomeHolidayShelf — one section for the holiday (MEH-3080)", () => {
  const STORY = {
    slug: "oil-press",
    namespace: "stories.items.oil_press",
    producerSlug: "beit-bad",
    holidayKey: "chanuka",
    coverImage: "https://res.cloudinary.com/demo/image/upload/oil.jpg",
    published: true,
    structure: [],
  };
  const section = () => screen.queryByTestId("home-season");

  it("holiday shelf + story: one section, one h2, in that order (story after the businesses, Sapir 13/12)", async () => {
    storyHoliday.mockReturnValue({ key: "chanuka" });
    await mount({ rows: many(3), props: { stories: [STORY] } });
    expect(screen.getAllByTestId("home-season")).toHaveLength(1);
    const h2s = section().querySelectorAll("h2");
    expect(h2s).toHaveLength(1);
    expect(h2s[0].textContent).toBe("שמן זית מהמסיק של השנה");
    const story = screen.getByTestId("home-holiday-story");
    const rows = screen.getByTestId("home-holiday-shelf");
    for (const el of [story, rows]) expect(section().contains(el)).toBe(true);
    expect(rows.compareDocumentPosition(story) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The story is one link with a small cover, not a heading card.
    expect(story.getAttribute("href")).toBe("/stories/oil-press");
    expect(story.textContent).toContain("השמן של השנה כבר בבקבוקים");
    expect(story.querySelector("h2, h3")).toBeNull();
  });

  it("leaves out businesses of the «עכשיו בעונה» row, and repeats only to keep its three", async () => {
    const names = () => shelf().textContent;
    const seasonIds = [uuidFor("p1"), uuidFor("p2")];
    await mount({ rows: many(5), props: { seasonIds } });
    for (const n of [1, 2]) expect(names()).not.toContain(`בית בד ${n}`);
    for (const n of [3, 4, 5]) expect(names()).toContain(`בית בד ${n}`);
    cleanup();
    await mount({ rows: many(4), props: { seasonIds } });
    for (const n of [1, 3, 4]) expect(names()).toContain(`בית בד ${n}`);
  });

  it("links to the season page only when the «עכשיו בעונה» row, which has the link, is not on the page", async () => {
    await mount({ rows: many(3) });
    expect(screen.getByTestId("home-season-hub-link")).toHaveAttribute("href", "/producers/season");
    cleanup();
    await mount({ rows: many(5), props: { seasonIds: [uuidFor("p80")] } });
    expect(shelf()).not.toBeNull();
    expect(screen.queryByTestId("home-season-hub-link")).toBeNull();
  });

  it("a story for the holiday but too few shelf businesses: the holiday heading and the story line", async () => {
    storyHoliday.mockReturnValue({ key: "chanuka" });
    await mount({ rows: many(1), props: { stories: [STORY] } });
    expect(section().querySelector("h2").textContent).toBe("שמן זית מהמסיק של השנה");
    expect(screen.getByTestId("home-holiday-story")).toBeTruthy();
    expect(shelf()).toBeNull();
  });

  it("a story only for another holiday, or only a draft: no story line", async () => {
    storyHoliday.mockReturnValue({ key: "chanuka" });
    await mount({ rows: many(3), props: { stories: [{ ...STORY, holidayKey: "sukkot" }, { ...STORY, slug: "d", published: false }] } });
    expect(screen.queryByTestId("home-holiday-story")).toBeNull();
    expect(shelf()).not.toBeNull();
  });

  // Review of PR #6408: the heading follows the shelf's holiday, the story the
  // layout's; when the two disagree the story line is left out.
  it("a story for another holiday than the shelf's heading: no story line under it", async () => {
    storyHoliday.mockReturnValue({ key: "sukkot" });
    await mount({ rows: many(3), props: { stories: [{ ...STORY, holidayKey: "sukkot" }] } });
    expect(section().querySelector("h2").textContent, "control: the shelf's holiday heads").toBe("שמן זית מהמסיק של השנה");
    expect(shelf()).not.toBeNull();
    expect(screen.queryByTestId("home-holiday-story")).toBeNull();
  });

  // Review of PR #6408: with no server seed the heading started as «עכשיו
  // בעונה» and turned into the holiday's when the rows came, adding an h3.
  it("no seed: the holiday's heading is in the first HTML and stays when the rows arrive", async () => {
    const { renderToString } = await import("react-dom/server");
    getActiveHoliday.mockImplementation((key) => (key ? FORCED[key] ?? null : CHANUKA));
    const html = renderToString(<HomeHolidayShelf />);
    expect(html).toContain("שמן זית מהמסיק של השנה");
    expect(html).toContain("כתית מעולה, ישר מבית הבד.");
    await mount({ rows: many(3) });
    expect(section().querySelector("h2").textContent).toBe("שמן זית מהמסיק של השנה");
    expect(shelf()).not.toBeNull();
  });

  it("no seed and the holiday's rows come back short: the section goes", async () => {
    await mount({ rows: many(1) });
    expect(section()).toBeNull();
    expect(shelf()).toBeNull();
  });

  it("no holiday and no story: nothing at all", async () => {
    await mount({ holiday: null });
    expect(section()).toBeNull();
    expect(screen.queryByTestId("home-holiday-shelf-sentinel")).toBeNull();
  });
});
