// MEH-4190 (14/12): with Cloudinary's strict transformations on, Cloudinary
// makes only the transformations on the allowlist; anything else is a 404
// (a broken image). Every place that builds a Cloudinary transformation is
// run here across its inputs, and every string it builds must be on the list.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { optimizeCloudinary, CLOUDINARY_RATIOS, CLOUDINARY_WIDTHS } from "@/lib/cloudinary";
import { IMAGE_RATIOS } from "@/lib/cloudinary";
import { ogImage } from "@/lib/seo";
import { STORY_PHOTO_TRANSFORM } from "@/components/StoryCardCanvas";
import { FEED_PHOTO_TRANSFORM } from "@/components/producer/feed-post-draw";
import worker from "../../infra/cloudflare/image-cache/worker.js";

const LIST = new Set(
  JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, "../../backend/app/data/cloudinary_allowed_transformations.json"),
      "utf8"
    )
  ).transformations
);
// Unversioned: never mapped to R2, so optimizeCloudinary builds its
// Cloudinary fallback, the path strict transformations would break.
const SRC = "https://res.cloudinary.com/dfzpscjks/image/upload/mehamakor/demo/a.jpg";
const segment = (url) => url.split("/upload/")[1].split("/")[0];

describe("Cloudinary strict allowlist (MEH-4190)", () => {
  it("every transformation optimizeCloudinary builds is on the list", () => {
    const ratios = [undefined, ...CLOUDINARY_RATIOS, "5:4", "4/5", "nonsense"];
    const widths = [undefined, 1, 48, 96, 160, 224, 320, 321, 640, 750, 828, 900, 1200, 1201, 1920, 2400];
    const built = new Set();
    for (const aspectRatio of ratios) {
      for (const width of widths) {
        built.add(segment(optimizeCloudinary(SRC, { aspectRatio, width })));
      }
    }
    const missing = [...built].filter((tx) => !LIST.has(tx));
    expect(missing).toEqual([]);
    expect(built.size).toBeGreaterThan(20); // the sweep reached every branch
  });

  it("every ratio the site passes is one Cloudinary may crop to", () => {
    for (const ratio of Object.values(IMAGE_RATIOS)) expect(CLOUDINARY_RATIOS).toContain(ratio);
  });

  it("every Worker fallback is on the list", async () => {
    const env = { IMAGES: { get: async () => null } };
    const crops = ["o", "4x3", "16x10", "1x1", "16x9"];
    for (const crop of crops) {
      for (const w of CLOUDINARY_WIDTHS) {
        const res = await worker.fetch(new Request(`https://img.mehamakor.co.il/${crop}/w${w}/v1/a.jpg`), env);
        if (res.status === 404) continue; // a width the Worker does not serve
        expect(res.status).toBe(302);
        expect(LIST.has(segment(res.headers.get("Location")))).toBe(true);
      }
    }
  });

  it("the og:image fallback, the story card and the feed post are on the list", () => {
    expect(LIST.has(segment(ogImage(SRC)))).toBe(true);
    expect(LIST.has(STORY_PHOTO_TRANSFORM)).toBe(true);
    expect(LIST.has(FEED_PHOTO_TRANSFORM)).toBe(true);
  });
});
