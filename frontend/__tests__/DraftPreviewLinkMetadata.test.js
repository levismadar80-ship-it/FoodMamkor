/**
 * MEH-4376 — the WhatsApp / Messenger card of a draft-preview link (/v/<code>).
 *
 * A link that still works → the card names the business and shows its main
 * photo. Dead link / rate limit / backend down → the generic card of before.
 * In every case the page stays noindex and the code is written into no
 * metadata field. Mirrors ClaimLinkPreviewMetadata.test.js (MEH-3403, /c/).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

const MESSAGES = { he, en };
const fetchMock = vi.fn();
let backendDown = false;

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({
  getTranslations: async ({ locale, namespace }) =>
    createTranslator({ locale, messages: MESSAGES[locale], namespace }),
}));
vi.mock("@/lib/server-fetch", () => ({
  serverFetch: async (...args) => {
    if (backendDown) throw new Error("fetch failed");
    return fetchMock(...args);
  },
}));

const { generateMetadata: draftPage } = await import(
  "@/app/[locale]/draft-preview/[token]/page"
);
const { generateMetadata: shortPage } = await import("@/app/[locale]/v/[token]/page");

const CODE = "Ab3dEf6hJk9m";
const OVER_CAP = 2049; // one past the 2048 cap on the token
const TIMEOUT_MS = 3000;
const CLOUD = "https://res.cloudinary.com/demo/image/upload/v1/bakery.jpg";
const meta = (token, locale = "he") =>
  shortPage({ params: Promise.resolve({ locale, token }) });

function ok(body) {
  return { ok: true, status: 200, json: async () => body };
}

beforeEach(() => {
  fetchMock.mockReset();
  backendDown = false;
});

describe("draft-preview link card (MEH-4376)", () => {
  it("names the business and shows its first photo for a working /v/ code", async () => {
    fetchMock.mockReturnValue(ok({ name: " מאפיית הבוקר ", images: ["", CLOUD] }));
    const card = await meta(CODE);
    expect(card.title).toEqual({ absolute: "העמוד של מאפיית הבוקר במהמקור" });
    expect(card.openGraph.title).toBe("העמוד של מאפיית הבוקר במהמקור");
    expect(card.openGraph.description).toBe(he.seo.draft_preview.description);
    expect(card.openGraph.images[0].url).toBe(
      "https://res.cloudinary.com/demo/image/upload/w_1200,h_630,c_fill,f_auto,q_auto/v1/bakery.jpg",
    );
    expect(card.twitter.card).toBe("summary_large_image");
    expect(card.robots).toEqual({ index: false, follow: false });
    expect(card.referrer).toBe("no-referrer");
    const [url, init, opts] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(new RegExp(`/producer-preview/${CODE}$`));
    expect(init.cache).toBe("no-store");
    expect(opts).toEqual({ timeoutMs: TIMEOUT_MS, retries: 0 });
  });

  it("the old /draft-preview/<jwt> route gets the same card", async () => {
    fetchMock.mockReturnValue(ok({ name: "מאפיית הבוקר", images: [CLOUD] }));
    const card = await draftPage({ params: Promise.resolve({ locale: "he", token: CODE }) });
    expect(card.openGraph.title).toBe("העמוד של מאפיית הבוקר במהמקור");
  });

  it("uses the English title and site image on /en", async () => {
    fetchMock.mockReturnValue(ok({ name: "Morning Bakery", images: [] }));
    const card = await meta(CODE, "en");
    expect(card.openGraph.title).toBe("Morning Bakery's page on Mehamakor");
    expect(card.openGraph.images[0].url).toBe("/og-image-en.jpg");
  });

  it("falls back to the site image when the page has no photo", async () => {
    fetchMock.mockReturnValue(ok({ name: "מאפיית הבוקר", images: [] }));
    const card = await meta(CODE);
    expect(card.openGraph.images[0].url).toBe("/og-image.jpg");
    expect(card.twitter.images).toEqual(["/og-image.jpg"]);
  });

  it("never names a non-Cloudinary host as the card image", async () => {
    fetchMock.mockReturnValue(ok({ name: "מאפיית הבוקר", images: ["https://evil.example/x.jpg"] }));
    const card = await meta(CODE);
    expect(card.openGraph.images[0].url).toBe("/og-image.jpg");
  });

  it.each([
    ["a dead link (404)", () => ({ ok: false, status: 404, json: async () => ({}) })],
    ["a rate limit (429)", () => ({ ok: false, status: 429, json: async () => ({}) })],
    ["an empty name", () => ok({ name: "  ", images: [CLOUD] })],
    ["a body that is not JSON", () => ({ ok: true, status: 200, json: async () => { throw new Error("bad json"); } })],
  ])("keeps the generic card for %s", async (_label, respond) => {
    fetchMock.mockImplementation(respond);
    const card = await meta(CODE);
    expect(card.title).toBe(he.seo.draft_preview.title);
    expect(card.description).toBe(he.seo.draft_preview.description);
    expect(card.openGraph).toBeUndefined();
    expect(card.robots).toEqual({ index: false, follow: false });
  });

  it("keeps the generic card when the backend is down", async () => {
    backendDown = true;
    const card = await meta(CODE);
    expect(card.title).toBe(he.seo.draft_preview.title);
    expect(card.openGraph).toBeUndefined();
  });

  it("does not call the backend for an oversized token", async () => {
    const card = await meta("x".repeat(OVER_CAP));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(card.openGraph).toBeUndefined();
  });

  it("writes the code into no metadata field", async () => {
    fetchMock.mockReturnValue(ok({ name: "מאפיית הבוקר", images: [CLOUD] }));
    const card = await meta(CODE);
    expect(JSON.stringify(card)).not.toContain(CODE);
    expect(card.openGraph.url).toBeUndefined();
    expect(card.alternates).toBeUndefined();
  });
});
