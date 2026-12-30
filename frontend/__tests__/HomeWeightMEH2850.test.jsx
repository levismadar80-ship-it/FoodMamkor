/**
 * MEH-2850 (Sapir 08/11: shrink the home page under the 1.30MB Lighthouse
 * budget, nothing visible may change).
 *  A) The hero photo: on /he below 640px every phone gets one file, the w1200
 *     R2 copy resized to 1080 (MEH-4519: 2x and 3x phones downloaded w1920, more
 *     than three times the bytes); 640px and
 *     up, and /en everywhere (taller band), keep the w1920 url.
 *  B) Heebo-latin is no longer preloaded; every other face keeps next/font's
 *     default preload.
 *  B2) Option א (Sapir 14/11): Cormorant Garamond is not preloaded either. It
 *     sets small Latin runs only, never the LCP element; its size-adjusted
 *     Times fallback swaps without moving the layout.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));
vi.mock("framer-motion", () => {
  const strip = ({ children, initial, animate, whileInView, viewport, transition, ...p }, Tag) => (
    <Tag {...p}>{children}</Tag>
  );
  return {
    MotionConfig: ({ children }) => <>{children}</>,
    useInView: () => true,
    motion: { div: (p) => strip(p, "div"), h1: (p) => strip(p, "h1"), p: (p) => strip(p, "p") },
  };
});
vi.mock("@/components/HeroSearch", () => ({ default: () => <div data-testid="hero-search" /> }));

import { imageConfigDefault } from "next/dist/shared/lib/image-config";
import { HERO_PHONE_SOURCE } from "@/lib/home-hero-image";
import { HomeHero, HERO_IMAGE, HERO_PHONE_IMAGE } from "@/app/[locale]/home/HomeHero";

const TRANSFORM = "f_auto,q_auto,c_fill,g_auto,ar_16:9";

describe("MEH-2850 A — hero photo sized to the phone, unchanged from 640px", () => {
  // MEH-4190: the hero is served from our R2 copies (16x9 at w1200 / w1920),
  // not from Cloudinary: it was a Cloudinary download on every home visit.
  const R2_HERO = "https://img.mehamakor.co.il/16x9/w";
  const HERO_PATH = "/v1781214583/home/hero-produce.jpg";

  it("the wide image is the w1920 R2 copy of the hero", () => {
    expect(HERO_IMAGE).toBe(`${R2_HERO}1920${HERO_PATH}`);
  });

  // 1080 must stay one of Next's own widths: for any other the optimizer
  // answers 400 and the phone's hero is blank.
  it("phones get the w1200 copy of the same image at 1080, whatever their pixel density", () => {
    expect(HERO_PHONE_SOURCE).toBe(`${R2_HERO}1200${HERO_PATH}`);
    const asked = new URL(HERO_PHONE_IMAGE, "https://site.test");
    expect(asked.pathname).toBe("/_next/image");
    expect(asked.searchParams.get("url")).toBe(HERO_PHONE_SOURCE);
    expect(asked.searchParams.get("w")).toBe("1080");
    expect(imageConfigDefault.deviceSizes).toContain(1080);
    expect(imageConfigDefault.qualities).toContain(Number(asked.searchParams.get("q")));
  });

  it("the layer reads both through CSS variables; the class picks the phone copy below 640px, /he only", () => {
    render(<HomeHero onSubmit={() => {}} onNearMe={() => {}} />);
    const layer = screen.getByTestId("hero-image-layer");
    // No inline background-image: it would outrank the phone class.
    expect(layer.style.backgroundImage).toBe("");
    expect(layer.style.getPropertyValue("--hero-bg")).toBe(`url(${HERO_IMAGE})`);
    expect(layer.style.getPropertyValue("--hero-phone")).toBe(`url(${HERO_PHONE_IMAGE})`);
    const cls = layer.className.split(/\s+/);
    expect(cls).toEqual(
      expect.arrayContaining([
        "[background-image:var(--hero-bg)]",
        "max-[639px]:[html[lang=he]_&]:[background-image:var(--hero-phone)]",
      ]),
    );
    // No ungated phone class: /en (lang="en") must keep --hero-bg.
    expect(cls).not.toContain("max-[639px]:[background-image:var(--hero-phone)]");
  });
});

describe("MEH-2850 B — Heebo-latin and Cormorant lose their preload, the rest keep it", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "../app/fonts.js"), "utf8");
  /** The `{...}` argument of `export const <name> = localFont(`. */
  const callOf = (name) => {
    // The fonts are module-private since the Knip pass (no `export`).
    const at = src.indexOf(`const ${name} = localFont(`);
    expect(at, `control: ${name} is declared`).toBeGreaterThan(-1);
    let i = src.indexOf("{", at);
    let depth = 0;
    const start = i;
    for (; i < src.length; i++) {
      if (src[i] === "{") depth++;
      if (src[i] === "}" && --depth === 0) break;
    }
    return src.slice(start, i + 1);
  };
  it.each(["heeboLatin", "cormorantGaramond"])("%s: preload false", (name) => {
    expect(callOf(name)).toMatch(/\bpreload:\s*false\b/);
  });
  // The swap without preload must not move the layout: Cormorant keeps its
  // metric-adjusted Times fallback.
  it("cormorantGaramond keeps its adjusted fallback", () => {
    expect(callOf("cormorantGaramond")).toMatch(/adjustFontFallback:\s*"Times New Roman"/);
  });
  // MEH-3080 (15/12): Rubik sets every text role, so the faces it replaced
  // lose their preload too, and the two Rubik halves are the preloaded pair.
  it.each(["frankRuhlLibre", "frankRuhlLibreLatin", "dmSans", "heebo"])("%s: replaced by Rubik, preload false", (name) => {
    expect(callOf(name)).toMatch(/\bpreload:\s*false\b/);
  });
  it.each(["rubik", "rubikLatin"])("%s: the text face, still preloaded (no preload: false)", (name) => {
    expect(callOf(name)).not.toMatch(/\bpreload:\s*false\b/);
  });
});
