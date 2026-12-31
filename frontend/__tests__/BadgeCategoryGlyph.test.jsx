/**
 * MEH-4356 — a badge that names a category shows that category's glyph
 * (Sapir 06/12: «תמיד עדיף לקחת מהקטגוריות»). A badge key that carries a
 * category slug as a word (`in_season_oil` → `oil`) must render exactly the
 * glyph CategoryIcons shows for that category, so the badge and the category
 * chip read as the same thing.
 *
 * Exception: `evidence: "admin-verified"` badges (certificates such as
 * cert_olive_oil_lab) keep the certificate glyph. What they say is «a
 * document was checked», not «this is oil».
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BADGE_CONFIG } from "@/lib/badges";
import { badgeIcon } from "@/lib/chip-icons";
import { CATEGORY_GLYPHS } from "@/components/icons/CategoryIcons";
import { CATEGORY_TAXONOMY } from "@/lib/category-taxonomy";

// outerHTML: the glyph's paths AND its svg attributes (viewBox, fill, stroke),
// minus `class` (badgeIcon adds shrink-0 for the pill layout).
const html = (el) => {
  const svg = render(<span>{el}</span>).container.querySelector("svg");
  if (!svg) return null;
  const copy = svg.cloneNode(true);
  copy.removeAttribute("class");
  return copy.outerHTML;
};
const slugs = new Set(CATEGORY_TAXONOMY.map((c) => c.slug));

// Every badge whose key names a category, with that category. Keys use `_`,
// some slugs use `-` (cooked-to-order), so both sides are compared as
// `-`-joined words: `in_season_cooked_to_order` names `cooked-to-order`.
const words = (s) => `-${s.replace(/_/g, "-")}-`;
const named = Object.values(BADGE_CONFIG).flatMap((b) => {
  const slug = [...slugs].find((sl) => words(b.key).includes(words(sl)));
  return slug ? [{ key: b.key, slug, cert: b.evidence === "admin-verified" }] : [];
});

describe("badge that names a category uses the category glyph (MEH-4356)", () => {
  it("finds the category-naming badges it is meant to hold (control)", () => {
    // in_season_oil, in_season_honey (+ the two olive-oil certificates).
    expect(named.filter((n) => !n.cert).map((n) => n.key).sort()).toEqual(
      expect.arrayContaining(["in_season_honey", "in_season_oil"]),
    );
  });

  for (const { key, slug, cert } of named.filter((n) => !n.cert)) {
    it(`${key} shows the «${slug}» category glyph`, () => {
      const Glyph = CATEGORY_GLYPHS[slug];
      expect(Glyph, `no category glyph for ${slug}`).toBeTruthy();
      expect(html(badgeIcon(key, 12))).toBe(html(<Glyph size={12} />));
    });
  }

  it("certificate badges keep the certificate glyph, not the category one", () => {
    const certs = named.filter((n) => n.cert);
    expect(certs.length).toBeGreaterThan(0);
    for (const { key, slug } of certs) {
      const Glyph = CATEGORY_GLYPHS[slug];
      expect(html(badgeIcon(key, 12)), key).not.toBe(html(<Glyph size={12} />));
    }
  });
});
