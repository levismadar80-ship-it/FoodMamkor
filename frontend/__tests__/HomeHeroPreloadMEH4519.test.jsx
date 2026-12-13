/**
 * MEH-4519 (PageSpeed 11/12, «LCP request discovery»): the home hero photo is
 * a CSS background, found only after the stylesheet. The page preloads it with
 * high priority, and the preload must ask for exactly what the CSS will use:
 * a different URL would be a second download of the largest image on the page.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import postcss from "postcss";
import tailwind from "tailwindcss";
import twConfig from "../tailwind.config.js";

vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("@/components/HeroSearch", () => ({ default: () => null }));
vi.mock("@/components/FadeInSection", () => ({ default: ({ children }) => <>{children}</> }));
vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));

const preload = vi.fn();
vi.mock("react-dom", async (orig) => ({ ...(await orig()), preload: (...a) => preload(...a) }));

const {
  preloadHeroImage,
  HERO_IMAGE,
  HERO_IMAGE_SET_PHONE,
  HERO_PHONE_SRCSET,
  HERO_PHONE_MEDIA,
  HERO_WIDE_MEDIA,
  HERO_IMAGE_SET_NARROW,
  HERO_NARROW_SRCSET,
  HERO_NARROW_MEDIA,
  HERO_PHONE_ONLY_MEDIA,
} = await import("@/lib/home-hero-image");
const { HomeHero } = await import("@/app/[locale]/home/HomeHero");

/**
 * The @media rules of the hero layer's real classes, compiled with the repo's
 * Tailwind config, in stylesheet order: [variable, media params].
 */
async function compiledMediaOfHeroLayer() {
  render(<HomeHero onSubmit={() => {}} onNearMe={() => {}} />);
  const html = `<div class="${screen.getByTestId("hero-image-layer").className}"></div>`;
  const { css } = await postcss([
    tailwind({ ...twConfig, content: [{ raw: html }], corePlugins: { preflight: false } }),
  ]).process("@tailwind utilities;", { from: undefined });
  const media = [];
  postcss.parse(css).walkAtRules("media", (rule) => {
    const v = /var\((--hero-[a-z]+)\)/.exec(rule.toString());
    if (v) media.push([v[1], rule.params]);
  });
  return media;
}

/** [url, density] pairs of a CSS image-set and of a srcset. */
const setPairs = (set) => [...set.matchAll(/url\("([^"]+)"\)\s+([\d.]+)x/g)].map((m) => [m[1], m[2]]);
const srcsetPairsOf = (srcset) =>
  srcset.split(", ").map((c) => {
    const [u, d] = c.split(" ");
    return [u, d.replace(/x$/, "")];
  });
const cssPairs = setPairs(HERO_IMAGE_SET_PHONE);
const narrowPairs = setPairs(HERO_IMAGE_SET_NARROW);

beforeEach(() => preload.mockClear());

describe("MEH-4519 — the hero photo is preloaded with the URLs its CSS picks", () => {
  it("each preload srcset is its CSS image-set, candidate for candidate", () => {
    expect(cssPairs).toHaveLength(4);
    expect(srcsetPairsOf(HERO_PHONE_SRCSET)).toEqual(cssPairs);
    expect(narrowPairs).toHaveLength(4);
    expect(srcsetPairsOf(HERO_NARROW_SRCSET)).toEqual(narrowPairs);
  });

  it("/he: 4:3 up to 420px, the 16:9 phone set at 421–639px, w_1920 above, all high priority", () => {
    preloadHeroImage("he");
    expect(preload.mock.calls).toEqual([
      [narrowPairs[0][0], { as: "image", fetchPriority: "high", imageSrcSet: HERO_NARROW_SRCSET, media: HERO_NARROW_MEDIA }],
      [cssPairs[0][0], { as: "image", fetchPriority: "high", imageSrcSet: HERO_PHONE_SRCSET, media: HERO_PHONE_ONLY_MEDIA }],
      [HERO_IMAGE, { as: "image", fetchPriority: "high", media: HERO_WIDE_MEDIA }],
    ]);
    // The three media queries split the widths with no gap and no overlap.
    expect(HERO_WIDE_MEDIA).toBe(`not all and ${HERO_PHONE_MEDIA}`);
    expect(HERO_PHONE_ONLY_MEDIA).toBe(`${HERO_PHONE_MEDIA} and (not ${HERO_NARROW_MEDIA})`);
  });

  it("each preload's media is exactly where the hero layer's CSS switches set, narrow rule last so it wins", async () => {
    expect(await compiledMediaOfHeroLayer()).toEqual([
      ["--hero-phone", HERO_PHONE_MEDIA],
      ["--hero-narrow", HERO_NARROW_MEDIA],
    ]);
  });

  it("the narrow set is the centred 4:3 of the same g_auto 16:9 frame, at least as tall as the 16:9 step it replaces", () => {
    expect(narrowPairs).toHaveLength(4);
    // MEH-4190: the phone set is now served from R2 copies (w1200/w1920), wider
    // than the phone needs, so the bound is the width the phone layer needs per
    // density (MEH-2850/3748 measurement: 828 / 1320 / 1600 / 1920), not the copy.
    const PHONE_NEED_W = [828, 1320, 1600, 1920];
    const tall16 = (i) => Math.floor((PHONE_NEED_W[i] * 9) / 16);
    for (const [i, [u, d]] of narrowPairs.entries()) {
      expect(d).toBe(cssPairs[i][1]);
      // Step 1 is the 16:9 g_auto crop of the other sets; g_auto only there.
      expect(u).toMatch(
        /\/upload\/c_fill,g_auto,ar_16:9\/f_auto,q_auto,c_fill,g_center,ar_4:3,w_\d+\/v\d+\/home\/hero-produce\.jpg$/,
      );
      const w = Number(/ar_4:3,w_(\d+)\//.exec(u)[1]);
      expect(Math.floor((w * 3) / 4)).toBeGreaterThanOrEqual(tall16(i));
    }
  });

  it("the layer carries the narrow set in --hero-narrow, behind a /he-gated 420px class only", () => {
    render(<HomeHero onSubmit={() => {}} onNearMe={() => {}} />);
    const layer = screen.getByTestId("hero-image-layer");
    expect(layer.style.getPropertyValue("--hero-narrow")).toBe(HERO_IMAGE_SET_NARROW);
    const cls = layer.className.split(/\s+/);
    expect(cls).toContain("max-[420px]:[html[lang=he]_&]:[background-image:var(--hero-narrow)]");
    // No ungated narrow class: /en (lang="en") must keep --hero-bg.
    expect(cls).not.toContain("max-[420px]:[background-image:var(--hero-narrow)]");
  });

  it("/en: one w_1920 preload at every width (its band has no phone set)", () => {
    preloadHeroImage("en");
    expect(preload.mock.calls).toEqual([[HERO_IMAGE, { as: "image", fetchPriority: "high" }]]);
  });
});
