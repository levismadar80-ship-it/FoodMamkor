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
const { HomeHero } = await import("@/app/[locale]/home/HomeHero");

/** The @media conditions the hero layer's real classes compile to, with the repo's Tailwind config. */
async function compiledMediaOfHeroLayer() {
  render(<HomeHero onSubmit={() => {}} onNearMe={() => {}} />);
  const html = `<div class="${screen.getByTestId("hero-image-layer").className}"></div>`;
  const { css } = await postcss([
    tailwind({ ...twConfig, content: [{ raw: html }], corePlugins: { preflight: false } }),
  ]).process("@tailwind utilities;", { from: undefined });
  const media = [];
  postcss.parse(css).walkAtRules("media", (rule) => {
    if (rule.toString().includes("--hero-phone")) media.push(rule.params);
  });
  return media;
}

/** [url, density] pairs of the CSS image-set and of the srcset. */
const cssPairs = [...HERO_IMAGE_SET_PHONE.matchAll(/url\("([^"]+)"\)\s+([\d.]+)x/g)].map((m) => [m[1], m[2]]);
const srcsetPairs = HERO_PHONE_SRCSET.split(", ").map((c) => {
  const [u, d] = c.split(" ");
  return [u, d.replace(/x$/, "")];
});

beforeEach(() => preload.mockClear());

describe("MEH-4519 — the hero photo is preloaded with the URLs its CSS picks", () => {
  it("the preload srcset is the CSS image-set, candidate for candidate", () => {
    expect(cssPairs).toHaveLength(4);
    expect(srcsetPairs).toEqual(cssPairs);
  });

  it("/he: the phone set below 639px, w_1920 from 639px, both high priority", () => {
    preloadHeroImage("he");
    expect(preload.mock.calls).toEqual([
      [cssPairs[0][0], { as: "image", fetchPriority: "high", imageSrcSet: HERO_PHONE_SRCSET, media: HERO_PHONE_MEDIA }],
      [HERO_IMAGE, { as: "image", fetchPriority: "high", media: HERO_WIDE_MEDIA }],
    ]);
    // The two media queries split the widths with no gap and no overlap.
    expect(HERO_WIDE_MEDIA).toBe(`not all and ${HERO_PHONE_MEDIA}`);
  });

  it("the phone preload's media is exactly where the hero layer's CSS switches to the phone set", async () => {
    expect(await compiledMediaOfHeroLayer()).toEqual([HERO_PHONE_MEDIA]);
  });

  it("/en: one w_1920 preload at every width (its band has no phone set)", () => {
    preloadHeroImage("en");
    expect(preload.mock.calls).toEqual([[HERO_IMAGE, { as: "image", fetchPriority: "high" }]]);
  });
});
