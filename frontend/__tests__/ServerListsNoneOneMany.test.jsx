/**
 * The pages whose list the server draws, each with 0, 1 and 40 rows (MEH-4467).
 * A browser test cannot change what the server read, so the page itself runs
 * here, with the Hebrew the site ships. The other list screens are opened in a
 * browser by e2e/flows/103-lists-none-one-many.spec.ts; the list is one,
 * e2e/list-screens.ts, and a page of SERVER_LISTS with no case here fails.
 *
 * Does NOT see: a long name that is cut. Every page here draws ProducerCard or
 * EventEntryRow, which spec 103 opens on /producers and /events.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import { renderHe } from "./helpers/render-with-he";
import { SERVER_LISTS } from "../e2e/list-screens";
import { ONE_IN_PLURAL } from "../e2e/one-in-plural";
import { getHolidayPage } from "@/lib/holiday-pages";

vi.mock("@/lib/env", () => ({ SITE_URL: "https://mehamakor.co.il", API_URL: "https://api.example.test" }));
const serverFetch = vi.fn();
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (...args) => serverFetch(...args) }));
class NotFoundError extends Error {}
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal()),
  notFound: () => { throw new NotFoundError("NEXT_NOT_FOUND"); },
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/israel-date", async (importOriginal) => ({ ...(await importOriginal()), israelToday: () => "2026-12-04" }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }) => <a href={String(href)}>{children}</a>,
  useRouter: () => ({ prefetch: () => {} }),
  usePathname: () => "/",
}));
vi.mock("@/components/ProducerCard", () => ({ default: ({ producer }) => <article>{producer.name}</article> }));
vi.mock("@/components/events/EventEntryRow", () => ({ default: ({ event }) => <article>{event.title}</article> }));
vi.mock("@/components/SaveButton", () => ({ default: () => null }));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({ namespace, locale = "he" } = {}) => createTranslator({ locale, namespace, messages: he, timeZone: "Asia/Jerusalem" }),
}));

const MANY = 40;
const called = (n) => `פריט-${n}-`;
const business = (n) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, name: called(n), slug: `row-${n}` });
const event = (n) => ({ id: `e-${n}`, title: called(n), event_date: "2026-12-20", city: "חיפה", owner_kind: "organizer", owner_slug: "gelem" });
const list = (n, row) => Array.from({ length: n }, (_x, i) => row(i + 1));
const CATEGORY = { id: 3, slug: "cakes-desserts", name: "עוגות וקינוחים" };
const HOLIDAY = { id: 8, slug: getHolidayPage("purim").categorySlug, name: "שוקולד" };
const ORGANIZER = { id: "o-1", name: "שוק גלם", slug: "gelem", description: "שוק נודד", city: "חיפה", images: [] };

const answer = (body, total) => ({
  ok: true, status: 200, statusText: "OK", json: async () => body,
  headers: { get: (h) => (total !== undefined && h.toLowerCase() === "x-total-count" ? String(total) : null) },
});

/** A server that has `n` rows, and gives the page the part it asks for. */
function serverWith(n) {
  serverFetch.mockImplementation(async (address) => {
    const { pathname, searchParams } = new URL(String(address));
    if (pathname === "/categories") return answer([CATEGORY, HOLIDAY]);
    if (pathname.startsWith("/shared-favorites/")) return answer({ businesses: list(n, business) });
    if (pathname.startsWith("/organizers/")) return answer({ ...ORGANIZER, upcoming_events: list(n, event) });
    if (pathname !== "/producers") return answer([], 0);
    const offset = Number(searchParams.get("offset") ?? 0);
    return answer(list(n, business).slice(offset, offset + Number(searchParams.get("limit") ?? n)), n);
  });
}

/**
 * `gated`: fewer than its least is a 404, so an empty page is never drawn.
 * `more`: how the page leads to the rows past its first ones.
 */
const CASES = {
  "/producers/[category]": { page: () => import("@/app/[locale]/producers/[category]/page"), params: { category: CATEGORY.slug }, gated: true, more: "total" },
  "/producers/[category]/[region]": { page: () => import("@/app/[locale]/producers/[category]/[region]/page"), params: { category: CATEGORY.slug, region: "sharon" }, gated: true, more: "total" },
  "/producers/region/[region]": { page: () => import("@/app/[locale]/producers/region/[region]/page"), params: { region: "sharon" }, gated: true, more: "total" },
  "/producers/diet/[dietSlug]": { page: () => import("@/app/[locale]/producers/diet/[dietSlug]/page"), params: { dietSlug: "vegan" }, gated: true, more: "total" },
  "/producers/holiday/[holidaySlug]": { page: () => import("@/app/[locale]/producers/holiday/[holidaySlug]/page"), params: { holidaySlug: "purim" }, more: "total" },
  "/producers/season": { page: () => import("@/app/[locale]/producers/season/page"), params: {}, more: "next page" },
  "/organizers/[slug]": { page: () => import("@/app/[locale]/organizers/[slug]/page"), params: { slug: ORGANIZER.slug } },
  "/favorites/shared/[token]": { page: () => import("@/app/[locale]/favorites/shared/[token]/page"), params: { token: "a".repeat(22) } },
};

/** What the page says with `n` rows, line by line; null when it answers 404. */
async function linesWith(route, n, query = {}) {
  const { page, params } = CASES[route];
  serverWith(n);
  const { default: Page } = await page();
  try {
    const view = renderHe(await Page({ params: Promise.resolve({ locale: "he", ...params }), searchParams: Promise.resolve(query) }));
    const lines = [...view.container.querySelectorAll("*:not(script)")].filter((el) => el.children.length === 0 && el.textContent.trim()).map((el) => el.textContent.trim());
    view.unmount();
    return lines;
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

const shown = (lines) => lines.flatMap((l) => [...l.matchAll(/פריט-(\d+)-/g)].map((m) => Number(m[1])));
const upTo = (n, from = 1) => Array.from({ length: n }, (_x, i) => i + from);

beforeEach(() => { serverFetch.mockReset(); });

it("every page whose list the server draws has a case", () => {
  expect(Object.keys(CASES).sort()).toEqual([...SERVER_LISTS].sort());
});

const listsWhere = (test) => SERVER_LISTS.filter((route) => test(CASES[route] ?? {}));
/** A sentence, not a lone label: two Hebrew words or more. */
const isSentence = (line) => line.split(/\s+/).filter((word) => /[א-ת]{2}/.test(word)).length > 1;

describe.each(listsWhere(({ gated }) => gated))("%s, a page only from its least up", (route) => {
  it.each([0, 1])("with %i: is not a page at all", async (n) => {
    expect(await linesWith(route, n)).toBeNull();
  });
});

describe.each(listsWhere(({ gated }) => !gated))("%s, always a page", (route) => {
  it("with nothing: says so", async () => {
    const empty = await linesWith(route, 0);
    const one = await linesWith(route, 1);
    expect(empty.filter((l) => isSentence(l) && !one.includes(l))).not.toEqual([]);
  });

  it("with one: it is there, and not counted in the plural", async () => {
    const one = await linesWith(route, 1);
    expect(shown(one)).toEqual([1]);
    expect(one.join("\n").match(ONE_IN_PLURAL) ?? []).toEqual([]);
  });
});

it.each(listsWhere(({ more }) => !more))(`%s with ${MANY}: each is there`, async (route) => {
  expect(shown(await linesWith(route, MANY))).toEqual(upTo(MANY));
});

it.each(listsWhere(({ more }) => more))(`%s with ${MANY}: the first ones in order, and how many there are`, async (route) => {
  const lines = await linesWith(route, MANY);
  const first = shown(lines);
  expect(first.length).toBeGreaterThan(0);
  expect(first).toEqual(upTo(first.length));
  expect(lines.join("\n")).toMatch(new RegExp(`(^|\\D)${MANY}(\\D|$)`));
});

it.each(listsWhere(({ more }) => more === "next page"))(`%s with ${MANY}: the next page has the rest`, async (route) => {
  const first = shown(await linesWith(route, MANY));
  const second = shown(await linesWith(route, MANY, { page: "2" }));
  expect([...first, ...second]).toEqual(upTo(MANY));
});
