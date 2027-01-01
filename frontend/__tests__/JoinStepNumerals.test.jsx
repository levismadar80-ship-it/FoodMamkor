import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

/**
 * MEH-2564 — the /join step numbers stay (ordered process) but read as a small
 * green timeline badge in the Hebrew body font, not 5xl gold Latin "01–04".
 */

vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async () => Object.assign((key) => key, { rich: (key) => key }),
}));
// MEH-2824: the closing band is now the shared ClosingCtaBand, which reads its
// «שאלה לפני? כתבו לנו» pair with useTranslations (it renders from server and
// client parents alike). Same key-echo stub as getTranslations above.
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key, useLocale: () => "he" }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
// The real photo has a browser-only Next.js responsive preload. This suite
// checks its page position, not the preload selector.
vi.mock("@/components/EditorialPhoto", () => ({ default: ({ testId }) => <div data-testid={testId} /> }));
vi.mock("@/components/BusinessCtaLink", () => ({ default: ({ children, href, className, "data-testid": id }) => <a href={href} className={className} data-testid={id}>{children}</a> }));
// MEH-2799: the page mounts two client islands; their own suites cover them
// (JoinFeatures.test.jsx, JoinStickyBar.test.jsx). Stubbed here so this file
// stays a test of the server page's structure.
vi.mock("@/components/join/JoinFeatures", () => ({ default: () => <section data-testid="join-features" /> }));
vi.mock("@/components/join/JoinStickyBar", () => ({ default: () => <div data-testid="join-sticky-bar" /> }));
// OwnerLoginLink is the real one: the hero's links are what this file checks.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
// MEH-4619: two async server islands that read the API; their own suite
// (JoinRecentAndDemo.test.jsx) covers them.
vi.mock("@/components/join/RecentBusinesses", () => ({ default: () => <section data-testid="join-recent" /> }));
vi.mock("@/components/join/JoinLiveDemo", () => ({ default: () => <section data-testid="join-live-demo" /> }));
vi.mock("@/components/join/JoinTypeLinks", () => ({ default: () => <nav data-testid="join-type-links" /> }));

import JoinPage from "@/app/[locale]/join/page";
import PRODUCT_SHOTS from "@/lib/product-shots.json";

describe("MEH-2564 · /join step numerals", () => {
  it("renders 1–3 as small brand-green badges in the body font", async () => {
    render(await JoinPage({ params: Promise.resolve({ locale: "he" }) }));
    const nums = screen.getAllByTestId("join-step-numeral");
    expect(nums.map((n) => n.textContent)).toEqual(["1", "2", "3"]);
    for (const n of nums) {
      const cls = n.className.split(/\s+/);
      expect(cls).toContain("text-primary-dark");
      expect(cls).not.toContain("font-english");
      expect(cls).not.toContain("text-accent");
      expect(cls.some((c) => /^text-(3xl|4xl|5xl|6xl)$/.test(c))).toBe(false);
    }
  });
});

/**
 * MEH-2799 — the v2 page structure. Moved here from e2e/flows/manual/join.spec.ts
 * item 8 (the testimonial slot) and extended: the order is SPEC §1, the removed
 * sections stay removed, and the closing band is the one that meets the footer.
 */
describe("MEH-2799 · /join v2 structure", () => {
  const ORDER = [
    "join-hero",
    "join-photo",
    "join-benefits",
    "join-video",
    "join-how",
    "join-prepare", // Sapir 22/12: inside step 1 of «join-how», no card of its own
    "join-faq",
    "join-compare", // Sapir 23/12: the comparison and the draft offer are closed FAQ rows
    "join-draft",
    "join-closing",
    "join-sticky-bar",
  ];

  it("renders the sections in SPEC order", async () => {
    const { container } = render(await JoinPage({ params: Promise.resolve({ locale: "he" }) }));
    const ids = [...container.querySelectorAll("[data-testid]")]
      .map((el) => el.getAttribute("data-testid"))
      .filter((id) => ORDER.includes(id));
    expect(ids).toEqual(ORDER);
  });

  it("shows the registration CTA first and the import opener (site, menu, Wolt, draft) as the secondary link", async () => {
    render(await JoinPage({ params: Promise.resolve({ locale: "he" }) }));
    const hero = within(screen.getByTestId("join-hero"));
    expect(hero.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/register/producer",
      "/register/producer?import=1",
      // MEH-4467: the way in for an owner who already has a page (OwnerLoginLink).
      "/login?redirect=%2Fproducer%2Fdashboard",
    ]);
    // The label comes from the page: the browser has no events messages on /join.
    expect(hero.getByRole("link", { name: "login" })).toHaveAttribute("data-testid", "join-owner-login");
    const link = hero.getByTestId("join-hero-import-cta");
    // Sapir 29/12/2026: a link with an arrow carries no line under its words.
    expect(within(link).getByTestId("join-hero-import-arrow")).toBeInTheDocument();
    expect(within(link).getByText("import_link")).not.toHaveClass("underline");
    expect(link.classList.contains("gap-1")).toBe(true);
    expect(link.classList.contains("underline")).toBe(false);
  });

  it("the testimonial slot and the duplicate introduction card are gone", async () => {
    render(await JoinPage({ params: Promise.resolve({ locale: "he" }) }));
    expect(screen.getByTestId("join-faq")).toBeTruthy(); // control: the page rendered
    expect(screen.queryByTestId("join-testimonial")).toBeNull();
    expect(screen.queryByTestId("join-card")).toBeNull();
    // MEH-4024: the tool list moved to /join/tools.
    expect(screen.queryByTestId("join-features")).toBeNull();
  });

  it("only the closing band meets the footer, and it is the sticky bar's stop marker", async () => {
    const { container } = render(await JoinPage({ params: Promise.resolve({ locale: "he" }) }));
    const meets = container.querySelectorAll("[data-meets-footer]");
    expect(meets).toHaveLength(1);
    expect(meets[0].getAttribute("data-testid")).toBe("join-closing");
    expect(meets[0].hasAttribute("data-join-closing")).toBe(true);
    expect(container.querySelectorAll("[data-join-hero-cta]")).toHaveLength(1);
  });

  it("the FAQ has five questions, the first one the locked cost answer", async () => {
    render(await JoinPage({ params: Promise.resolve({ locale: "he" }) }));
    const items = screen.getAllByTestId("join-faq-item");
    // MEH-2841 (08/11) added q_price and q_updates — 4 → 6; MEH-3869 q_new_site — 7.
    // MEH-4320: q_home and q_branches (working from home, several branches) — 9.
    // 08/12: q_integrations (an existing site or shop) — 10.
    // Sapir 13/12: licence, no time, orders, leaving added; price, updates,
    // home, branches, revenue moved to the full FAQ — 9.
    // Sapir 22/12 («לקצר ולאחד»): licence, no time, new site and Google moved
    // off /join (the full FAQ, the draft card, the compare block) — 5.
    expect(items).toHaveLength(5);
    // getTranslations is mocked to echo the key, so this pins WHICH key renders.
    expect(items[0].textContent).toContain("faq.a_cost");
  });

  // Sapir, 07/11: on /join every answer was open; then, on the accordion, she
  // asked why the first was open — all closed. The site's FAQ pattern
  // (/about/for-businesses/page.js:183) without its open cost question (:66).
  it("the FAQ is an accordion: native <details>, every question closed on load", async () => {
    render(await JoinPage({ params: Promise.resolve({ locale: "he" }) }));
    const items = screen.getAllByTestId("join-faq-item");
    for (const item of items) {
      expect(item.tagName, "each question is a <details>").toBe("DETAILS");
      const summary = item.querySelector("summary");
      expect(summary, "each question is the <summary>").not.toBeNull();
      expect(summary.querySelector("h3")).not.toBeNull(); // the heading outline stays
    }
    // Ten entries since 08/12 (q_integrations) (seven since MEH-3869, six since MEH-2841). Written as an array rather than
    // `.every(...)` on purpose: it pins the COUNT as well as the state, so
    // a dropped question cannot pass as "all closed".
    // Five since 22/12 (Sapir «לקצר ולאחד»).
    expect(items.map((d) => d.open)).toEqual(Array(5).fill(false));
    expect(items[0].querySelector("summary").textContent).toContain("faq.q_cost");
  });

  // Sapir 23/12, from the mockup: shorter on a phone, no sentence removed.
  it("what to prepare, the comparison and the draft offer are closed, with all their text in the page", async () => {
    render(await JoinPage({ params: Promise.resolve({ locale: "he" }) }));
    const texts = {
      "join-prepare": ["prepare.title", "prepare.item_story", "prepare.item_photos", "prepare.item_license"],
      "join-compare-toggle": ["compare.eyebrow", "heading", "rows.seen.page", "rows.prices.page", "rows.orders.page", "note"],
      "join-draft": ["draft.title", "draft.body", "draft.cta_own"],
    };
    for (const [id, keys] of Object.entries(texts)) {
      const row = screen.getByTestId(id);
      expect(row.tagName, id).toBe("DETAILS");
      expect(row, id).not.toHaveAttribute("open");
      for (const key of keys) expect(row.textContent, id).toContain(key);
    }
    expect(screen.getByTestId("join-draft-cta")).toBeInTheDocument();
  });

  // MEH-4024: the signup video left «איך זה עובד»; one page video remains.
  it("the page video waits for a tap, with no browser bar over the picture", async () => {
    const { container } = render(await JoinPage({ params: Promise.resolve({ locale: "he" }) }));
    const videos = container.querySelectorAll("video");
    expect(videos).toHaveLength(1);
    for (const video of videos) {
      expect(video.hasAttribute("controls")).toBe(false);
      expect(video.getAttribute("preload")).toBe("none");
      expect(video.hasAttribute("autoplay")).toBe(false);
      expect(video.getAttribute("src")).toBe(PRODUCT_SHOTS["clip-video-shop"].src);
    }
    expect(screen.getAllByTestId("join-sample-label")).toHaveLength(1);
    // MEH-4467: the label stands above the picture, not on it.
    expect(screen.getByTestId("join-sample-label").parentElement.querySelector("video")).toBeTruthy();
    expect(videos[0].parentElement.contains(screen.getByTestId("join-sample-label"))).toBe(false);
    const play = vi.spyOn(videos[0], "play").mockResolvedValue();
    fireEvent.click(screen.getByTestId("join-video-play"));
    expect(play).toHaveBeenCalledOnce();
    expect(videos[0]).toHaveAttribute("controls");
    expect(screen.queryByTestId("join-video-play")).not.toBeInTheDocument();
  });

  // MEH-4619: the video shows a sample business, so the link under it opens
  // the list of real ones, never one fixed business (a fixed link goes stale).
  it("under the video, one link opens the list of real business pages", async () => {
    render(await JoinPage({ params: Promise.resolve({ locale: "he" }) }));
    const section = within(screen.getByTestId("join-video"));
    const links = section.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/producers"]);
    expect(links[0].textContent).toBe("video.real_pages_link");
    const video = section.getByTestId("join-page-video");
    expect(video.compareDocumentPosition(links[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
