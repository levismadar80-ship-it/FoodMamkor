// MEH-4818: which photo should come first. Runs the scorer on made-up
// ImageData-like objects ({ data, width, height }); the real-photo run (107
// live photos) is in the PR body.
import { describe, expect, it } from "vitest";
import {
  coverScore,
  coverSignals,
  cropKeep,
  rankOne,
  subjectSharpness,
  suggestCover,
} from "@/lib/photo-rank";

/** w×h image whose pixel colour comes from fn(x, y) → [r, g, b]. */
function img(w, h, fn) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = fn(x, y);
    const o = (y * w + x) * 4;
    data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
  }
  return { data, width: w, height: h };
}

// A busy, colourful, well-lit "photo": hashed noise in warm colours.
const hash = (x, y) => ((x * 73856093) ^ (y * 19349663)) >>> 0;
const photo = (x, y) => {
  const n = hash(x, y) % 120;
  return [110 + n, 60 + ((n * 7) % 110), 30 + ((n * 3) % 60)];
};
const flat = () => [235, 230, 220];

describe("cropKeep", () => {
  it("keeps all of a 4:3 photo, three quarters of a square, under half of a 9:16", () => {
    expect(cropKeep(1200, 900)).toBeCloseTo(1);
    expect(cropKeep(1000, 1000)).toBeCloseTo(0.75);
    expect(cropKeep(1080, 1920)).toBeCloseTo(0.42, 2);
  });
});

describe("coverSignals", () => {
  it("reads flat lettering on a flat ground as a graphic", () => {
    // A logo: a cream ground with dark-green letters, two flat colours.
    const logo = (x, y) => (y > 16 && y < 32 && x % 6 < 3 ? [46, 104, 83] : flat());
    const s = coverSignals(img(64, 48, logo));
    expect(s.flatShare).toBe(1);
  });
  it("does not call a product shot on a plain backdrop a graphic", () => {
    // MEH-4818 review: a jar on white is a photo; only the backdrop is flat.
    const jar = (x, y) => (x > 16 && x < 48 && y > 8 && y < 40 ? photo(x, y) : [255, 255, 255]);
    const s = coverSignals(img(64, 48, jar));
    expect(s.flatShare).toBeLessThan(0.45);
  });
  it("reads one flat colour as having no colour and nothing drawn", () => {
    const s = coverSignals(img(64, 48, flat));
    expect(s.flatShare).toBe(0);
    expect(s.colorful).toBeLessThan(15);
  });
  it("reads a busy colourful photo as neither flat nor grey", () => {
    const s = coverSignals(img(64, 48, photo));
    expect(s.flatShare).toBeLessThan(0.45);
    expect(s.colorful).toBeGreaterThan(25);
  });
});

describe("subjectSharpness", () => {
  it("finds a sharp subject in one corner of a soft photo (bokeh is not blur)", () => {
    const im = img(128, 96, (x, y) => (x < 64 && y < 48 ? ((x + y) % 2 ? [250, 250, 250] : [10, 10, 10]) : [120, 120, 120]));
    expect(subjectSharpness(im.data, im.width, im.height)).toBeGreaterThan(100);
  });
  it("is zero for a photo with no detail anywhere", () => {
    const im = img(128, 96, () => [120, 120, 120]);
    expect(subjectSharpness(im.data, im.width, im.height)).toBe(0);
  });
});

describe("coverScore", () => {
  const good = { width: 1200, height: 900, mean: 0.5, p02: 0.05, p98: 0.95, barShare: 0, clipped: 0 };
  const sig = { colorful: 50, flatShare: 0.1, subjectSharp: 200 };
  it("gives a clean landscape photo full marks", () => {
    expect(coverScore(good, sig)).toEqual({ score: 100, reasons: [] });
  });
  it("charges a too-bright photo once, not twice", () => {
    const r = coverScore({ ...good, mean: 0.9, clipped: 0.3 }, sig);
    expect(r.reasons.filter((c) => c.id === "bright")).toHaveLength(1);
  });
  it("puts the worst flaw first", () => {
    const r = coverScore({ ...good, barShare: 0.4, width: 640, height: 450 }, sig);
    expect(r.reasons[0].id).toBe("bars");
  });
});

describe("rankOne", () => {
  it("scores a photo letterboxed on a plain background below the same photo full-frame", () => {
    const full = rankOne(img(160, 120, photo), { width: 1200, height: 900 });
    const boxed = rankOne(img(160, 120, (x, y) => (x < 40 || x >= 120 ? flat() : photo(x, y))), { width: 1200, height: 900 });
    expect(boxed.score).toBeLessThan(full.score);
    expect(boxed.reasons.map((r) => r.id)).toContain("bars");
  });
});

describe("suggestCover", () => {
  const r = (score, ...ids) => ({ score, reasons: ids.map((id) => ({ id, pts: 30 })) });
  it("suggests nothing for 0 or 1 photo", () => {
    expect(suggestCover([]).suggest).toBeNull();
    expect(suggestCover([r(20, "blurry")]).suggest).toBeNull();
  });
  it("suggests a clearly better photo and names today's flaw", () => {
    expect(suggestCover([r(50, "blurry"), r(70, "dark"), r(95)])).toEqual({ order: [2, 1, 0], suggest: 2, flaw: "blurry" });
  });
  it("leaves a good-enough cover alone (under the margin)", () => {
    expect(suggestCover([r(85, "dark"), r(95)]).suggest).toBeNull();
  });
  it("never suggests because of the crop alone", () => {
    expect(suggestCover([r(60, "crop"), r(100)]).suggest).toBeNull();
  });
  it("does not suggest a photo that is itself weak", () => {
    expect(suggestCover([r(40, "blurry"), r(75, "dark")]).suggest).toBeNull();
  });
  it("suggests nothing when every photo has bars", () => {
    expect(suggestCover([r(20, "bars"), r(40, "bars")]).suggest).toBeNull();
  });
  it("keeps the owner's order on equal scores", () => {
    expect(suggestCover([r(90), r(90), r(90)]).order).toEqual([0, 1, 2]);
  });
});
