import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BUSINESS_ACTION_BUTTON, BUSINESS_ACTION_ICON, BUSINESS_ACTION_SIZE } from "@/components/ui/overlay-icon-button";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("public business action icons", () => {
  it("shares a 44px transparent target and glyph scale across save, share and updates", () => {
    expect(BUSINESS_ACTION_BUTTON).toMatch(/\bsize-11\b.*\bbg-transparent\b.*\bfocus-ring\b/);
    expect(BUSINESS_ACTION_SIZE).toBe(22);
    expect(BUSINESS_ACTION_ICON).toContain("business-action-ink");
    for (const name of ["FavoriteButton", "ShareButton", "ProducerUpdatesButton"]) {
      const code = read(`../components/${name}.jsx`);
      expect(code).toContain("className={BUSINESS_ACTION_ICON}");
      expect(code).toContain("size={BUSINESS_ACTION_SIZE}");
    }
  });

  it("uses the theme ink on the plain surfaces and separate contrast treatment on photos", () => {
    const gallery = read("../components/ImageGallery.jsx");
    const header = read("../app/[locale]/producer/[id]/components/ProducerHeader.jsx");
    const css = read("../app/globals.css");
    expect(gallery).toContain('data-business-actions="plain"');
    expect(gallery).toContain('data-business-actions="photo"');
    expect(header).toContain('data-business-actions="plain"');
    expect(css).toMatch(/\[data-business-actions\] \.business-action\s*\{\s*color: rgb\(var\(--ink-text\)\)/);
    expect(css).toMatch(/\[data-business-actions="photo"\] \.business-action-ink\s*\{\s*filter: drop-shadow/);
  });
});
