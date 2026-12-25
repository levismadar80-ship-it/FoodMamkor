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
 * One owner's text can hold a town on its own after a dash: the name of a
 * pickup point («איסוף — גן שמואל»), shown as typed. It stopped a merge batch
 * on 25/12, in the runs that happened to pick that business. Only that text, in
 * the pickup rows only, is left out (`pickupLabels`).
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
 * The names an owner gave the pickup points of a business record. A name that is
 * only a town is left out: the page translates it, so it stays checked.
 */
function pickupLabels(record: { locations?: { label?: string | null }[] | null }): string[] {
  return (record.locations ?? []).map((l) => l.label?.trim() ?? "").filter((label) => label && !Object.hasOwn(names, foldPlace(label)));
}

/** The runs of Hebrew in `texts` that are a town, a region or a tag. */
function hebrewLeft(texts: string[]): string[] {
  return texts.flatMap((text) =>
    [...text.matchAll(HEBREW_RUN)]
      .filter((run) => !/\d\s*,\s*$/.test(text.slice(0, run.index)))
      .map((run) => run[0].trim())
      .filter(isPlaceOrTag),
  );
}

const ENGLISH = new Set(Object.values(names));
const hasEnglishTown = (texts: string[]) => texts.flatMap((t) => t.split("·")).some((t) => ENGLISH.has(t.trim()));

/** What a visitor reads, without the pickup rows' own names in `labels`. */
async function shownTexts(page: Page, labels: string[] = []): Promise<string[]> {
  return page.evaluate((ownLabels) => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement?.closest("script,style,noscript")) continue;
      if (n.parentElement?.closest('[data-testid="info-pickup"]') && ownLabels.includes((n.textContent ?? "").trim())) continue;
      out.push(n.textContent ?? "");
    }
    out.push(document.title, document.querySelector('meta[name="description"]')?.getAttribute("content") ?? "");
    for (const el of document.querySelectorAll("[aria-label]")) out.push(el.getAttribute("aria-label") ?? "");
    return out;
  }, labels);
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

test("only a pickup point's own name, in its row, is left out: the same town anywhere else is reported", async ({ page }) => {
  const label = "איסוף — גן שמואל";
  const labels = pickupLabels({ locations: [{ label }, { label: "גן שמואל" }, { label: null }] });
  expect(labels, "a name that is only a town stays checked").toEqual([label]);
  const left = async (pickup: string, rest: string) => {
    await page.setContent(`<ul data-testid="info-pickup"><li>${pickup}</li></ul><main>${rest}</main>`);
    return hebrewLeft(await shownTexts(page, labels));
  };
  expect(await left(`<p>${label}</p>`, "")).toEqual([]);
  expect(await left("<p>גן שמואל</p>", ""), "a town of its own in the row").toEqual(["גן שמואל"]);
  expect(await left(`<p>${label}</p><p>גן שמואל</p>`, ""), "beside the name").toEqual(["גן שמואל"]);
  expect(await left(`<p>${label}</p>`, `<p>${label}</p>`), "the same words outside the rows").toEqual(["גן שמואל"]);
  expect(await left(`<p>${label}</p>`, '<a aria-label="Pickup in גן שמואל">x</a>'), "an aria-label").toEqual(["גן שמואל"]);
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
  const detail = await request.get(`/api/producers/by-slug/${business!.slug}`);
  expect(detail.ok(), "control: the business record must answer").toBe(true);
  const pages = [
    { path: `/en/${business!.slug}`, row: business!, labels: pickupLabels(await detail.json()) },
    { path: `/en/events/${event!.id}`, row: event!, labels: [] },
  ];
  for (const { path, row, labels } of pages) {
    await page.goto(path);
    await expect(page.getByText(names[foldPlace(row.city!)]).first(), path).toBeAttached();
    expect(await page.title(), `${path}: control, the tab title is there`).not.toBe("");
    await expect.poll(async () => hebrewLeft(await shownTexts(page, labels)), { message: path }).toEqual([]);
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
test("on a phone, a business card on /en cuts neither the town nor a category that fits a line", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // The list changes order every day, so the first screen may hold no long
  // town: open the list of the longest-named town that has a business.
  const towns = (await rows(request, "/api/producers?limit=50")).map((r) => r.city ?? "").filter((city) => Object.hasOwn(names, foldPlace(city)));
  const longest = towns.sort((a, b) => names[foldPlace(b)].length - names[foldPlace(a)].length)[0];
  expect(longest, "control: a business in a town on the list").toBeTruthy();
  await page.goto(`/en/producers?city=${encodeURIComponent(longest)}`);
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
