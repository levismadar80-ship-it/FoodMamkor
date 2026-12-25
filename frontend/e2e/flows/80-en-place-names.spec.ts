import { test, expect } from "./_cloudinary-stub";
import type { APIRequestContext, Page } from "@playwright/test";
import { stableCatalog } from "./_stable-catalog";
import { openSearch } from "./_open-search";
import { hydrated } from "./_hydrated";
// @ts-expect-error -- a JS module; the e2e type check does not read JS files
import { foldPlace } from "../../lib/city-label.js";
import placeNames from "../../data/place-names-en.json";
import serverConstants from "../../lib/server-constants.json";

/**
 * MEH-4467 — on /en a town, a region and an event tag are shown in English.
 *
 * A town is printed in about sixty places, so a new row can bring the Hebrew
 * back without any of today's component tests noticing. This reads what a
 * visitor sees on the main English pages (and the tab title, the description
 * and the aria-labels) and looks for a run of Hebrew that is exactly a known
 * town, region or tag: «חיפה · שוק», «Delivery to חיפה», «Haifa, עכו».
 *
 * A street address stays in Hebrew on purpose: it is what a driver types into
 * a map. So a town after a house number («הרצל 5, חיפה») is not reported, and
 * neither is a business's own name that has a town in it («משק חיפה»).
 *
 * What an owner typed is shown as typed, so a town inside it is not a leak
 * either: «איסוף — גן שמואל», a pickup point's name, stopped a merge batch on
 * 25/12, in the runs that happened to pick that business. The business and the
 * event page are read together with their record (`ownWords`).
 */
const names: Record<string, string> = placeNames.places;
const TAGS = new Set<string>([...serverConstants.event_categories, ...serverConstants.experience_categories].map(([key]) => key as string));

/** Opens the town field. A tap before React owns the button is lost. */
async function openTownField(page: Page, isMobile: boolean) {
  const button = page.locator(`[data-testid="${isMobile ? "home-entry-location" : "producers-bar-location"}"]:visible`).first();
  await hydrated(button, "the town button");
  await button.click();
}

const HEBREW_RUN = /[\u05D0-\u05EA][\u05D0-\u05EA\s"'\u05F3\u05F4\u05BE-]*/g;

const isPlaceOrTag = (run: string) => TAGS.has(run) || Object.hasOwn(names, foldPlace(run));

/**
 * The Hebrew an owner typed: every text of a record that says more than a town
 * or a tag. A value that is only that («חיפה», «חיפה, עכו») is left out: the
 * page must show it in English, so it stays reported.
 */
function ownWords(record: unknown): string[] {
  if (typeof record === "string") {
    const runs = [...record.matchAll(HEBREW_RUN)].map((run) => run[0].trim());
    return runs.some((run) => !isPlaceOrTag(run)) ? [record.trim()] : [];
  }
  return record && typeof record === "object" ? Object.values(record).flatMap(ownWords) : [];
}

/** True when `text` from `start` to `end` is inside a place where `own` is written. */
function insideOwn(text: string, start: number, end: number, own: string): boolean {
  for (let at = text.indexOf(own); at !== -1 && at <= start; at = text.indexOf(own, at + 1)) {
    if (at + own.length >= end) return true;
  }
  return false;
}

/** The runs of Hebrew in `texts` that are a town, a region or a tag, and not inside what an owner typed (`own`). */
function hebrewLeft(texts: string[], own: string[] = []): string[] {
  return texts.flatMap((text) =>
    [...text.matchAll(HEBREW_RUN)]
      .filter((run) => !/\d\s*,\s*$/.test(text.slice(0, run.index)))
      .filter((run) => isPlaceOrTag(run[0].trim()))
      .filter((run) => !own.some((words) => insideOwn(text, run.index, run.index + run[0].trimEnd().length, words)))
      .map((run) => run[0].trim()),
  );
}

const ENGLISH = new Set(Object.values(names));
const hasEnglishTown = (texts: string[]) => texts.flatMap((t) => t.split("·")).some((t) => ENGLISH.has(t.trim()));

async function shownTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.parentElement?.closest("script,style,noscript")) out.push(n.textContent ?? "");
    }
    out.push(document.title, document.querySelector('meta[name="description"]')?.getAttribute("content") ?? "");
    for (const el of document.querySelectorAll("[aria-label]")) out.push(el.getAttribute("aria-label") ?? "");
    return out;
  });
}

type Row = { id: string; slug?: string | null; city?: string | null; category?: string | null };

async function rows(request: APIRequestContext, feed: string): Promise<Row[]> {
  const res = await request.get(feed);
  expect(res.ok(), `control: ${feed} must answer`).toBe(true);
  const body = await res.json();
  return stableCatalog<Row>(Array.isArray(body) ? body : (body?.items ?? []));
}

test("the finder reports a Hebrew town and tag, and not an address, a business name or English", () => {
  expect(
    hebrewLeft(["חיפה · שוק", " פרדס חנה-כרכור ", "Delivery to חיפה", "Haifa, עכו", "הרצל 5, חיפה", "משק חיפה", "Haifa · Market"]),
  ).toEqual(["חיפה", "שוק", "פרדס חנה-כרכור", "חיפה", "עכו"]);
});

test("the finder leaves what the owner typed, and still reports the same town outside it", () => {
  const label = "איסוף — גן שמואל";
  const own = ownWords({ city: "חיפה", areas: "חיפה, עכו", locations: [{ label, city: "גן שמואל" }] });
  expect(own, "a value that is only towns is not the owner's sentence").toEqual([label]);
  expect(hebrewLeft([label])).toEqual(["גן שמואל"]);
  expect(hebrewLeft([label, ` ${label} `], own)).toEqual([]);
  expect(hebrewLeft(["Pickup in גן שמואל", `${label} · גן שמואל`, "חיפה, עכו"], own)).toEqual(["גן שמואל", "גן שמואל", "חיפה", "עכו"]);
});

/** The map's cards name the business only, so its control is a drawn element. */
const PAGES = [
  { path: "/en", card: null },
  { path: "/en/producers", card: null },
  { path: "/en/events", card: null },
  { path: "/en/experiences", card: null },
  { path: "/en/map", card: "map-card" },
  // After a town is chosen: the applied-filter tags and the map's sub-heading.
  { path: `/en/map?city=${encodeURIComponent("חיפה")}`, card: "map-list-subhead" },
  { path: `/en/producers?city=${encodeURIComponent("חיפה")}`, card: null },
  { path: `/en/events?city=${encodeURIComponent("חיפה")}`, card: null },
];
async function rowsDrawn(page: Page, card: string | null) {
  if (card) return (await page.getByTestId(card).count()) > 0;
  return hasEnglishTown(await shownTexts(page));
}
for (const { path, card } of PAGES) {
  test(`${decodeURI(path)} shows no town, region or tag in Hebrew`, async ({ page }) => {
    // /map asks OpenStreetMap where the city is: an outside service that
    // refuses a busy address (24/12). «Not found» draws the same page.
    await page.route("**/nominatim.openstreetmap.org/**", (route) => route.fulfill({ json: [] }));
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    // Control: the rows are drawn, so «nothing in Hebrew» is not an empty page.
    await expect.poll(() => rowsDrawn(page, card), { message: "control: the drawn element, or a town in English" }).toBe(true);
    await expect.poll(async () => hebrewLeft(await shownTexts(page))).toEqual([]);
  });
}

test("a business page and an event page show their town in English", async ({ page, request }) => {
  const business = (await rows(request, "/api/producers?limit=20")).find((r) => r.slug && r.city && Object.hasOwn(names, foldPlace(r.city)));
  const event = (await rows(request, "/api/events/upcoming?limit=20")).find((r) => r.city && Object.hasOwn(names, foldPlace(r.city)));
  expect(business, "control: a business with a known town").toBeTruthy();
  expect(event, "control: an event with a known town").toBeTruthy();
  const pages = [
    { path: `/en/${business!.slug}`, row: business!, record: `/api/producers/by-slug/${business!.slug}` },
    { path: `/en/events/${event!.id}`, row: event!, record: `/api/events/${event!.id}` },
  ];
  for (const { path, row, record } of pages) {
    const res = await request.get(record);
    expect(res.ok(), `control: ${record} must answer`).toBe(true);
    const own = ownWords(await res.json());
    await page.goto(path);
    await expect(page.getByText(names[foldPlace(row.city!)]).first(), path).toBeAttached();
    expect(await page.title(), `${path}: control, the tab title is there`).not.toBe("");
    await expect.poll(async () => hebrewLeft(await shownTexts(page), own), { message: path }).toEqual([]);
  }
});

// MEH-3637: a visitor types the town as the page shows it.
test("a town typed in English is found in the search box and on the results page", async ({ page, request }) => {
  const rows = stableCatalog<{ name: string; city?: string | null }>(await (await request.get("/api/producers?limit=50")).json());
  const business = rows.find((r) => r.city && Object.hasOwn(names, foldPlace(r.city)));
  expect(business, "control: a business in a town on the list").toBeTruthy();
  const town = names[foldPlace(business!.city!)];
  await page.goto("/en/producers");
  const sheet = await openSearch(page);
  // The suggestions open with the field; the notice that says what English
  // finds must not be under them.
  await expect(sheet.getByRole("option").first()).toBeVisible();
  const uncovered = await sheet.getByTestId("en-search-notice").evaluate((el) =>
    [...el.children].every((child) => {
      const box = child.getBoundingClientRect();
      return child.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }));
  expect(uncovered, "the English notice is not covered").toBe(true);
  await sheet.getByRole("combobox").fill(town);
  const row = sheet.getByRole("option").filter({ has: page.locator(`bdi:text-is("${business!.city}")`) });
  await row.first().click();
  await page.waitForURL((url) => url.searchParams.get("q") === town);
  expect(new URL(page.url()).pathname).toBe("/en/producers");
  await expect(page.locator("main").getByText(business!.name).first()).toBeVisible();
});

test("the town field offers a town by its English name and keeps the name shown", async ({ page, isMobile }) => {
  await page.goto(isMobile ? "/en" : "/en/producers");
  await openTownField(page, isMobile);
  const field = page.locator('[role="dialog"] input[role="combobox"]:visible, input[role="combobox"]:visible').last();
  await field.fill("Haif");
  await page.getByRole("option", { name: /^Haifa/ }).click();
  // The page is filtered by the stored town, and names it in English.
  await expect(page.locator(`[data-testid="${isMobile ? "home-entry-location" : "producers-bar-location"}"]:visible`).first()).toContainText("Haifa");
});

test("a town typed another way becomes the town when the field is left", async ({ page, isMobile }) => {
  await page.goto(isMobile ? "/en" : "/en/producers");
  await openTownField(page, isMobile);
  const field = page.locator('input[role="combobox"]:visible').last();
  await field.fill("Petach Tikva");
  await expect(page.getByRole("option", { name: /^Petah Tikva/ })).toBeVisible();
  await field.blur();
  await expect(field).toHaveValue("Petah Tikva");
});

// English names are longer than the Hebrew ones: «Pardes Hanna-Karkur» did not
// fit beside the category on a phone card, and both were cut with «…».
test("on a phone, a business card on /en cuts neither the town nor a category that fits a line", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/producers");
  const read = () =>
    page.getByTestId("card-context").evaluateAll((lines) =>
      lines.map((line) => {
        const place = line.querySelector<HTMLElement>("[data-testid='card-place']");
        const lead = line.querySelector<HTMLElement>(".truncate");
        const text = document.createRange();
        if (place) text.selectNodeContents(place);
        return {
          text: line.textContent,
          line: line.clientWidth,
          town: place ? text.getBoundingClientRect().width : 0,
          townCut: place ? place.scrollWidth > place.clientWidth + 1 || place.getBoundingClientRect().right > line.getBoundingClientRect().right + 1 : false,
          // 12px of room for the dot that follows the category.
          leadCut: lead ? lead.scrollWidth > lead.clientWidth + 1 && lead.scrollWidth + 12 < line.clientWidth : false,
        };
      }),
    );
  // Control: a town too long for the 70% of the line it used to get.
  await expect.poll(async () => (await read()).some((c) => c.town > c.line * 0.7), { message: "control: a long town is on screen" }).toBe(true);
  expect((await read()).filter((c) => c.townCut || c.leadCut)).toEqual([]);
});
