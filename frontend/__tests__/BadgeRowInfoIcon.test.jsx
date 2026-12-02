import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

// MEH-4171: on the business page every badge that opens an explanation shows
// a trailing ⓘ, so a phone visitor (no hover) sees it can be tapped. Cards
// (surface="card") stay without it.
vi.mock("@/lib/use-badge-copy", async () => (await import("./helpers/he-badge-copy")).badgeCopyMock);
vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

import BadgeRow from "@/components/BadgeRow";

const MANY = { grass_fed: true, days_since_created: 3, is_recommended: true, verification_tier: "verified" };
const icons = (c) => c.querySelectorAll('[data-testid^="badge-info-icon-"]');

describe("BadgeRow ⓘ signifier (MEH-4171)", () => {
  it("business page, many badges: each pill and the «מאומת» chip carry their own ⓘ inside the button", () => {
    const { container } = render(<BadgeRow producer={MANY} />);
    const keys = [...container.querySelectorAll("[data-badge]")].map((b) => b.dataset.badge);
    expect(keys).toContain("verified");
    for (const key of keys) {
      const icon = container.querySelector(`[data-testid="badge-info-icon-${key}"]`);
      expect(icon, key).not.toBeNull();
      expect(icon.closest("button").dataset.badge, key).toBe(key);
    }
    expect(icons(container).length).toBe(keys.length);
  });

  it("business page, one badge: one ⓘ", () => {
    const { container } = render(<BadgeRow producer={{ grass_fed: true }} />);
    expect(icons(container).length).toBe(1);
  });

  it("no badges: no ⓘ", () => {
    const { container } = render(<BadgeRow producer={{}} />);
    expect(icons(container).length).toBe(0);
  });

  it("card surface: no ⓘ on any badge or the seal", () => {
    const { container } = render(<BadgeRow producer={MANY} surface="card" />);
    expect(container.querySelectorAll("[data-badge]").length).toBeGreaterThan(0);
    expect(icons(container).length).toBe(0);
  });
});
