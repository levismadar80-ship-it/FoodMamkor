/**
 * MEH-4817 — the photo check before upload, on synthetic pictures.
 * Real pixels go through the real functions; the canvas half
 * (photo-coach-browser) is in photo-coach-browser.test.js.
 */
import { describe, it, expect } from "vitest";
import { analyzePhoto, canImprove, enhancePhoto } from "../lib/photo-coach.js";

const BIG = { width: 2000, height: 1500 };

/** @param {(x: number, y: number) => number[]} colour */
function picture(colour, width = 200, height = 150) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set([...colour(x, y), 255], (y * width + x) * 4);
  }
  return { data, width, height };
}

// Checkerboard texture between two levels: sharp, median in the middle.
const texture = (lo, hi) => (x, y) => {
  const v = [lo, (lo + hi) / 2, hi][((x >> 2) + (y >> 2)) % 3];
  return [v, v, v];
};
const good = texture(8, 250);
const meanOf = ({ data }) => data.reduce((s, v, i) => (i % 4 === 3 ? s : s + v), 0) / ((data.length / 4) * 3);

describe("analyzePhoto", () => {
  it("has nothing to say about a good photo", () => {
    const report = analyzePhoto(picture(good), BIG);
    expect(report.issues).toEqual([]);
    expect(canImprove(report)).toBe(false);
  });

  it.each([
    ["dark", texture(5, 90)],
    ["washed out", texture(100, 170)],
  ])("offers the light fix for a %s photo", (_, colour) => {
    expect(analyzePhoto(picture(colour), BIG).issues).toEqual(["light"]);
  });

  it("calls a photo blurred only when no part of it is sharp", () => {
    const smooth = (x) => [60 + x / 2, 60 + x / 2, 60 + x / 2];
    expect(analyzePhoto(picture(smooth), BIG).issues).toContain("blurry");
    const jarInFocus = (x, y) => (x < 50 && y < 38 ? good(x, y) : smooth(x));
    expect(analyzePhoto(picture(jarInFocus), BIG).issues).not.toContain("blurry");
  });

  it("measures «small» on the file's size, and inside the bars", () => {
    expect(analyzePhoto(picture(good), { width: 958, height: 719 }).issues).toEqual(["small"]);
    expect(analyzePhoto(picture(good), { width: 960, height: 720 }).issues).toEqual([]);
    const narrow = picture((x, y) => (x < 60 || x >= 140 ? [40, 40, 40] : good(x, y)));
    // 80 of 200 columns are photo: 1200 px wide leaves 480.
    expect(analyzePhoto(narrow, { width: 1200, height: 900 }).issues).toEqual(["bars", "small"]);
  });
});

describe("screenshot bars", () => {
  // Reviewer finding: these were cut before MIN_EDGE, MIN_KEPT and the tighter flatness.
  it.each([
    ["a bottle as tall as the picture", (x, y) => (Math.abs(x - 100) < (y < 50 ? 8 : 22) ? good(x, y) : [255, 255, 255])],
    ["a straight can as tall as the picture", (x, y) => (Math.abs(x - 100) < 22 ? good(x, y) : [255, 255, 255])],
    ["a round tray from side to side", (x, y) => ((x - 100) ** 2 / 1e4 + (y - 75) ** 2 / 1600 < 1 ? good(x, y) : [255, 255, 255])],
    ["a wall lit unevenly", (x, y) => (Math.abs(x - 100) < 60 ? good(x, y) : [150 + y / 4, 150 + y / 4, 150 + y / 4])],
  ])("keeps %s", (_, colour) => {
    expect(analyzePhoto(picture(colour), BIG).bars).toBeNull();
  });

  const bar = [40, 40, 40];

  it("finds a pair of bars, past a scrollbar at the edge", () => {
    const shot = picture((x, y) => {
      if (x === 197) return y % 30 < 15 ? [150, 150, 150] : [230, 230, 230];
      return x < 50 || x >= 150 ? bar : good(x, y);
    });
    expect(analyzePhoto(shot, BIG).bars).toEqual({ x: 50, y: 0, w: 100, h: 150 });
  });

  it("keeps a plain wall on one side: it is part of the photo", () => {
    expect(analyzePhoto(picture((x, y) => (x < 50 ? bar : good(x, y))), BIG).bars).toBeNull();
  });

  it("keeps the plain backdrop around a product (flat on all four sides)", () => {
    const jar = picture((x, y) => (x > 60 && x < 140 && y > 40 && y < 110 ? good(x, y) : [250, 250, 250]));
    expect(analyzePhoto(jar, BIG).bars).toBeNull();
  });

  it("cuts them at full size with no sliver of the bar left", () => {
    const paint = (from, to) => (x, y) => (x < from || x >= to ? bar : [200, 90 + (y % 2), 90]);
    const report = analyzePhoto(picture(paint(50, 150)), { width: 400, height: 300 });
    const out = enhancePhoto(picture(paint(100, 300), 400, 300), report, 2);
    expect([out.width, out.height]).toEqual([196, 300]);
    for (let i = 0; i < out.data.length; i += 4) expect(out.data[i] - out.data[i + 1]).toBeGreaterThan(50);
  });
});

describe("enhancePhoto", () => {
  it("lifts a dark photo and leaves the original pixels alone", () => {
    const dark = picture(texture(5, 90));
    const before = meanOf(dark);
    const out = enhancePhoto(dark, analyzePhoto(dark, BIG), 1);
    expect(meanOf(out)).toBeGreaterThan(before * 1.2);
    expect(meanOf(dark)).toBe(before);
  });

  it("works on a real ImageData shape, whose size is not its own property", () => {
    class FakeImageData {
      #p;
      constructor(p) { this.#p = p; }
      get data() { return this.#p.data; }
      get width() { return this.#p.width; }
      get height() { return this.#p.height; }
    }
    const img = new FakeImageData(picture(texture(5, 90)));
    const out = enhancePhoto(img, analyzePhoto(img, BIG), 1);
    expect([out.width, out.height]).toEqual([200, 150]);
  });
});
