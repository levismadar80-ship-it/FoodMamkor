// MEH-788: coverage for the optimizeCloudinary `width` branch (and the
// pre-existing paths it must not disturb). The helper is consumed by 9+
// call sites that mostly mock it in component tests, so the URL-building
// logic itself had zero regression coverage before this file.
//
// MEH-2001: the width is no longer opt-in. A call with no usable `width`
// now falls back to DEFAULT_MAX_WIDTH on the c_limit path, so an
// un-audited call site can never ship the full original. The assertions
// that previously expected a bare `f_auto,q_auto` for a width-less call
// were updated in place — they encoded the uncapped default that caused
// the suspension, not a behaviour worth preserving.
import { describe, expect, it } from "vitest";
import { DEFAULT_MAX_WIDTH, blurPreviewStyle, blurPreviewUrl, isCloudinaryUrl, optimizeCloudinary } from "@/lib/cloudinary";

const BASE = "https://res.cloudinary.com/demo/image/upload/v1/foo.jpg";
const CAPPED =
  "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_1200/v1/foo.jpg";

describe("optimizeCloudinary", () => {
  it("injects f_auto,q_auto + the default cap with no options", () => {
    expect(optimizeCloudinary(BASE)).toBe(CAPPED);
  });

  it("adds c_limit,w_N for width-only (MEH-788 hero path)", () => {
    expect(optimizeCloudinary(BASE, { width: 1920 })).toBe(
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_1920/v1/foo.jpg"
    );
  });

  it("keeps the c_fill smart-crop shape for aspectRatio-only", () => {
    expect(optimizeCloudinary(BASE, { aspectRatio: "4:3" })).toBe(
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_fill,g_auto,ar_4:3/v1/foo.jpg"
    );
  });

  it("rides w_N on c_fill (no c_limit) when aspectRatio + width combine", () => {
    expect(optimizeCloudinary(BASE, { aspectRatio: "16:9", width: 800 })).toBe(
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_fill,g_auto,ar_16:9,w_800/v1/foo.jpg"
    );
  });

  it.each([0, -1, 1.5, "1920", null, undefined])(
    "falls back to the default cap for invalid width %p",
    (width) => {
      expect(optimizeCloudinary(BASE, { width })).toBe(CAPPED);
    }
  );

  // A malformed ratio is dropped, so the call is width-less and lands on the
  // c_limit path — it must still be capped, not delivered raw.
  it("ignores malformed aspectRatio (and falls to the capped width path)", () => {
    expect(optimizeCloudinary(BASE, { aspectRatio: "wide" })).toBe(CAPPED);
  });

  it("leaves already-transformed URLs alone (width included)", () => {
    const transformed =
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v1/foo.jpg";
    expect(optimizeCloudinary(transformed, { width: 800 })).toBe(transformed);
  });

  it("passes non-Cloudinary and falsy inputs through unchanged", () => {
    expect(optimizeCloudinary("https://example.com/a.jpg", { width: 800 })).toBe(
      "https://example.com/a.jpg"
    );
    expect(optimizeCloudinary(null)).toBe(null);
    expect(optimizeCloudinary(undefined)).toBe(undefined);
  });
});

// MEH-2001 — the default width cap. Root cause of the Cloudinary suspension
// (109.85/25 credits, 99.6% bandwidth): `width` was opt-in since MEH-788, so
// every call site that did not pass one delivered the full original — support
// measured a 5886px / 2.43MB WebP rendered into a 1437px box.
describe("optimizeCloudinary — default width cap (MEH-2001)", () => {
  it("caps a width-less call at c_limit,w_1200", () => {
    const out = optimizeCloudinary(BASE);
    expect(out).toContain("c_limit");
    expect(out).toContain(`w_${DEFAULT_MAX_WIDTH}`);
    expect(DEFAULT_MAX_WIDTH).toBe(1200);
  });

  it("never emits c_fill or c_fit on the default path (no crop, no upscale)", () => {
    const out = optimizeCloudinary(BASE);
    expect(out).not.toContain("c_fill");
    expect(out).not.toContain("c_fit");
  });

  it("does not add dpr_auto (would multiply bandwidth on retina)", () => {
    expect(optimizeCloudinary(BASE)).not.toContain("dpr_");
  });

  it("lets an explicit width win over the default", () => {
    const out = optimizeCloudinary(BASE, { width: 1920 });
    expect(out).toContain("w_1920");
    expect(out).not.toContain(`w_${DEFAULT_MAX_WIDTH}`);
    expect(out).toBe(
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_1920/v1/foo.jpg"
    );
  });

  it("honours an explicit width smaller than the default", () => {
    expect(optimizeCloudinary(BASE, { width: 320 })).toBe(
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_320/v1/foo.jpg"
    );
  });

  // The aspectRatio path is deliberately NOT capped by the default. Its crop
  // is c_fill, and c_fill + w_1200 UPSCALES an original narrower than 1200 —
  // the opposite of the goal. Those call sites cap by passing an explicit
  // width (ProducerCard et al. are listed as follow-up debt in the PR).
  it("leaves the aspectRatio path untouched when no width is given", () => {
    expect(optimizeCloudinary(BASE, { aspectRatio: "4:3" })).toBe(
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_fill,g_auto,ar_4:3/v1/foo.jpg"
    );
  });

  it("does not inject c_limit alongside c_fill when aspectRatio + width combine", () => {
    const out = optimizeCloudinary(BASE, { aspectRatio: "16:9", width: 800 });
    expect(out).not.toContain("c_limit");
    expect(out).toContain("w_800");
  });

  it("does not leak the cap into non-Cloudinary or falsy inputs", () => {
    expect(optimizeCloudinary("https://example.com/a.jpg")).toBe(
      "https://example.com/a.jpg"
    );
    expect(optimizeCloudinary("")).toBe("");
    expect(optimizeCloudinary(42)).toBe(42);
  });

  it("does not re-cap an already-transformed URL", () => {
    const already =
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_400/v1/foo.jpg";
    expect(optimizeCloudinary(already)).toBe(already);
  });
});

// MEH-3613 (CodeQL js/incomplete-url-substring-sanitization): the host is
// checked, not a substring of the URL.
describe("isCloudinaryUrl / optimizeCloudinary host check", () => {
  it.each([
    "https://evil.example/?res.cloudinary.com/demo/image/upload/v1/foo.jpg",
    "https://evil.example/res.cloudinary.com/demo/image/upload/v1/foo.jpg",
    "https://res.cloudinary.com.evil.example/demo/image/upload/v1/foo.jpg",
    "https://res.cloudinary.com@evil.example/demo/image/upload/v1/foo.jpg",
    "/images/res.cloudinary.com/foo.jpg",
  ])("leaves %s unchanged", (url) => {
    expect(isCloudinaryUrl(url)).toBe(false);
    expect(optimizeCloudinary(url)).toBe(url);
  });

  it("still optimizes a real res.cloudinary.com URL", () => {
    expect(isCloudinaryUrl(BASE)).toBe(true);
    expect(optimizeCloudinary(BASE)).toBe(CAPPED);
  });
});

// MEH-4190: our own cloud's stored images are served from the R2 copies the
// backend writes (backend/app/services/image_mirror.py); the key is
// <crop>/w<width>/<path after /upload/>. Anything the backend does not write
// stays on Cloudinary.
describe("optimizeCloudinary — R2 copies (MEH-4190)", () => {
  const OURS = "https://res.cloudinary.com/dfzpscjks/image/upload/v1733/mehamakor/u/ab/cd.jpg";
  const R2 = "https://img.mehamakor.co.il";
  const PATH = "v1733/mehamakor/u/ab/cd.jpg";

  it.each([
    [{}, `${R2}/o/w1200/${PATH}`],
    [{ width: 112 }, `${R2}/o/w320/${PATH}`],
    [{ width: 640 }, `${R2}/o/w640/${PATH}`],
    [{ width: 641 }, `${R2}/o/w1200/${PATH}`],
    [{ aspectRatio: "4:3" }, `${R2}/4x3/w1200/${PATH}`],
    [{ aspectRatio: "16:10", width: 400 }, `${R2}/16x10/w640/${PATH}`],
    [{ aspectRatio: "1:1", width: 96 }, `${R2}/1x1/w320/${PATH}`],
  ])("maps %o to the stored copy", (opts, expected) => {
    expect(optimizeCloudinary(OURS, opts)).toBe(expected);
  });

  it.each([
    ["a ratio the backend does not crop", OURS, { aspectRatio: "3:2" }],
    ["wider than 1200 in a 4:3 crop", OURS, { aspectRatio: "4:3", width: 1600 }],
    ["wider than 1200 uncropped", OURS, { width: 1920 }],
    ["another cloud", OURS.replace("dfzpscjks", "demo"), {}],
    ["a kashrut certificate", OURS.replace("mehamakor/u", "mehamakor/kashrut/u"), {}],
    ["a path with ..", OURS.replace("ab/cd", "ab/../cd"), {}],
    ["an encoded slash", OURS.replace("ab/cd", "ab%2fcd"), {}],
  ])("stays on Cloudinary for %s", (_name, url, opts) => {
    expect(optimizeCloudinary(url, opts)).toMatch(/^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/f_auto,q_auto,/);
  });

  // A site photo whose source is wider than 1920 (the home hero) says so with
  // `wide`: above 1200 it gets the w1920 copy the backend writes for 16:9 and
  // uncropped sources wider than 1200 (WIDE_WIDTH in image_mirror.py).
  it.each([
    [{ aspectRatio: "16:9", width: 1320, wide: true }, `${R2}/16x9/w1920/${PATH}`],
    [{ aspectRatio: "16:9", width: 1920, wide: true }, `${R2}/16x9/w1920/${PATH}`],
    [{ width: 1600, wide: true }, `${R2}/o/w1920/${PATH}`],
    [{ aspectRatio: "16:9", width: 828, wide: true }, `${R2}/16x9/w1200/${PATH}`],
  ])("maps wide %o to the stored copy", (opts, expected) => {
    expect(optimizeCloudinary(OURS, opts)).toBe(expected);
  });

  it.each([
    ["wide in a crop with no w1920 copy", { aspectRatio: "4:3", width: 1600, wide: true }],
    ["wide above 1920", { aspectRatio: "16:9", width: 2400, wide: true }],
    ["above 1200 without wide", { aspectRatio: "16:9", width: 1600 }],
  ])("stays on Cloudinary for %s", (_name, opts) => {
    expect(optimizeCloudinary(OURS, opts)).toMatch(/^https:\/\/res\.cloudinary\.com\/dfzpscjks\/image\/upload\/f_auto,q_auto,/);
  });

  // EntityCover.jsx asks for 16:9 at 1280: no copy is that wide, so it keeps
  // the exact transform it had before (not a 1920 upscale via the Worker).
  it("keeps a 16:9 cover at 1280 on Cloudinary at w_1280", () => {
    expect(optimizeCloudinary(OURS, { aspectRatio: "16:9", width: 1280 })).toBe(
      "https://res.cloudinary.com/dfzpscjks/image/upload/f_auto,q_auto,c_fill,g_auto,ar_16:9,w_1280/v1733/mehamakor/u/ab/cd.jpg"
    );
  });
});

describe("blurPreviewUrl — the tiny blurred card placeholder", () => {
  const RAW = "https://res.cloudinary.com/dfzpscjks/image/upload/v1796816473/mehamakor/u/a/b.png";
  it("asks Cloudinary for a 32px blurred copy in the card's crop", () => {
    expect(blurPreviewUrl(RAW, { aspectRatio: "4:3" })).toBe(
      "https://res.cloudinary.com/dfzpscjks/image/upload/f_auto,q_auto:low,c_fill,g_auto,ar_4:3,w_32,e_blur:400/v1796816473/mehamakor/u/a/b.png"
    );
  });
  it("without a ratio it keeps the photo's shape (c_limit)", () => {
    expect(blurPreviewUrl(RAW)).toContain("/upload/f_auto,q_auto:low,c_limit,w_32,e_blur:400/v1796816473/");
  });
  it("returns null for an outside URL, an already-sized URL and nothing", () => {
    expect(blurPreviewUrl("https://example.com/v1/a.jpg")).toBeNull();
    expect(blurPreviewUrl("https://res.cloudinary.com/x/image/upload/w_640/v1/a.jpg")).toBeNull();
    expect(blurPreviewUrl(null)).toBeNull();
  });
  it("style: background cover when there is a copy, undefined when not", () => {
    expect(blurPreviewStyle(RAW).backgroundSize).toBe("cover");
    expect(blurPreviewStyle("https://example.com/a.jpg")).toBeUndefined();
  });
});
