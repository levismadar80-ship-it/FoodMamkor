import { test, expect, freshContext } from "./_cloudinary-stub";
import type { Browser, Page } from "@playwright/test";
import { stableCatalog } from "./_stable-catalog";
import { openAllContactChannels, openAllInfoRows } from "../_info-rows";
import { markSwipedRows, brokenRows } from "./_card-rows";
import { expectAsked } from "./_every-page";
import { readList } from "./_list-read";
import { pagesOf } from "../axe-routes";
import { sweepPages } from "../sweep-pages";
import { SYNTHETIC, longListProducer, serveLongList } from "./_long-product-list";
import type { FeedProducer } from "./_producer-fixture";

/**
 * MEH-4547 — the phone and the desktop show the same page.
 *
 * WHAT IT CATCHES. A link, a heading or a button inside <main> that is painted
 * at one width and missing at the other: the desktop business page had no
 * section jump row while the phone had one (Sapir 10/12, «יש עוד הבדלים שלא
 * צריך להיות בין הפלאפון למחשב?»). Layout may differ: a side column, a sticky
 * bar, a grid instead of a rail. What a visitor can reach may not, unless a row
 * in KNOWN says why. The site chrome (<header>, <nav>, <footer>) is out: its
 * links are held by lib/nav-registry.js and NavRegistryParity.test.jsx, and the
 * phone footer folds its columns by design.
 *
 * HOW. The same path is opened in two fresh contexts, 390×844 with touch and
 * 1280×800, real backend, signed out. Both contexts come from freshContext,
 * which stubs the image hosts as the `page` fixture does: page.goto waits for
 * `load`, and a stalled real photo once held it past 30 s. After the page is
 * quiet the page is scrolled to the bottom (lazy parts mount on scroll) and
 * every painted a[href], h1–h3, button and select in <main> is read as a key:
 * `link <path#hash>`, `h2 <text>`, `button <name>`, `select <name>`. The two
 * key sets must be equal, minus KNOWN.
 * A list inside [data-parity-trim] is skipped, today only a card's badge strip: how many pills fit depends on the
 * card's width, and the rest sit behind «+N» at every width.
 *
 * NOT COVERED: text inside paragraphs, images, a signed-in visitor.
 */

const PAGES = sweepPages("phone-desktop-parity");
/** «/ruach-hasadeh» is held to the rows of «/[slug]». */
const routeOf = (path: string) => pagesOf("guest").find((entry) => entry.path === path)?.route ?? path;

type Known = { page: RegExp; side: "phone" | "desktop"; key: RegExp; reason: string; card: string };

/** Differences that are the design, not a gap. A new difference gets a fix,
 *  or a row here that says why the other width does not need it. */
const KNOWN: readonly Known[] = [
  {
    page: /^\/(producers(\/.+)?)?$/,
    side: "phone",
    key: /^button (שני בתי עסק בשורה|בית עסק אחד בשורה)$/,
    reason: "Two small cards or one large card is a choice of a phone's width; from md up a list has one shape (BusinessListBar.jsx).",
    card: "MEH-4467",
  },
  {
    page: /^\/producers(\/.+)?$/,
    side: "phone",
    key: /^link \/map$/,
    reason: "On a computer /producers has the floating «מפה» button, which this check leaves out, and a category or area page has none (BusinessListBar.jsx, noFloatingMap).",
    card: "MEH-4467",
  },
  {
    page: /^\/map$/,
    side: "phone",
    key: /^link \/producers$/,
    reason: "The way back from the phone's map sheet to the list; on a computer the list stands beside the map.",
    card: "MEH-4467",
  },
  {
    page: /^\/events$/,
    side: "desktop",
    key: /^link https:\/\/calendar\.google\.com$/,
    reason: "Google adds a calendar by its address only on a computer; the phone has the note that says so (EventsCalendarCard.jsx).",
    card: "MEH-4467",
  },
  {
    page: /^\/map$/,
    side: "desktop",
    key: /^button (תצוגה 50\/50|תצוגה 25\/75)$/,
    reason: "The split between list and map exists only where both are on screen together.",
    card: "MEH-4547",
  },
  {
    page: /^\/map$/,
    side: "desktop",
    key: /^button (מרכזו את המפה על המיקום שלי|קטגוריות)$/,
    reason: "The phone has the labelled «קרוב אליי» pill and the category chips row for the same two jobs (MapClient.jsx, MEH-2014).",
    card: "MEH-4547",
  },
  {
    page: /^\/map$/,
    side: "phone",
    key: /^button הצגת בתי עסק קרובים למיקום שלי$/,
    reason: "The phone's «קרוב אליי» pill; desktop centres from the map control above.",
    card: "MEH-4547",
  },
  {
    page: /^\/group-buys\/\[id\]$/,
    side: "phone",
    key: /^button להצטרפות$/,
    reason: "The phone's ticket, approved 1/1/2027, scrolls down to the form; a computer shows the form itself beside the text (GroupBuyPhoneTicket.jsx, lg:hidden).",
    card: "MEH-4821",
  },
  {
    page: /^\/group-buys\/\[id\]$/,
    side: "phone",
    key: /^button אני רוצה להצטרף$/,
    reason: "The phone's bar repeats the form's button while the form is below the screen; a computer shows the form beside the text from the start (GroupBuyDetailClient.jsx barLabel).",
    card: "MEH-4467",
  },
  {
    page: /^\/\[slug\]$/,
    side: "phone",
    key: /^button עברו לתמונה \d+$/,
    reason: "The small photos over the phone's one photo (Sapir 28/12). A computer has «כל התמונות», which opens all of them (ImageGallery.jsx).",
    card: "MEH-4467",
  },
  {
    page: /^\/\[slug\]$/,
    side: "desktop",
    key: /^button (הגדילו תמונה \d+|כל התמונות \(\d+\))$/,
    reason: "Desktop shows a photo grid with a «כל התמונות» button; the phone shows one swipeable photo that opens the same gallery on tap (ImageGallery.jsx).",
    card: "MEH-4547",
  },
  {
    page: /^\/\[slug\]$/,
    side: "desktop",
    key: /^button (שמירה|שיתוף), /,
    reason: "The same save and share actions; desktop names them with a visible word, the phone draws them as icons over the photo.",
    card: "MEH-4547",
  },
  {
    page: /^\/\[slug\]$/,
    side: "phone",
    key: /^button (שתפו קישור לבית העסק|הוסיפו למועדפים: .+)$/,
    reason: "The phone's icon save and share buttons over the photo (see the desktop row above).",
    card: "MEH-4547",
  },
  // Mobile discovery bar (preview, MEH-3080, 15/12). Each row below was opened
  // at both widths before it was written; the reason names where the other
  // width offers the same thing.
  {
    page: /^\/$/,
    side: "phone",
    key: /^button חיפוש · חפשו מוצר או בית עסק$/,
    reason: "The phone hero's search entry; its accessible name starts with the short word painted on it. The desktop row below is the same search in the same place (HomeHero.jsx).",
    card: "MEH-3080",
  },
  {
    page: /^\/$/,
    side: "desktop",
    key: /^button חפשו מוצר או בית עסק$/,
    reason: "The desktop hero's search pill, which paints the whole sentence (see the phone row above). 76-discovery-bar-parity checks where both sit.",
    card: "MEH-3080",
  },
  {
    page: /^\/$/,
    side: "phone",
    key: /^link \/$/,
    reason: "The logo joins the search row on the phone once the photo scrolls away (HomeHero.jsx); on desktop it is in the header (site chrome, out of this spec).",
    card: "MEH-4821",
  },
  {
    page: /^\/$/,
    side: "phone",
    key: /^button עוזרת$/,
    reason: "The assistant's button sits in the phone's search row (HomeHero.jsx); on desktop it is in the header (site chrome, out of this spec).",
    card: "MEH-4821",
  },
  {
    page: /^\/(producers|map)$/,
    side: "phone",
    key: /^button (משלוח|איסוף עצמי)$/,
    reason: "Phone shortcut chips on the rail (MEH-3062); desktop picks the same in the city dialog («משלוח בלבד», «איסוף עצמי בלבד»), which the phone has too. 76-discovery-bar-parity opens the dialog at both widths.",
    card: "MEH-3080",
  },
  {
    page: /^\/(producers|map)$/,
    side: "phone",
    key: /^button (הזמנה במהמקור|היום|מחר|יום משלוח|תאריך אחר)$/,
    reason: "Phone shortcut chips on the rail; the desktop bar is one row, so there they are inside «סינון» (Sapir 15/12). 76-discovery-bar-parity opens both sheets and compares the choices.",
    card: "MEH-3080",
  },
  {
    page: /^\/events$/,
    side: "desktop",
    key: /^button (היום|מחר|סוף השבוע)$/,
    reason: "The time choices are inside «סינון» at every width (MEH-3080); the categories stand on the row at every width (Sapir 26/12). 76-discovery-bar-parity checks both.",
    card: "MEH-3080",
  },
  {
    page: /^\/\[slug\]$/,
    side: "desktop",
    key: /^button קבלת עדכונים$/,
    reason: "The phone's bell is on the photo; the read happens at the page's end, where the photo is under the top bar and its buttons are inert (ImageGallery.jsx data-chrome-clipped).",
    card: "MEH-3080",
  },
  {
    page: /^\/(events\/\[id\]|experiences\/\[id\]|group-buys\/\[id\]|\[slug\]|categories|producers\/.+)$/,
    side: "desktop",
    key: /^link \/(events|experiences|group-buys|producers)?$/,
    reason: "The breadcrumb trail is desktop only (components/Breadcrumb.jsx, MEH-3080 15/12): on a phone it repeats the logo, the bottom nav and the h1, and the phone's own Back is the way back.",
    card: "MEH-3080",
  },
  {
    page: /^\/\[slug\]$/,
    side: "phone",
    key: /^button (משלוח|איסוף עצמי|שעות|מיקום)( |$)/,
    reason: "The taps that open the practical rows; from lg the same rows are open (BusinessInfo.jsx). What is inside them is compared: openAllInfoRows opens them first.",
    card: "MEH-4467",
  },
  {
    page: /^\/\[slug\]$/,
    side: "phone",
    key: /^button קראו עוד$/,
    reason: "An «אודות» of 4+ phone lines that fits in three from 640px is cut only on the phone (AboutSection.jsx); desktop shows it whole.",
    card: "MEH-4467",
  },
];

type Side = "phone" | "desktop";
type CatalogRow = { id: string; name: string; slug: string };
type Listed = { id: string; name?: string; slug?: string; categories?: { id: number }[] };
type CardPair = { id: string; name: string; heading: string; link: string };
type PageSample = { keys: string[]; pairs: CardPair[]; catalog: CatalogRow[] | null };

/** How many other listed businesses share the first category of `one`, which is what its «similar» row reads. */
const sameCategory = (listed: Listed[], one: Listed) => {
  const first = one.categories?.[0]?.id;
  return first === undefined ? 0 : listed.filter((p) => p.id !== one.id && p.categories?.some((c) => c.id === first)).length;
};

// The backend, not the viewport, can change between the two real page reads.
// Only a tagged, disappearing test record with BOTH of its own painted card
// keys may be excluded. If either snapshot is unavailable or the pair is
// malformed, keep the original difference and fail rather than guessing.
function withoutTransientMapPair(
  only: string[], own: PageSample, other: PageSample,
): string[] {
  if (!own.catalog || !other.catalog) return only;
  const skip = new Set<string>();
  for (const row of own.catalog) {
    // Only the established per-run name marker, not the spec-only slugs.
    if (!/^[a-z0-9-]+$/.test(row.slug) || stableCatalog([{ name: row.name }]).length ||
        own.catalog.filter((r) => r.id === row.id).length !== 1 ||
        other.catalog.some((r) => r.id === row.id || r.slug === row.slug)) continue;
    const name = row.name.replace(/\s+/g, " ").trim();
    const heading = `h3 ${name.slice(0, 60)}`;
    const link = `link /${row.slug}`;
    const matching = own.pairs.filter((c) => c.id === row.id && c.name === name && c.heading === heading && c.link === link);
    if (matching.length !== 1 || !only.includes(heading) || !only.includes(link)) continue;
    skip.add(heading);
    skip.add(link);
  }
  return only.filter((key) => !skip.has(key));
}

// /producers is rendered on the server and cached for 30 s, so the page's own
// list never crosses the browser's network and no catalog read exists to prove
// that a tagged test business was there. The cards drawn at this width are the
// proof instead: a card whose heading and link are its own, with the per-run
// name tag, is the same kind of record withoutTransientMapPair already allows
// for /map. A card without that tag (a real business) is never excluded.
function catalogFromCards(pairs: CardPair[]): CatalogRow[] {
  return pairs.map((c) => ({ id: c.id, name: c.name, slug: c.link.replace(/^link \//, "") }));
}

// A business page folds a long product list: six rows on a phone, eight on a
// computer (ProducerSections.jsx, held by 47-products-show-all). Open it at both
// widths, so the whole list is what is compared. Which business comes first in
// the catalog changes, and since MEH-4878 one of them is a shop with 16+ rows.
async function openAllProducts(page: Page): Promise<void> {
  const toggle = page.getByTestId("products-toggle").filter({ visible: true });
  if (!(await toggle.count())) return;
  // A tap before the page hydrated does nothing, so tap until it reads open.
  await expect(async () => {
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true", { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

const ONE_CARD = {
  producer_id: "00000000-0000-4000-8000-000000000001", producer_name: "עסק אחד", producer_slug: "one-shop", producer_city: "חיפה",
  products: [{ id: "00000000-0000-4000-8000-000000000002", name: "לחם מחמצת", image_url: "https://res.cloudinary.com/demo/image/upload/bread.jpg", price_min: "25", variants: [] }],
};

async function readKeys(browser: Browser, path: string, side: Side, long?: FeedProducer): Promise<PageSample> {
  const ctx = await freshContext(
    browser,
    side === "phone"
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1280, height: 800 } },
  );
  try {
    const page = await ctx.newPage();
    const catalogReads: Promise<CatalogRow[] | null>[] = [];
    let catalogReadCount = 0;
    if (path === "/map") {
      page.on("response", (response) => {
        const url = new URL(response.url());
        if (url.origin !== new URL(page.url()).origin || url.pathname !== "/api/producers" ||
            url.search || response.request().method() !== "GET" || !response.ok()) return;
        catalogReadCount += 1;
        if (catalogReadCount !== 1) return;
        catalogReads.push(response.json().then((rows: unknown) => {
          if (!Array.isArray(rows) || !rows.every((row) => row &&
              typeof row.id === "string" && typeof row.name === "string" &&
              typeof row.slug === "string")) return null;
          // No other backend fields belong to this parity check.
          return rows.map(({ id, name, slug }) => ({ id, name, slug }));
        }).catch(() => null));
      });
    }
    if (long) await serveLongList(page, long);
    // «הפתיעו אותי» shuffles its cards on every visit, so two visits hold two
    // different piles. One shop with one product is the same pile at any width.
    if (path === "/surprise") {
      await page.route(/\/api\/search\/card-products/, (route) => route.fulfill({ json: [ONE_CARD] }));
      await page.route(/\/api\/(events\/upcoming|experiences|group-buys|rescue\/offers)\/?(\?|$)/, (route) => route.fulfill({ json: [] }));
    }
    const res = await page.goto(path);
    expect(res?.ok(), `${path} must load 2xx (${side})`).toBeTruthy();
    await page.locator("main").first().waitFor();
    if (path === "/surprise") await expect(page.getByTestId("swipe-card"), "a card to compare, not two empty pages").toContainText(ONE_CARD.products[0].name);
    // A page that sends the visitor on would be compared as the page it sends to.
    await expectAsked(page, path);
    if (long) {
      // The list is known to be long: it must be there and folded. This page
      // reads its business in the browser, so before this there is no row to open.
      const toggle = page.getByTestId("products-toggle");
      await expect(toggle).toBeVisible({ timeout: 20_000 });
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
    }
    // The phone's closed rows on a business page hold what desktop shows open
    // (MEH-4467): open them, then compare.
    await openAllInfoRows(page);
    await openAllContactChannels(page);
    // The same for the contents of a legal page: a closed row on the phone, a column on desktop.
    await page.getByTestId("legal-contents").evaluateAll((rows) => rows.forEach((row) => row.setAttribute("open", "")));
    // Lazy parts mount when scrolled into view, and a list loads more as its
    // end comes near: walk down a screen at a time, and stop once no list
    // says it has more ([data-has-more], ProducersClient.jsx) and the page
    // height has stayed put through three network-length pauses.
    let height = -1;
    let still = 0;
    let more = true;
    await openAllProducts(page);
    if (long) expect(await page.getByTestId("product-row").count()).toBeGreaterThanOrEqual(SYNTHETIC);
    for (let round = 0; round < 40 && (more || still < 3); round++) {
      const now = await page.evaluate(async () => {
        const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
        // From the top every round: a list's trigger that went by before
        // the page hydrated is only seen again on the way down.
        for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight) {
          // instant: the site scrolls smoothly, and a smooth scroll cut short
          // by the next step can jump past a list's load trigger.
          scrollTo({ top: y, behavior: "instant" });
          for (let f = 0; f < 8; f++) await frame();
        }
        scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
        for (let f = 0; f < 8; f++) await frame();
        return { h: document.documentElement.scrollHeight, more: !!document.querySelector("[data-has-more]") };
      });
      more = now.more;
      still = now.h === height ? still + 1 : 0;
      height = now.h;
      await page.waitForLoadState("networkidle", { timeout: 1_500 }).catch(() => {});
    }
    expect(more, `${path}: a list was still loading more after 40 rounds (${side})`).toBe(false);
    const read = () => page.evaluate(() => {
      const fullName = (s: string | null) => (s || "").replace(/\s+/g, " ").trim();
      const norm = (s: string | null) => fullName(s).slice(0, 60);
      const keys = new Set<string>();
      const emitted = new Map<Element, string>();
      for (const main of document.querySelectorAll("main")) {
        for (const el of main.querySelectorAll<HTMLElement>("a[href], h1, h2, h3, button, select, [role=button], [role=tab]")) {
          // Leaflet draws its own zoom buttons and attribution links, and a
          // map mounts when scrolled to: its DOM is the library's, not ours.
          if (el.closest("[data-parity-trim], [aria-hidden='true'], .leaflet-container")) continue;
          // The phone's «מיון» is a clear native select over its painted face
          // (ui/SortSelect.jsx), so what must be painted there is that face.
          const face = innerWidth < 768 && el.tagName === "SELECT" && el.parentElement!.querySelector(":scope > [aria-hidden] svg");
          const painted = face ? face : el;
          if (!painted.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
          // A floating button (back to top, a chat launcher) follows the
          // scroll position, not the page's content.
          if (getComputedStyle(el).position === "fixed") continue;
          const box = el.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) continue;
          const tag = el.tagName.toLowerCase();
          let key: string;
          if (tag === "a") {
            const url = new URL((el as HTMLAnchorElement).href, location.href);
            key = `link ${url.origin === location.origin ? url.pathname.replace(/^\/he(?=\/|$)/, "") || "/" : url.origin}${url.hash}`;
          } else if (/^h[1-3]$/.test(tag)) {
            key = `${tag} ${norm(el.innerText)}`;
          } else if (tag === "select") {
            key = `select ${norm(el.getAttribute("aria-label"))}`;
          } else {
            const named = (el.getAttribute("aria-labelledby") || "").split(/\s+/)
              .map((ref) => (ref && document.getElementById(ref)?.innerText) || "").join(" ").trim();
            const name = named || el.getAttribute("aria-label") || el.innerText;
            // A card's heart names its own business. The card's heading and link
            // already tell the cards apart, and a card another test added
            // meanwhile is forgiven by those two keys alone (withoutTransientMapPair).
            const isListHeart = el.matches('[data-testid="card-heart"], [data-testid^="save-"]');
            key = `button ${norm(isListHeart ? name.split(":")[0] : name)}`;
          }
          keys.add(key);
          emitted.set(el, key);
        }
      }
      const pairs: CardPair[] = [];
      for (const card of document.querySelectorAll('[data-testid="map-card"]')) {
        // MapCardList mounts the article directly inside div#card-${producer.id}.
        const wrapper = card.parentElement;
        if (!wrapper || wrapper.tagName !== "DIV" || !wrapper.id.startsWith("card-") || wrapper.id.length <= 5) continue;
        const id = wrapper.id.slice(5);
        const heads = card.querySelectorAll<HTMLElement>("h3");
        const links = card.querySelectorAll('a[data-testid="map-chevron"]');
        if (heads.length !== 1 || links.length !== 1) continue;
        const heading = emitted.get(heads[0]);
        const link = emitted.get(links[0]);
        if (heading && link && [...emitted.values()].filter((key) => key === heading).length === 1 &&
            [...emitted.values()].filter((key) => key === link).length === 1) {
          pairs.push({ id, name: fullName(heads[0].innerText), heading, link });
        }
      }
      // /producers draws ProducerCard, not MapProducerCard: one h3 and one
      // business link (the image and the name both point at it), no wrapper id,
      // so the slug stands in for the id. Both keys must be this card's alone.
      const cardKeys = [...emitted.values()];
      for (const card of document.querySelectorAll('[data-testid="producer-card"]')) {
        const heads = card.querySelectorAll<HTMLElement>("h3");
        if (heads.length !== 1) continue;
        const heading = emitted.get(heads[0]);
        const linkKeys = new Set<string>();
        for (const a of card.querySelectorAll<HTMLElement>("a[href]")) {
          const key = emitted.get(a);
          if (key) linkKeys.add(key);
        }
        if (!heading || linkKeys.size !== 1) continue;
        const link = [...linkKeys][0];
        const slug = link.replace(/^link \//, "");
        if (!/^[a-z0-9-]+$/.test(slug)) continue;
        if (cardKeys.filter((key) => key === heading).length !== 1) continue;
        const inCard = [...card.querySelectorAll<HTMLElement>("a[href]")].filter((a) => emitted.get(a) === link).length;
        if (cardKeys.filter((key) => key === link).length !== inCard) continue;
        pairs.push({ id: slug, name: fullName(heads[0].innerText), heading, link });
      }
      return { keys: [...keys].sort(), pairs };
    });
    // Read at the end of the page and again at its top: scrolled down, the
    // phone's control bar steps out of the way (opacity 0), and at the top a
    // buy bar has not come in yet. What shows at either place is on the page.
    const rendered = await read();
    // The bar hears the scroll a few frames later; then its fade must end. An
    // animation tied to the scroll (home's search row) never ends: not waited for.
    await page.evaluate(async () => {
      scrollTo({ top: 0, behavior: "instant" });
      for (let f = 0; f < 8; f++) await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
    await page.waitForFunction(() => scrollY === 0 && !document.getAnimations().some((a) => {
      const el = a.playState === "running" && a.timeline === document.timeline && (a.effect as KeyframeEffect | null)?.target;
      return el && getComputedStyle(el).position === "sticky";
    }));
    rendered.keys = [...new Set([...rendered.keys, ...(await read()).keys])].sort();
    // A second eligible response makes this sample ambiguous; never wait for
    // its body and never suppress a parity difference on an ambiguous sample.
    if (path === "/producers") return { ...rendered, catalog: catalogFromCards(rendered.pairs) };
    const catalog = catalogReadCount === 1 ? await catalogReads[0] : null;
    return { ...rendered, catalog: catalogReadCount === 1 ? catalog : null };
  } finally {
    await ctx.close();
  }
}

function unexplained(keys: string[], knownAs: string, side: Side) {
  return keys.filter((k) => !KNOWN.some((r) => r.side === side && r.page.test(knownAs) && r.key.test(k)));
}

async function expectSamePage(browser: Browser, path: string, knownAs = path, long?: FeedProducer) {
  const phoneSample = await readKeys(browser, path, "phone", long);
  const desktopSample = await readKeys(browser, path, "desktop", long);
  const phone = phoneSample.keys;
  const desktop = desktopSample.keys;
  // Control for the probe: a dead selector reads nothing at both widths and
  // the sets would be equal. A page reached from an email may hold one heading
  // and no link, so links are asked of the home page.
  const linksIn = (keys: string[]) => keys.filter((k) => k.startsWith("link ")).length;
  expect(phone.length, `${path}: the phone read must find something`).toBeGreaterThan(0);
  expect(desktop.length, `${path}: the desktop read must find something`).toBeGreaterThan(0);
  expect(Math.min(linksIn(phone), linksIn(desktop)), `${path}: both reads must find links`).toBeGreaterThanOrEqual(path === "/" ? 1 : 0);
  let onlyPhone = unexplained(phone.filter((k) => !desktop.includes(k)), knownAs, "phone");
  let onlyDesktop = unexplained(desktop.filter((k) => !phone.includes(k)), knownAs, "desktop");
  if (path === "/map" || path === "/producers") {
    onlyPhone = withoutTransientMapPair(onlyPhone, phoneSample, desktopSample);
    onlyDesktop = withoutTransientMapPair(onlyDesktop, desktopSample, phoneSample);
  }
  expect(onlyPhone, `${path}: shown on the phone and missing on desktop`).toEqual([]);
  expect(onlyDesktop, `${path}: shown on desktop and missing on the phone`).toEqual([]);
}

test.describe("MEH-4547 the phone and the desktop show the same page", () => {
  // The test opens both widths itself, so one project is enough.
  test.beforeEach(({ browserName: _ }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
    test.skip(info.project.name !== "desktop", "opens both widths itself; runs in the desktop project only");
  });

  test("map parity excludes only a complete disappeared tagged fixture", () => {
    const fixture = { id: "temporary", name: "מחלבת הבדיקה dead-link e2e-mxtq3zrf-e1nc4", slug: "mehelevet-habdika-dead-link-e2e-mxtq3zrf" };
    const stable = { id: "stable", name: "Stable shop", slug: "stable-shop" };
    const pair = { id: fixture.id, name: fixture.name, heading: `h3 ${fixture.name}`, link: `link /${fixture.slug}` };
    const stablePair = { id: stable.id, name: stable.name, heading: "h3 Stable shop", link: "link /stable-shop" };
    const only = [pair.heading, pair.link, stablePair.heading, stablePair.link, "button Missing control"];
    const own = { keys: only, pairs: [pair, stablePair], catalog: [fixture, stable] };
    const other = { keys: [], pairs: [], catalog: [] };
    expect(withoutTransientMapPair(only, own, other)).toEqual([stablePair.heading, stablePair.link, "button Missing control"]);
    expect(withoutTransientMapPair(only, own, { ...other, catalog: [fixture] })).toEqual(only);
    expect(withoutTransientMapPair(only, own, { ...other, catalog: null })).toEqual(only);
    expect(withoutTransientMapPair(only, { ...own, pairs: [stablePair] }, other)).toEqual(only);
    expect(withoutTransientMapPair([pair.heading], own, other)).toEqual([pair.heading]);
    expect(withoutTransientMapPair(only, { ...own, pairs: [{ ...pair, link: stablePair.link }] }, other)).toEqual(only);
    expect(withoutTransientMapPair(only, { ...own, pairs: [{ ...pair, id: stable.id }] }, other)).toEqual(only);
  });

  test("producers parity excludes a tagged card seen at one width only, never a real business", () => {
    const fixture = { id: "mehelevet-habdika-panel-e2e-my20rpm1", name: "מחלבת הבדיקה panel e2e-my20rpm1-f2o2v", slug: "mehelevet-habdika-panel-e2e-my20rpm1" };
    const real = { id: "real-bakery", name: "Real bakery", slug: "real-bakery" };
    const pairOf = (r: CatalogRow) => ({ id: r.id, name: r.name, heading: `h3 ${r.name}`, link: `link /${r.slug}` });
    const own = { keys: [], pairs: [pairOf(fixture), pairOf(real)], catalog: catalogFromCards([pairOf(fixture), pairOf(real)]) };
    const other = { keys: [], pairs: [], catalog: [] };
    const only = [pairOf(fixture).heading, pairOf(fixture).link, pairOf(real).heading, pairOf(real).link];
    expect(withoutTransientMapPair(only, own, other)).toEqual([pairOf(real).heading, pairOf(real).link]);
    expect(withoutTransientMapPair(only, own, { ...other, catalog: catalogFromCards([pairOf(fixture)]) })).toEqual(only);
  });

  for (const path of PAGES) {
    test(`${path}: nothing is on one width only`, async ({ browser }) => {
      test.setTimeout(120_000);
      await expectSamePage(browser, path, routeOf(path));
    });
  }

  test("a business page: nothing is on one width only", async ({ browser, request }) => {
    test.setTimeout(120_000);
    const res = await readList(request, "/api/producers");
    expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
    const slug = stableCatalog((await res.json()) as Array<{ id: string; name?: string; slug?: string }>)
      .map((p) => p.slug)
      .find((s): s is string => !!s);
    expect(slug, "the seeded backend must list a business with a slug").toBeTruthy();
    await expectSamePage(browser, `/${slug}`, "/[slug]");
  });

  // The test above opens whichever business the catalog puts first, and a fresh
  // database draws that by lot (rows that tie are sorted by a random id). This
  // one always has a long list, on staging too: a slug that only the fresh
  // database had answered 404 there (run 52516864318).
  test("a business with a long product list: nothing is on one width only", async ({ browser, request }) => {
    test.setTimeout(120_000);
    const producer = await longListProducer(request);
    await expectSamePage(browser, `/producer/${producer.id}?preview=1`, "/[slug]", producer);
  });

  // The shapes that shipped, drawn by hand, so the check is shown to fail
  // whatever the catalog holds today.
  test("the row check reports a second line and a missing card, and passes one row", async ({ page }) => {
    const card = '<div class="c"><a href="/x">x</a><h3>x</h3></div>';
    const row = (cls: string) => `<div class="r ${cls}" data-testid="${cls}">${card.repeat(5)}</div>`;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.setContent(`<style>
      .r{display:flex;gap:16px;overflow-x:auto}.c{flex-shrink:0;width:280px}
      @media(min-width:768px){.wraps,.hides{display:grid;grid-template-columns:repeat(3,1fr);overflow:visible}.wraps .c,.hides .c{width:auto}
        .hides .c:nth-child(n+4){display:none}}
      </style><main>${row("wraps")}${row("hides")}${row("rail")}</main>`);
    expect(await markSwipedRows(page)).toBe(3);
    await page.setViewportSize({ width: 1280, height: 800 });
    expect(await brokenRows(page)).toEqual({ left: 3, broken: ["wraps: 5 cards on 2 lines", "hides: 2 of 5 cards are missing"] });
  });

  test("rows of cards on the home page and a business page stay one row on a computer", async ({ browser, request }) => {
    test.setTimeout(120_000);
    const res = await readList(request, "/api/producers");
    expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
    const listed = stableCatalog((await res.json()) as Listed[]).filter((p) => !!p.slug);
    // The newest three may have no row at all (28/12, batch #8247), so the
    // first page is one that must have «עוד בתי עסק»: it needs three others in
    // its category (OtherBusinesses.jsx, MIN_SIMILAR_BUSINESSES).
    const withRow = listed.find((p) => sameCategory(listed, p) >= 3);
    expect(withRow, "no category of the seeded catalog holds four businesses").toBeTruthy();
    const slugs = [...new Set([withRow!, ...listed.slice(0, 2)].map((p) => p.slug))];
    const ctx = await freshContext(browser, { viewport: { width: 390, height: 844 } });
    const found: string[] = [];
    let seen = 0;
    try {
      const page = await ctx.newPage();
      for (const path of ["/", "/producers/season", ...slugs.map((s) => `/${s}`)]) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(path);
        await page.locator("main").first().waitFor();
        // Lazy rows mount as they come near.
        await page.evaluate(async () => {
          const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
          for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) {
            scrollTo({ top: y, behavior: "instant" });
            for (let f = 0; f < 12; f++) await frame();
          }
        });
        await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
        const marked = await markSwipedRows(page);
        for (const width of [1280, 1024, 768]) {
          await page.setViewportSize({ width, height: 800 });
          const { left, broken } = await brokenRows(page);
          expect(left, `${path} at ${width}: a row was rebuilt on the resize and lost its mark`).toBe(marked);
          found.push(...broken.map((b) => `${path} at ${width}: ${b}`));
        }
        seen += marked;
      }
    } finally {
      await ctx.close();
    }
    expect(found, found.join("\n")).toEqual([]);
    expect(seen, "no page had a swiped row of cards, so nothing was checked").toBeGreaterThan(0);
  });

  for (const kind of ["events", "group-buys"] as const) {
    test(`one record page of /${kind}: nothing is on one width only`, async ({ browser, request }) => {
      test.setTimeout(120_000);
      const res = await request.get(`/api/${kind}`);
      expect(res.ok(), `GET /${kind} must respond 2xx`).toBeTruthy();
      const id = stableCatalog((await res.json()) as Array<{ id?: string | number; title?: string }>)
        .map((r) => r.id)
        .find((v) => v != null);
      expect(id, `the seeded backend must list at least one public ${kind} record`).toBeTruthy();
      await expectSamePage(browser, `/${kind}/${id}`, `/${kind}/[id]`);
    });
  }
});
