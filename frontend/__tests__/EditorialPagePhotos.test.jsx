import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

/**
 * MEH-2597 — /join and /about/why-local each carry one
 * decorative photo (the 29/10 survey found no image on any of them at any
 * width). The photo is decorative (alt="") and goes through optimizeCloudinary
 * at 16:9 with a capped width. It is lazy on /about/why-local
 * (mid-article). MEH-2233: on /join it is in the first phone screen and was
 * measured as the page's LCP (3.8s on staging 20/11, Pixel 5 slow 4G), so
 * there it loads with the page.
 */

vi.mock("next-intl/server", () => {
  const t = (key) => key;
  t.rich = (key) => key;
  t.raw = () => [];
  return { setRequestLocale: () => {}, getTranslations: async () => t };
});
// MEH-2824: /join's closing band is the shared ClosingCtaBand, which reads its
// contact pair with useTranslations. Same key-echo stub.
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/components/BusinessCtaLink", () => ({ default: ({ children }) => <a>{children}</a> }));
// MEH-2799: /join mounts two client islands with their own suites
// (JoinFeatures.test.jsx, JoinStickyBar.test.jsx); stubbed so this file stays
// about the editorial photo.
vi.mock("@/components/join/JoinFeatures", () => ({ default: () => <section data-testid="join-features" /> }));
vi.mock("@/components/join/JoinStickyBar", () => ({ default: () => <div data-testid="join-sticky-bar" /> }));
vi.mock("@/components/join/OwnerLoginLink", () => ({ default: () => <span data-testid="join-owner-login" /> }));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  default: ({ fill, priority, ...props }) => <img data-priority={String(!!priority)} {...props} />,
}));
// MEH-4619: two async server islands that read the API; their own suite
// (JoinRecentAndDemo.test.jsx) covers them.
vi.mock("@/components/join/RecentBusinesses", () => ({ default: () => <section data-testid="join-recent" /> }));
vi.mock("@/components/join/JoinLiveDemo", () => ({ default: () => <section data-testid="join-live-demo" /> }));
vi.mock("@/components/join/JoinTypeLinks", () => ({ default: () => <nav data-testid="join-type-links" /> }));

import JoinPage from "@/app/[locale]/join/page";
import ForBusinessesPage from "@/app/[locale]/about/for-businesses/page";
import WhyLocalPage from "@/app/[locale]/about/why-local/page";
import PRODUCT_SHOTS from "@/lib/product-shots.json";

const params = { params: Promise.resolve({ locale: "he" }) };

describe.each([
  ["/join", JoinPage, "join-photo", "login/hero-produce-crate.jpg", "true"],
  ["/about/why-local", WhyLocalPage, "why-local-photo", "home/feature-produce.jpg", "false"],
])("MEH-2597 · %s photo", (_, Page, testId, asset, priority) => {
  it(`renders exactly one decorative 16:9 photo, priority=${priority}`, async () => {
    render(await Page(params));
    const boxes = screen.getAllByTestId(testId);
    expect(boxes).toHaveLength(1);
    const img = boxes[0].querySelector("img");
    expect(img.getAttribute("alt")).toBe("");
    expect(img.dataset.priority).toBe(priority);
    expect(img.getAttribute("src")).toContain(asset);
    // MEH-4190: every one of these is a versioned upload of our cloud, so it is
    // served from our R2 copy (16x9/w1200), never from Cloudinary.
    expect(img.getAttribute("src")).toMatch(/^https:\/\/img\.mehamakor\.co\.il\/16x9\/w1200\/v\d+\//);
  });
});

describe("MEH-4467 · /about/for-businesses picture", () => {
  it("shows the demo shop itself, described and marked as a sample", async () => {
    render(await ForBusinessesPage(params));
    const figure = within(screen.getByTestId("for-businesses-photo"));
    const img = figure.getByRole("img", { name: "showcase.shop_alt" });
    expect(img.getAttribute("src")).toBe(PRODUCT_SHOTS["shop-spices-front"].src);
    expect(figure.getByText("features.sample_label").tagName).toBe("FIGCAPTION");
  });
});

describe("MEH-2597 · placement", () => {
  it("/join: the photo comes after the hero CTA, so the CTA stays first", async () => {
    render(await JoinPage(params));
    const hero = screen.getByTestId("join-hero");
    const photo = screen.getByTestId("join-photo");
    expect(hero.compareDocumentPosition(photo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hero.contains(photo)).toBe(false);
  });

  it("/about/for-businesses: the photo sits between the header CTA and the questions", async () => {
    const { container } = render(await ForBusinessesPage(params));
    const header = container.querySelector("header");
    const photo = screen.getByTestId("for-businesses-photo");
    const firstQuestion = container.querySelector("h2");
    expect(header.contains(photo)).toBe(false);
    expect(header.compareDocumentPosition(photo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(photo.compareDocumentPosition(firstQuestion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("/about/why-local: the photo sits inside the second reason, mid-article", async () => {
    render(await WhyLocalPage(params));
    const sections = screen.getByTestId("why-local-article").querySelectorAll("section");
    // Mid-article: there must be reasons after the one carrying the photo.
    expect(sections.length).toBeGreaterThan(2);
    expect(sections[1].querySelector('[data-testid="why-local-photo"]')).not.toBeNull();
  });
});
