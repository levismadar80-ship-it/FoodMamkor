import { test, expect } from "./_cloudinary-stub";
import type { APIRequestContext, Page } from "@playwright/test";
import { stableCatalog } from "./_stable-catalog";
import { foldPlace } from "../../lib/city-label.js";
import placeNames from "../../data/place-names-en.json";
import serverConstants from "../../lib/server-constants.json";

/**
 * MEH-4467 — on /en a town, a region and an event tag are shown in English.
 *
 * A town is printed in about sixty places, so a new row can bring the Hebrew
 * back without any of today's component tests noticing. This reads what a
 * visitor sees on the main English pages and looks for a piece of text that is
 * exactly a known Hebrew town, region or tag («חיפה · שוק» is two pieces).
 *
 * A street address stays in Hebrew on purpose: it is what a driver types into
 * a map. «הרצל 5, חיפה» is not equal to a town, so it is not reported.
 */
const names: Record<string, string> = placeNames.places;
const TAGS = new Set<string>([...serverConstants.event_categories, ...serverConstants.experience_categories].map(([key]) => key as string));

/** The pieces of `texts` that are a Hebrew town, region or tag. */
function hebrewLeft(texts: string[]): string[] {
  return texts
    .flatMap((t) => t.split("·"))
    .map((t) => t.trim())
    .filter((t) => TAGS.has(t) || Object.hasOwn(names, foldPlace(t)));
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

test("the finder reports a Hebrew town and tag, and not an address or an English name", () => {
  expect(hebrewLeft(["חיפה · שוק", " פרדס חנה-כרכור ", "הרצל 5, חיפה", "Haifa · Market"])).toEqual([
    "חיפה",
    "שוק",
    "פרדס חנה-כרכור",
  ]);
});

/** The map's cards name the business only, so its control is a drawn card. */
const PAGES = [
  { path: "/en", card: null },
  { path: "/en/producers", card: null },
  { path: "/en/events", card: null },
  { path: "/en/experiences", card: null },
  { path: "/en/map", card: "map-card" },
];
for (const { path, card } of PAGES) {
  test(`${path} shows no town, region or tag in Hebrew`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    // Control: the rows are drawn, so «nothing in Hebrew» is not an empty page.
    const drawn = async () => (card ? (await page.getByTestId(card).count()) > 0 : hasEnglishTown(await shownTexts(page)));
    await expect.poll(drawn, { message: "control: a card, or a town in English" }).toBe(true);
    await expect.poll(async () => hebrewLeft(await shownTexts(page))).toEqual([]);
  });
}

test("a business page and an event page show their town in English", async ({ page, request }) => {
  const business = (await rows(request, "/api/producers?limit=20")).find((r) => r.slug && r.city && Object.hasOwn(names, foldPlace(r.city)));
  const event = (await rows(request, "/api/events/upcoming?limit=20")).find((r) => r.city && Object.hasOwn(names, foldPlace(r.city)));
  expect(business, "control: a business with a known town").toBeTruthy();
  expect(event, "control: an event with a known town").toBeTruthy();
  for (const [path, row] of [[`/en/${business!.slug}`, business!], [`/en/events/${event!.id}`, event!]] as const) {
    await page.goto(path);
    await expect(page.getByText(names[foldPlace(row.city!)]).first(), path).toBeAttached();
    await expect.poll(async () => hebrewLeft(await shownTexts(page)), { message: path }).toEqual([]);
  }
});
