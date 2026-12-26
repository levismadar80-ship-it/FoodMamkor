// Skills sweep 24/12 finding 27: what a shared link and a search engine read
// from the workshop, group-buy, organizer, event, unknown-slug and
// past-the-end list pages.
import { describe, it, expect, vi, beforeEach } from "vitest";

const serverFetch = vi.fn();
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (...a) => serverFetch(...a) }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key) => key, setRequestLocale: vi.fn() }));
vi.mock("@/app/[locale]/events/[id]/EventDetailClient", () => ({ default: () => null }));
vi.mock("@/app/[locale]/group-buys/[id]/GroupBuyDetailClient", () => ({ default: () => null }));
vi.mock("@/app/[locale]/experiences/[id]/ExperienceDetailClient", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producers/ProducersClient", () => ({ default: () => null }));

import { ogImage } from "@/lib/seo";

const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/a.jpg";
const ID = "79e2a8f1-9ecc-47c6-b0d1-76a483d8d1ff";
const LONG = `${"מילה ".repeat(80)}\nסוף`;
const ok = (body) => ({ ok: true, status: 200, headers: new Headers({ "x-total-count": "30" }), json: async () => body });
const props = (params, searchParams = {}) => ({ params: Promise.resolve({ locale: "he", ...params }), searchParams: Promise.resolve(searchParams) });
const urls = (images) => images.map((i) => (typeof i === "string" ? i : i.url));

beforeEach(() => serverFetch.mockReset());

const ENTITIES = [
  ["events", () => import("@/app/[locale]/events/[id]/page"), { id: ID }, { id: ID, title: "שוק", description: LONG, image_url: PHOTO }],
  ["experiences", () => import("@/app/[locale]/experiences/[id]/page"), { id: ID }, { id: ID, title: "סדנה", description: LONG, image_url: PHOTO }],
  ["group-buys", () => import("@/app/[locale]/group-buys/[id]/page"), { id: ID }, { id: ID, title: "גבינה", description: LONG, producer_image_url: PHOTO }],
  ["organizers", () => import("@/app/[locale]/organizers/[slug]/page"), { slug: "golden" }, { id: ID, slug: "golden", name: "מארגנת", description: LONG, images: [PHOTO] }],
];

describe.each(ENTITIES)("%s share card", (_name, load, params, payload) => {
  it("uses the 1200x630 copy of the photo, on Open Graph and on X", async () => {
    serverFetch.mockResolvedValue(ok(payload));
    const { generateMetadata } = await load();
    const meta = await generateMetadata(props(params));
    expect(urls(meta.openGraph.images)).toEqual([ogImage(PHOTO)]);
    expect(meta.twitter.card).toBe("summary_large_image");
    expect(urls(meta.twitter.images)).toEqual([ogImage(PHOTO)]);
    expect(meta.description.length).toBeLessThanOrEqual(160);
    expect(meta.description).not.toContain("\n");
  });
});

describe.each([
  ["stories", () => import("@/app/[locale]/stories/[slug]/page"), { slug: "nope" }],
  ["join/for", () => import("@/app/[locale]/join/for/[type]/page"), { type: "nope" }],
])("an unknown %s address", (_name, load, params) => {
  it("is titled as not found and is not indexed", async () => {
    const { generateMetadata } = await load();
    const meta = await generateMetadata(props(params));
    expect(meta.title).toBe("heading");
    expect(meta.robots).toEqual({ index: false, follow: false });
  });
});

describe("/producers past the last page", () => {
  const load = () => import("@/app/[locale]/producers/page");
  const robots = async (n, headers) => {
    serverFetch.mockResolvedValue({ ...ok([]), headers: new Headers(headers) });
    const { generateMetadata } = await load();
    return (await generateMetadata(props({}, { page: String(n) }))).robots;
  };
  const NOINDEX = { index: false, follow: true };

  // 30 businesses, 24 on a page: page 2 is the last one.
  it.each([
    ["far past the end", 99, { "x-total-count": "30" }, NOINDEX],
    ["the page after the last", 3, { "x-total-count": "30" }, NOINDEX],
    ["page 2 of an empty catalogue", 2, { "x-total-count": "0" }, NOINDEX],
    ["the last page", 2, { "x-total-count": "30" }, undefined],
    ["no count header", 99, {}, undefined],
    ["a count that is not a number", 99, { "x-total-count": "abc" }, undefined],
  ])("%s", async (_case, n, headers, expected) => {
    expect(await robots(n, headers)).toEqual(expected);
  });

  it("changes nothing when the read fails", async () => {
    // Only the page read fails; the category line has its own fallback.
    serverFetch.mockImplementation(async (url) => {
      if (String(url).includes("offset=")) throw new Error("down");
      return ok([]);
    });
    const { generateMetadata } = await load();
    expect((await generateMetadata(props({}, { page: "99" }))).robots).toBeUndefined();
  });
});
