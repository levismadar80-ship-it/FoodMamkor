import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { linkPreview, shareCardMetadata } from "@/lib/share-card-metadata";

vi.mock("next-intl/server", () => ({ getTranslations: async () => (/** @type {string} */ key) => key, setRequestLocale: () => {} }));
vi.mock("@/components/join/PresenceCheck", () => ({ default: () => null }));

/**
 * MEH-4467 — a page's `openGraph` replaces the layout's whole object, so a page
 * that forgets its address or its X card is shared with the site's card. Pages
 * that Google may show either take both blocks from lib/share-card-metadata.js
 * or write both, address included.
 */
const ROOT = resolve(__dirname, "..");
const sources = ["app", "lib"].flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true })
    .filter((file) => /\.jsx?$/.test(file))
    .map((file) => ({ file: `${dir}/${file}`, text: readFileSync(join(ROOT, dir, file), "utf8") })));

/** The text of the object literal that starts at `from`. */
function objectAt(text, from) {
  let depth = 0;
  for (let at = text.indexOf("{", from); at < text.length; at += 1) {
    if (text[at] === "{") depth += 1;
    if (text[at] === "}") depth -= 1;
    if (depth === 0) return text.slice(from, at + 1);
  }
  return text.slice(from);
}

/** What a hand-written preview with its own title lacks, or "". */
function lacks({ text }) {
  const own = [...text.matchAll(/openGraph: \{/g)].map((hit) => objectAt(text, hit.index))
    .filter((block) => /\btitle\b/.test(block) && !block.includes("...base"));
  if (!own.length) return "";
  const noAddress = own.some((block) => !/\burl\b\s*[:,]/.test(block.replace(/images: \[[^\]]*\]/g, "")));
  return [noAddress && "url", !/\btwitter: \{/.test(text) && "twitter"].filter(Boolean).join(", ");
}

// The layout sets no address on purpose (OgUrlPerLocale.test.js); the rest are
// kept out of Google, whatever they show.
const EXEMPT = new Set([
  "app/[locale]/layout.js",
  "app/[locale]/claim/claim-metadata.js",
  "app/[locale]/draft-preview/[token]/draft-preview-metadata.js",
  "lib/noindex-page-metadata.js",
]);

describe("every page's link preview is whole", () => {
  it("control: a block with no address and no X card is caught", () => {
    expect(lacks({ text: 'openGraph: { title: "a", images: [{ url: "x" }] }' })).toBe("url, twitter"); // guard-ok: Open Graph pictures, not a gallery
    expect(lacks({ text: 'openGraph: { title: "a", url: "x" }, twitter: { title: "a" }' })).toBe("");
  });

  it("no page Google may show writes half a preview", () => {
    const half = sources.filter((source) => !EXEMPT.has(source.file) && lacks(source)).map((source) => `${source.file}: ${lacks(source)}`);
    expect(half).toEqual([]);
  });

  it("every EXEMPT file still writes a half preview (an entry that no longer does is stale)", () => {
    const stale = [...EXEMPT].filter((file) => { const source = sources.find((s) => s.file === file); return !source || !lacks(source); });
    expect(stale, "delete these from EXEMPT").toEqual([]);
  });

  it.each([["he", "https://mehamakor.co.il/group-buys"], ["en", "https://mehamakor.co.il/en/group-buys"]])("%s: linkPreview names the page and mirrors it on X", (locale, url) => {
    const { openGraph, twitter } = linkPreview({ title: "כותרת", description: "תיאור", path: "/group-buys", locale });
    expect(openGraph.url).toBe(url);
    expect(openGraph.type).toBe("website");
    expect(twitter).toEqual({ card: "summary_large_image", title: "כותרת", description: "תיאור", images: openGraph.images });
  });

  it("a shared score names its own address, or Facebook shows the quiz's card", async () => {
    const { generateMetadata } = await import("@/app/[locale]/join/check/s/[score]/page");
    const { openGraph } = await generateMetadata({ params: Promise.resolve({ locale: "he", score: "80" }) });
    expect(openGraph.url).toBe("https://mehamakor.co.il/join/check/s/80");
    expect(openGraph.images[0]).toContain("/og/presence/80.png");
  });

  it("one entry's card carries the entry's address", () => {
    const { openGraph } = shareCardMetadata({ name: "סדנה", description: "ת", image: "/a.jpg", url: "https://mehamakor.co.il/experiences/1", locale: "he" });
    expect(openGraph.url).toBe("https://mehamakor.co.il/experiences/1");
    expect(openGraph.siteName).toBeTruthy();
  });
});
