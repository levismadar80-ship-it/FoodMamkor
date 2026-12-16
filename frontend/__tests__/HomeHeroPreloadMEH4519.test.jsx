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
} = await import("@/lib/home-hero-image");
const { R2_IMAGE_HOST } = await import("@/lib/cloudinary");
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

beforeEach(() => preload.mockClear());

describe("MEH-4519 — the hero photo is preloaded with the URLs its CSS picks", () => {
  it("the phone preload srcset is its CSS image-set, candidate for candidate", () => {
    expect(cssPairs).toHaveLength(4);
    expect(srcsetPairsOf(HERO_PHONE_SRCSET)).toEqual(cssPairs);
  });

  it("/he: the 16:9 phone set up to 639px, w_1920 above, both high priority", () => {
    preloadHeroImage("he");
    expect(preload.mock.calls).toEqual([
      [cssPairs[0][0], { as: "image", fetchPriority: "high", imageSrcSet: HERO_PHONE_SRCSET, media: HERO_PHONE_MEDIA }],
      [HERO_IMAGE, { as: "image", fetchPriority: "high", media: HERO_WIDE_MEDIA }],
    ]);
    // The two media queries split the widths with no gap and no overlap.
    expect(HERO_WIDE_MEDIA).toBe(`not all and ${HERO_PHONE_MEDIA}`);
  });

  it("each preload's media is exactly where the hero layer's CSS switches set", async () => {
    expect(await compiledMediaOfHeroLayer()).toEqual([["--hero-phone", HERO_PHONE_MEDIA]]);
  });

  // MEH-4190 (14/12): every hero candidate, on every width, is our R2 copy. The
  // ≤420px 4:3 Cloudinary chain (MEH-4519 item 2) cost free-plan credits on
  // every visit from most phones.
  it("no hero URL the page can load is on Cloudinary", () => {
    render(<HomeHero onSubmit={() => {}} onNearMe={() => {}} />);
    const layer = screen.getByTestId("hero-image-layer");
    const vars = [...layer.style].filter((p) => p.startsWith("--hero-"));
    expect(vars.sort()).toEqual(["--hero-bg", "--hero-phone"]);
    preloadHeroImage("he");
    preloadHeroImage("en");
    const urls = [
      ...vars.flatMap((v) => [...layer.style.getPropertyValue(v).matchAll(/url\("?([^")]+)"?\)/g)].map((m) => m[1])),
      ...preload.mock.calls.flatMap(([u, o]) => [u, ...(o.imageSrcSet ? srcsetPairsOf(o.imageSrcSet).map((p) => p[0]) : [])]),
    ];
    expect(urls.length).toBeGreaterThanOrEqual(8);
    for (const u of urls) expect(u.startsWith(`${R2_IMAGE_HOST}/16x9/`), u).toBe(true);
  });

  it("/en: one w_1920 preload at every width (its band has no phone set)", () => {
    preloadHeroImage("en");
    expect(preload.mock.calls).toEqual([[HERO_IMAGE, { as: "image", fetchPriority: "high" }]]);
  });
});
