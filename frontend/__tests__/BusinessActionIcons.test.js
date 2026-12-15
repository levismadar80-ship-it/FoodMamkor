import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BUSINESS_ACTION_BUTTON, BUSINESS_ACTION_ICON, BUSINESS_ACTION_SIZE } from "@/components/ui/overlay-icon-button";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("public business action icons", () => {
  it("shares a 44px transparent target and glyph scale across save, share and updates", () => {
    expect(BUSINESS_ACTION_BUTTON).toMatch(/\bsize-\[44px\].*\bbg-transparent\b.*\bfocus-ring\b/);
    expect(BUSINESS_ACTION_SIZE).toBe(22);
    expect(BUSINESS_ACTION_ICON).toContain("business-action-ink");
    for (const name of ["ShareButton", "ProducerUpdatesButton"]) {
      const code = read(`../components/${name}.jsx`);
      expect(code).toContain("className={BUSINESS_ACTION_ICON}");
      expect(code).toContain("size={BUSINESS_ACTION_SIZE}");
    }
  });

  it("uses one heart path in both the card and the page", () => {
    const glyph = read("../components/ui/BusinessHeartGlyph.jsx");
    expect(glyph.match(/<path\b/g)).toHaveLength(1);
    expect(glyph).toContain('stroke="currentColor"');
    expect(read("../components/CardHeart.jsx")).toContain("<BusinessHeartGlyph");
    expect(read("../components/FavoriteButton.jsx")).toContain("<BusinessHeartGlyph");
  });

  it("uses plain green ink and one tile-free contrast shade on photos", () => {
    const gallery = read("../components/ImageGallery.jsx");
    const header = read("../app/[locale]/producer/[id]/components/ProducerHeader.jsx");
    const css = read("../app/globals.css");
    expect(gallery).toContain('data-business-actions="plain"');
    expect(gallery).toContain('data-business-actions="photo"');
    expect(header).toContain('data-business-actions="plain"');
    expect(css).toContain("color: rgb(var(--color-primary))");
    expect(css).toContain('[data-business-photo]::after');
    expect(css).toContain('background: linear-gradient(rgb(0 0 0 / .7)');
    expect(gallery).toContain('data-business-photo=');
    // The card marks its photo through BusinessCardActionSurface
    // (data-card-photo), which the same shade rule in globals.css covers.
    expect(read("../components/ProducerCard.jsx")).toContain("<BusinessCardActionSurface");
    expect(read("../components/ui/BusinessCardMedia.jsx")).toContain("data-card-photo=");
    expect(css).toContain('[data-card-action-surface][data-card-photo] [data-business-card-media]::after');
    expect(css).not.toContain('[data-business-actions="photo"] .business-action::before');
  });
});
