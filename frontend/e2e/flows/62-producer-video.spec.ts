/**
 * MEH-339 — the «סרטון» chip on a business page.
 *
 * What it holds: before the visitor taps, the page asks nothing of YouTube or
 * Meta (the poster is the business's own cover photo). A YouTube tap opens a
 * dialog with a youtube-nocookie player; an Instagram video is a plain link
 * out, never an iframe.
 *
 * ─── WHAT IS INTERCEPTED, and why this is the MEH-1968 exception ───────────
 * The real `/api/producers/{id}` payload reaches the page with one field set:
 * `video`. The three conditions (e2e/CLAUDE.md), all of which hold:
 *   1. No backend behaviour is asserted — which element renders, and which
 *      hosts the browser contacts, for a fixed `video` value. The backend's
 *      review loop is pytest's (tests/test_meh339_producer_video.py).
 *   2. The contract is pinned: `ProducerDetailOut.video` (`VideoOut`,
 *      backend/openapi.json, producer_contract_snapshot.json).
 *   3. The unmocked alternative writes a video into the shared demo business
 *      on the staging backend while other specs read that page.
 *
 * Selectors: data-testid only.
 */
import type { Page, Request, Route } from "@playwright/test";

import { expect, test } from "./_cloudinary-stub";
import { pickProducer, type FeedProducer } from "./_producer-fixture";

/** `DEMO_SLUG` in backend/scripts/seed_demo_business.py — never removed. */
const DEMO_SLUG = "ruach-hasadeh";
const THIRD_PARTY = /(youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|instagram\.com|cdninstagram\.com|facebook\.com|fbcdn\.net|fb\.watch)/;

const YT = {
  provider: "youtube",
  id: "dQw4w9WgXcQ",
  url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  plays_in_page: true,
};
const IG = {
  provider: "instagram",
  id: "reel/C1a2B3c4D5e",
  url: "https://www.instagram.com/reel/C1a2B3c4D5e/",
  plays_in_page: false,
};

async function serveWithVideo(page: Page, producer: FeedProducer, video: object): Promise<void> {
  const exact = new RegExp(`/api/producers/${producer.id}(\\?.*)?$`);
  await page.route(exact, async (route: Route) => {
    const real = await route.fetch();
    const body = await real.json();
    body.video = video;
    await route.fulfill({ response: real, json: body });
  });
  // The player itself is not under test; answer it locally so CI never
  // depends on YouTube. The request is still recorded by the listener.
  await page.route(/youtube-nocookie\.com/, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>player</body></html>" }),
  );
}

function recordThirdParty(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (req: Request) => {
    if (THIRD_PARTY.test(new URL(req.url()).hostname)) seen.push(req.url());
  });
  return seen;
}

let producer: FeedProducer;

test.beforeAll(async ({ request }) => {
  producer = await pickProducer(request, {
    label: `the seeded demo business (slug ${DEMO_SLUG})`,
    matches: (p) => p.slug === DEMO_SLUG,
  });
});

test.use({ trace: "retain-on-failure" });

test.describe("MEH-339 — business video", () => {
  test("YouTube: nothing from YouTube before the tap, a nocookie player after", async ({ page }) => {
    await serveWithVideo(page, producer, YT);
    const seen = recordThirdParty(page);
    await page.goto(`/producer/${producer.id}?preview=1`);

    const chip = page.getByTestId("video-chip").filter({ visible: true });
    await expect(chip).toHaveCount(1, { timeout: 20_000 });
    await expect(chip).toHaveAttribute("data-provider", "youtube");
    expect(seen, "third-party requests before the tap").toEqual([]);

    await chip.click();
    const frame = page.getByTestId("video-iframe");
    await expect(frame).toBeVisible({ timeout: 10_000 });
    await expect(frame).toHaveAttribute("src", /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/);
    await expect.poll(() => seen.some((u) => new URL(u).hostname === "www.youtube-nocookie.com")).toBe(true);
  });

  test("Instagram: a link out in a new tab, no iframe and no Meta request", async ({ page }) => {
    await serveWithVideo(page, producer, IG);
    const seen = recordThirdParty(page);
    await page.goto(`/producer/${producer.id}?preview=1`);

    const chip = page.getByTestId("video-chip").filter({ visible: true });
    await expect(chip).toHaveCount(1, { timeout: 20_000 });
    await expect(chip).toHaveAttribute("href", IG.url);
    await expect(chip).toHaveAttribute("target", "_blank");
    await expect(page.locator("iframe[src*='instagram']")).toHaveCount(0);
    expect(seen, "third-party requests on the page").toEqual([]);
  });
});
