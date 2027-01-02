import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

/**
 * MEH-4024 — /join shows three benefits and a link; the full tool list lives
 * on /join/tools, where its heading is the page's one h1.
 */

vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async () => (key) => key,
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/components/BusinessCtaLink", () => ({
  default: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
// JoinFeatures is a client island with its own suite (JoinFeatures.test.jsx);
// the stub echoes the heading level the page asks for.
// The sample product card is an async server island (translations only);
// JoinRecentAndDemo.test.jsx covers it (moved here from /join, 22/12).
vi.mock("@/components/join/JoinLiveDemo", () => ({ default: () => <section data-testid="join-live-demo" /> }));
vi.mock("@/components/join/JoinFeatures", () => ({
  default: ({ headingAs = "h2", after = null }) => {
    const H = headingAs;
    return <section data-testid="join-features"><H>features.heading</H>{after}</section>;
  },
}));

import JoinBenefits, { JOIN_TOOLS_PATH } from "@/components/join/JoinBenefits";
import JoinToolsPage from "@/app/[locale]/join/tools/page";

describe("MEH-4024 · /join benefits", () => {
  it("renders the three benefits in order, each with its title and text", () => {
    render(<JoinBenefits />);
    const items = screen.getAllByTestId("join-benefit");
    expect(items.map((li) => li.querySelector("h3")?.textContent)).toEqual([
      "benefits.found_title",
      "benefits.direct_title",
      "benefits.one_place_title",
    ]);
    expect(items.map((li) => li.querySelector('[data-testid="join-benefit-text"]')?.textContent)).toEqual([
      "benefits.found_text",
      "benefits.direct_text",
      "benefits.one_place_text",
    ]);
  });

  it("opens each benefit with the owner's pain as a question, above its title (MEH-4406)", () => {
    render(<JoinBenefits />);
    const items = screen.getAllByTestId("join-benefit");
    expect(items.map((li) => li.querySelector('[data-testid="join-benefit-pain"]')?.textContent)).toEqual([
      "benefits.found_pain",
      "benefits.direct_pain",
      "benefits.one_place_pain",
    ]);
    for (const li of items) {
      const pain = li.querySelector('[data-testid="join-benefit-pain"]');
      const title = li.querySelector("h3");
      expect(pain.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("links to the full tool list on /join/tools", () => {
    render(<JoinBenefits />);
    const link = screen.getByTestId("join-tools-link");
    expect(link.getAttribute("href")).toBe("/join/tools");
    // MEH-4619 22/12: the label names the two no-signup tools waiting there.
    expect(link.textContent).toBe("tools_link");
    expect(JOIN_TOOLS_PATH).toBe("/join/tools");
  });
});

describe("MEH-4024 · /join/tools", () => {
  it("shows the tool list with its heading as the one h1, a join button and no link back", async () => {
    const { container } = render(await JoinToolsPage({ params: Promise.resolve({ locale: "he" }) }));
    expect(screen.getByTestId("join-features")).toBeTruthy();
    const h1s = container.querySelectorAll("h1");
    expect(h1s).toHaveLength(1);
    expect(h1s[0].textContent).toBe("features.heading");
    expect(screen.getByTestId("join-tools-cta").getAttribute("href")).toBe("/register/producer");
    // Sapir 1/1/2027: no link back to /join at the end of these pages.
    expect(screen.queryAllByRole("link", { hidden: true }).map((link) => link.getAttribute("href"))).not.toContain("/join");
  });

  // Sapir 22/12 («לקצר ולאחד»): the full comparison and the sample card left /join for here.
  it("shows all six comparison rows and the sample product card", async () => {
    render(await JoinToolsPage({ params: Promise.resolve({ locale: "he" }) }));
    expect(screen.getAllByTestId("join-compare-row")).toHaveLength(6);
    expect(screen.getByTestId("join-live-demo")).toBeTruthy();
  });

  // MEH-4619 22/12 (Sapir's pick): the two tools that need no signup have a block of their own; MEH-4467 24/12 put it under the tools.
  it("has the free tools, the presence check and the price calculator, under the list of tools", async () => {
    render(await JoinToolsPage({ params: Promise.resolve({ locale: "he" }) }));
    const block = screen.getByTestId("join-free-tools");
    expect(screen.getByTestId("join-free-tool-check").getAttribute("href")).toBe("/join/check");
    expect(screen.getByTestId("join-free-tool-calc").getAttribute("href")).toBe(
      "/about/for-businesses/guides/product-pricing#pricing-calculator-title",
    );
    expect(screen.getByTestId("join-free-tool-check").textContent).toContain("check_title");
    expect(screen.getByTestId("join-free-tool-calc").textContent).toContain("calc_link");
    expect(screen.getByTestId("join-free-tool-check").textContent).toContain("check_link");
    const h1 = screen.getByRole("heading", { level: 1 });
    // Cold read 22/12: cards above the title read as an ad.
    expect(h1.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(block).queryByRole("heading")).toBeNull();
  });
});
