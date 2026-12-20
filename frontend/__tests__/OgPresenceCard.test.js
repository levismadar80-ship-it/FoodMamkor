/**
 * MEH-4407 v2 — the shared presence-check result: /og/presence/<score>.png
 * draws the score in its band's colour with the og copy, and anything that is
 * not a whole number 0–100 falls back to the site image (never a 5xx). The
 * share page accepts the same scores only.
 */

import { describe, it, expect, vi } from "vitest";
import he from "@/messages/he.json";

// The rasterizer is mocked as in OgProducerCardRoute.test.js: what the route
// hands it is asserted here; the real render is measured in the PR.
const renders = [];
vi.mock("next/og", () => ({
  ImageResponse: class {
    constructor(element, opts) {
      renders.push({ element, opts });
    }
    async arrayBuffer() {
      return new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    }
  },
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async ({ namespace }) => (key) =>
    key.split(".").reduce((o, k) => o[k], namespace.split(".").reduce((o, k) => o[k], he)),
}));

import { GET } from "@/app/og/presence/[file]/route";
import { parseShareScore } from "@/lib/presence-check";
import { visualWord } from "@/lib/og-rtl";
import { COLOR } from "@/lib/color-tokens";

const req = (file) => [new Request(`https://site.test/og/presence/${file}?l=he`), { params: Promise.resolve({ file }) }];

describe("parseShareScore", () => {
  it.each([["0", 0], ["7", 7], ["62", 62], ["100", 100]])("%s → %s", (raw, n) => {
    expect(parseShareScore(raw)).toBe(n);
  });
  it.each(["101", "-1", "07", "50.0", "1e2", "", "abc", undefined])("%s → null", (raw) => {
    expect(parseShareScore(raw)).toBeNull();
  });
});

describe("/og/presence/[file]", () => {
  it("a score → a 1200×630 PNG with the score in its band colour and the og copy", async () => {
    const res = await GET(...req("62.png"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toContain("s-maxage");
    const { element, opts } = renders.at(-1);
    expect([opts.width, opts.height]).toEqual([1200, 630]);
    const json = JSON.stringify(element);
    expect(json).toContain('"children":"62"');
    // 62 is «partial»: the warning colour, not the strong green.
    expect(json).toContain(COLOR["warning-700"]);
    const firstWord = he.presence_check.h1.split(" ")[0];
    expect(json).toContain(visualWord(firstWord));
  }, 30000);

  it("a strong score is drawn in the brand green, a weak one in red", async () => {
    await GET(...req("90.png"));
    const strong = JSON.stringify(renders.at(-1).element);
    await GET(...req("20.png"));
    const weak = JSON.stringify(renders.at(-1).element);
    expect(strong).not.toContain(COLOR["danger-700"]);
    expect(weak).toContain(COLOR["danger-700"]);
  }, 30000);

  it.each(["101.png", "07.png", "x.png"])("%s → redirect to the site image", async (file) => {
    const before = renders.length;
    const res = await GET(...req(file));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://site.test/og-image.jpg");
    expect(renders.length).toBe(before);
  });
});
