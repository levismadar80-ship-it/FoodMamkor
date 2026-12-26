/**
 * Cloudinary bandwidth (03/12/2026): the «מה קורה» hero band is ~150px tall
 * on a phone, yet it downloaded the w_1920 photo (292KB measured). Renders
 * HubShell and checks the phone gets a phone-sized file and only the md+
 * class points at the wide one.
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: (ns) => (k) => (ns ? `${ns}.${k}` : k) }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ prefetch() {} }),
  Link: ({ children, href, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/use-hub-nav-gate", () => ({
  useHubNavGate: () => false,
  useHubNavGateState: () => ({ visible: false, settled: true }),
}));

import HubShell from "@/components/HubShell";

function heroLayer(props = {}) {
  const { container } = render(<HubShell active="events" eyebrow="e" title="t" subtitle="s" {...props} />);
  const el = container.querySelector(".kenburns-right");
  if (!el) throw new Error("hero image layer not found");
  return el;
}

describe("HubShell hero image per width", () => {
  it("gives the phone a w_900 file and md+ the w_1920 one", () => {
    const el = heroLayer();
    // MEH-4190: the phone width is ≤ 1200, so it is served from our R2 copy
    // (img.mehamakor.co.il/<crop>/w<width>/…); the 2400px source also has a
    // w1920 copy, so the wide one comes from R2 as well.
    expect(el.style.getPropertyValue("--hub-hero-phone")).toMatch(/^url\("https:\/\/img\.mehamakor\.co\.il\/16x9\/w1200\//);
    expect(el.style.getPropertyValue("--hub-hero-wide")).toMatch(/^url\("https:\/\/img\.mehamakor\.co\.il\/16x9\/w1920\/v1797960818\/site\/business-meshek-24-grove\.jpg"\)$/);
    expect(el.className).toContain("bg-[image:var(--hub-hero-phone)]");
    expect(el.className).toContain("md:bg-[image:var(--hub-hero-wide)]");
    // No inline background-image: it would beat both classes and load one file everywhere.
    expect(el.style.backgroundImage).toBe("");
  });

  it("uses a caller's image at every width", () => {
    const el = heroLayer({ image: "https://example.test/x.jpg" });
    expect(el.style.getPropertyValue("--hub-hero-phone")).toBe('url("https://example.test/x.jpg")');
    expect(el.style.getPropertyValue("--hub-hero-wide")).toBe('url("https://example.test/x.jpg")');
  });
});
