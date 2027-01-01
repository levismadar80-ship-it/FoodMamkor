/**
 * Spec:     103-lists-none-one-many
 * Purpose:  Every screen that shows a list is opened with no row, one row and
 *           forty (MEH-4467): with none it says so in words, with one it shows
 *           that one and does not count it in the plural, and with forty each
 *           is there, on the page or behind «הצגת עוד». At each count nothing
 *           is cut and the page does not scroll sideways, on a phone and on a
 *           tablet. One row in the list carries a very long name.
 * How:      the read is answered with copies of the server's own first row, or of
 *           the row its contract describes where the seed has none.
 * Touches:  nothing: every read but the list's goes to the backend as it is.
 * Does NOT: press a row's own buttons, or check a filter that leaves nothing.
 * Related:  ../list-screens.ts holds the screens; what is not opened yet, and
 *           why, is there too.
 * History:  MEH-4467 (creation).
 */
import type { APIRequestContext, BrowserContext, Page, Route } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { EXAMPLE, EXAMPLE_LINKS } from "../axe-routes";
import { contractRow } from "../contract-row";
import { LIST_SCREENS, uuid, type ListScreen } from "../list-screens";
import { ONE_IN_PLURAL } from "../one-in-plural";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND, ownerContext } from "./_delivery-days-shared";
import { expectLoaded, keepRefreshedSession, notProvisioned, openReads, openWhole, sessionOf } from "./_every-page";
import { buildHasFlagOn } from "./_owner-sweep";
import { CUT_ON_PURPOSE } from "./_cut-labels";
import { cutAt, sidewaysOverflow } from "./_page-looks";
import { textStill } from "./_repeated-copy";

const PHONE = 375;
const TABLET = 768;
const FORTY = 40;
/** «פריט-7-»: what a copy is called, so the copies on screen can be counted. One word, closed: a screen that prints a first name only, or a number right after the name, still shows it whole. */
const called = (n: number) => `פריט-${n}-`;
const LONG = " עם שם ארוך במיוחד של משפחת כהן־אברהמי ובנותיה מהכפר";
/** Marks that keep a number in its place inside Hebrew; they are not seen. */
const UNSEEN = /[\u200e\u200f\u2066-\u2069]/g;

/** The buttons that bring the rest of a list, and no other («עוד אחד» adds to a cart). */
const MORE = /^(עוד \d+ [^:]+|הצגת (עוד|כל|פעולות קודמות|מיילים קודמים).*|הבא)$/;

type Row = Record<string, unknown>;

export function copies(first: Row, { name, own = {} }: Pick<ListScreen, "name" | "own">, n: number): Row[] {
  const [field, inner] = (name ?? "").split(".");
  return Array.from({ length: n }, (_, i) => {
    const text = called(i + 1) + (i === 0 ? LONG : "");
    const names = name ? { [field]: inner ? { ...(first[field] as Row), [inner]: text } : text } : {};
    return {
      ...first,
      id: uuid(i + 1),
      ...Object.fromEntries(Object.entries(own).map(([key, value]) => [key, value(i + 1)])),
      ...names,
    };
  });
}

const rowsOf = (screen: ListScreen, body: unknown): Row[] => (screen.key ? (body as Record<string, Row[]>)[screen.key] : (body as Row[]));

/** A public list narrowed to a town with nothing in it: the row comes from the whole list. */
async function anyRow(page: Page, screen: ListScreen): Promise<Row | undefined> {
  if (screen.role !== "guest") return undefined;
  const whole = await page.request.get(`/api${screen.feed}`);
  return whole.ok() ? rowsOf(screen, await whole.json())[0] : undefined;
}

/** The part of the rows this read asks for: a limit, an offset, or what is older than the last row it holds. */
function pageOf(rows: Row[], query: URLSearchParams): Row[] {
  const after = rows.findIndex((row) => row.id === query.get("before_id")) + 1;
  const start = after || Number(query.get("offset") ?? 0);
  return rows.slice(start, start + Number(query.get("limit") ?? rows.length));
}

const emptied = (screens: ListScreen[]) => Object.fromEntries(screens.map((s) => [s.key, []]));

/** Answers the list's read with `n` copies of its real first row. */
async function withRows(page: Page, screen: ListScreen, n: number) {
  const feeds = [screen.feed, ...(screen.also ? [screen.also] : [])];
  const answered = new Set<string>();
  const beside = LIST_SCREENS.filter((s) => s.route === screen.route && s !== screen);
  await page.goto("about:blank"); // an address with a # opened again would not be read again
  // The newest route wins, so each count's routes stand over the last one's.
  for (const feed of feeds) {
    const address = new RegExp(`^/api${feed.replaceAll("*", "[0-9a-f-]{36}")}/?$`);
    const asked = (url: URL) =>
      address.test(url.pathname) && Object.entries(screen.query ?? {}).every(([k, v]) => url.searchParams.get(k) === v);
    await page.route(asked, async (route: Route) => {
      if (route.request().method() !== (screen.method ?? "GET")) return route.fallback();
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response }); // a session that ran out renews itself and asks again
      const body = await response.json();
      const real = rowsOf(screen, body)[0] ?? (await anyRow(page, screen));
      const rows = copies({ ...(real ?? screen.row ?? contractRow(feed, screen.key)), ...screen.sample }, screen, n);
      answered.add(feed);
      const shown = pageOf(rows, new URL(route.request().url()).searchParams);
      const headers = { ...response.headers(), "x-total-count": String(n) };
      return route.fulfill({ response, headers, json: screen.key ? { ...body, ...emptied(beside.filter((s) => s.feed === feed)), [screen.key]: shown, ...("total" in body ? { total: n } : {}) } : shown });
    });
  }
  const { given } = screen;
  if (given) {
    await page.route((url) => url.pathname === `/api${given.feed}`, async (route) => {
      const response = await route.fetch();
      return route.fulfill({ response, json: { ...(await response.json()), ...given.change } });
    });
  }
  for (const feed of screen.bare ?? []) await page.route((url) => url.pathname === `/api${feed}`, (route) => route.fulfill({ json: [] }));
  // The other lists of this page are empty, so what it says with nothing is about all of it.
  for (const other of beside.filter((s) => s.feed !== screen.feed)) {
    const json = other.key ? emptied(beside.filter((s) => s.feed === other.feed)) : [];
    await page.route((url) => url.pathname === `/api${other.feed}`, (route) => route.fulfill({ json }));
  }
  return () => feeds.filter((feed) => !answered.has(feed));
}

const wordsOf = async (page: Page) => (await page.locator("main").innerText()).replace(UNSEEN, "");
const named = (text: string) => new Set([...text.matchAll(/פריט-(\d+)-/g)].map((m) => Number(m[1])));

/** Presses «הצגת עוד» until it is gone, and says which copies the page has shown. */
async function allNamed(page: Page): Promise<Set<number>> {
  const more = page.locator("main").getByRole("button", { name: MORE }).filter({ visible: true });
  const found = named(await wordsOf(page));
  for (let i = 0; i < FORTY && (await more.count()) > 0 && (await more.last().isEnabled()); i += 1) {
    await more.last().click();
    await textStill(page);
    const now = named(await wordsOf(page));
    now.forEach((n) => found.add(n));
  }
  return found;
}

/** The rows the page has shown: by name, or by how many there are when a row has none. */
async function rowsShown(page: Page, { counted }: ListScreen): Promise<number[]> {
  if (!counted) return [...(await allNamed(page))].sort((a, b) => a - b);
  const there = await page.getByTestId(counted).filter({ visible: true }).count();
  return Array.from({ length: there }, (_, i) => i + 1);
}

/** The screen's own address, with the id of a business of this run in it. */
async function addressOf(page: Page, { route, idFrom }: ListScreen): Promise<string> {
  if (!idFrom) return EXAMPLE_LINKS[route] ?? route;
  const { id } = await (await page.request.get(`/api${idFrom}`)).json();
  return route.replace("[id]", id);
}

/** What the visitor put in her cart: one of each copy. */
async function fillCart(page: Page, slug: string, n: number) {
  const { id } = await (await page.request.get(`/api/producers/by-slug/${slug}`)).json();
  const saved = { picks: Object.fromEntries(Array.from({ length: n }, (_, i) => [uuid(i + 1), 1])), at: Date.now() };
  await page.addInitScript(([key, value]) => {
    if (window.location.protocol !== "about:") window.localStorage.setItem(key, value); // the blank page has no storage
  }, [`meh_cart_${id}`, JSON.stringify(saved)]);
}

/** Where the first copy's long name is cut by its own box or one around it. */
async function longNameCut(page: Page): Promise<string[]> {
  return page.locator("main").evaluate((main, { name, onPurpose }) => {
    const cut = new Set<string>();
    const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const holder = node.parentElement;
      if (!holder || !node.textContent?.includes(name) || !holder.checkVisibility() || holder.closest(onPurpose)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const words = range.getBoundingClientRect();
      for (let box: HTMLElement | null = holder; box && box !== main; box = box.parentElement) {
        const style = getComputedStyle(box);
        if (style.position === "absolute" && box.clientWidth <= 1) break; // for a screen reader only
        const edge = box.getBoundingClientRect();
        const across = style.overflowX === "hidden" || style.overflowX === "clip";
        const down = style.overflowY === "hidden" || style.overflowY === "clip";
        if ((across && (words.left < edge.left - 1 || words.right > edge.right + 1)) || (down && words.bottom > edge.bottom + 1))
          cut.add(`<${holder.tagName.toLowerCase()} class="${holder.className}"> ${Math.round(words.width)}x${Math.round(words.height)} in ${Math.round(edge.width)}x${Math.round(edge.height)}`);
      }
    }
    return [...cut];
  }, { name: called(1), onPurpose: CUT_ON_PURPOSE.map((c) => c.selector).join(", ") });
}

async function expectFits(page: Page, what: string) {
  for (const width of [PHONE, TABLET]) {
    await page.setViewportSize({ width, height: 740 });
    expect.soft((await cutAt(page, [width])).cut, `${what} at ${width}: no control is cut`).toEqual([]);
    expect.soft(await longNameCut(page), `${what} at ${width}: the long name can be read whole`).toEqual([]);
    expect.soft(await sidewaysOverflow(page, what), `${what} at ${width}: no sideways scroll`).toEqual([]);
  }
  await page.setViewportSize({ width: PHONE, height: 740 });
}

/** Opens a list that starts closed, and sees that it has room for its rows. */
async function openList(page: Page, { press, shows }: NonNullable<ListScreen["opener"]>) {
  await page.getByTestId(press).click();
  await expect.poll(async () => page.getByTestId(shows).evaluate((el) => el.getBoundingClientRect().height), { message: `control: ${press} opened the list` }).toBeGreaterThan(100);
}

async function expectNoneOneMany(page: Page, screen: ListScreen) {
  const words: Record<number, string> = {};
  const address = await addressOf(page, screen);
  // The cookie question lies over what opens the list, so it is answered first.
  if (screen.opener) await page.addInitScript(() => {
    if (window.location.protocol !== "about:") window.localStorage.setItem("cookieConsent", "essential"); // the blank page has no storage
  });
  for (const n of [0, 1, screen.most ?? FORTY].filter((count) => count >= (screen.fewest ?? 0))) {
    const what = `${screen.route} with ${n}`;
    const unread = await withRows(page, screen, n);
    if (screen.cartOf) await fillCart(page, screen.cartOf, n);
    const reads = openReads(page);
    await openWhole(page, address);
    // A list drawn on the server looks loaded before its page asks again, so the read is waited for.
    // An empty cart asks for no menu.
    if (n > 0 || !screen.cartOf) await expect.poll(unread, { message: "control: reads that were not asked" }).toEqual([]);
    await expectLoaded(page, reads, address);
    if (screen.opener) await openList(page, screen.opener);
    await textStill(page);
    words[n] = await wordsOf(page);
    await expectFits(page, what);
    const due = n === 1 && screen.alone ? 0 : n;
    expect.soft(await rowsShown(page, screen), `${what}: each row is on the page`).toEqual(Array.from({ length: due }, (_, i) => i + 1));
  }
  const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
  // Words, not a counter that went from 1 to 0.
  const onlyEmpty = lines(words[0] ?? "").filter((l) => /[א-ת]{2,} \S*[א-ת]{2,}/.test(l) && !lines(words[1]).includes(l));
  if (!screen.quiet && !screen.fewest) expect.soft(onlyEmpty, `${screen.route} with nothing says so`).not.toEqual([]);
  expect.soft(words[1].match(ONE_IN_PLURAL) ?? [], `${screen.route}: one is not counted in the plural`).toEqual([]);
}

/** Why this run cannot open the screen, or null: decided by the run, never by the page. */
async function whyNotHere(screen: ListScreen, request: APIRequestContext): Promise<string | null> {
  if (screen.cartOf && !LOCAL_BACKEND) return NO_LOCAL_BACKEND; // the cart is the seed's own business
  if (screen.example && screen.route.includes("[") && !EXAMPLE_LINKS[screen.route]) return "no example link was made";
  if (screen.example && !screen.route.includes("[") && !(await buildHasFlagOn(request, screen.flag ?? screen.route))) return "off in this build";
  return screen.role === "guest" ? null : notProvisioned(screen.role);
}

async function keepSession(page: Page, screen: ListScreen) {
  if (screen.role !== "guest") await keepRefreshedSession(page, screen.role);
}

test.describe("a list with nothing, one and many (MEH-4467)", () => {
  test.describe.configure({ timeout: 120_000 });
  // eslint-disable-next-line playwright/no-skipped-test -- gates on the Playwright project, which the product cannot move
  test.skip(({ isMobile }) => !isMobile, "a phone check; the widths are set here, so desktop would repeat it");

  for (const screen of LIST_SCREENS.filter((s) => !s.owner)) {
    test.describe(screen.role, () => {
      if (screen.role !== "guest") test.use({ storageState: sessionOf(screen.role) });
      // Another number of rows than the server painted moves the page, and the check makes that
      // swap: with the server's own answer the same page moves by 0. That is
      // guarded where nothing is swapped: with a town in the next test, without one in spec 12.
      if (screen.serverFirst) test.use({ loadGuard: "errors" });

      test(`${screen.role} ${screen.route}, ${screen.feed}${screen.key ? ` ${screen.key}` : ""}`, screen.example ? EXAMPLE : {}, async ({ page, request }) => {
        const why = await whyNotHere(screen, request);
        // eslint-disable-next-line playwright/no-skipped-test -- gated on the run (logins, backend, pilot flag, made links), never on the page; the nightly @example run has the last two
        test.skip(why !== null, why ?? "");
        await expectNoneOneMany(page, screen);
        await keepSession(page, screen);
      });
    });
  }

  // The movement check is on here: nothing is answered for the server, so a move is the page's own.
  for (const { route } of LIST_SCREENS.filter((s) => s.serverFirst && s.route.includes("?"))) {
    test(`${route} stays still with the server's own rows`, async ({ page }) => {
      await openWhole(page, route);
      await textStill(page);
      await expect(page.locator("h1:visible"), `${route} is still there`).toHaveCount(1);
    });
  }

  for (const screen of LIST_SCREENS.filter((s) => s.owner)) {
    test(`${screen.owner} ${screen.route}, ${screen.feed}`, async ({ browser, baseURL }) => {
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
      test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
      const context: BrowserContext = await ownerContext(browser, new URL(baseURL!).origin, screen.owner!);
      try {
        await expectNoneOneMany(await context.newPage(), screen);
      } finally {
        await context.close();
      }
    });
  }
});
