import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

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
  default: ({ headingAs = "h2" }) => {
    const H = headingAs;
    return <section data-testid="join-features"><H>features.heading</H></section>;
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
    expect(screen.getByTestId("join-tools-link").getAttribute("href")).toBe("/join/tools");
    expect(JOIN_TOOLS_PATH).toBe("/join/tools");
  });
});

describe("MEH-4024 · /join/tools", () => {
  it("shows the tool list with its heading as the one h1, a join button and a way back", async () => {
    const { container } = render(await JoinToolsPage({ params: Promise.resolve({ locale: "he" }) }));
    expect(screen.getByTestId("join-features")).toBeTruthy();
    const h1s = container.querySelectorAll("h1");
    expect(h1s).toHaveLength(1);
    expect(h1s[0].textContent).toBe("features.heading");
    expect(screen.getByTestId("join-tools-cta").getAttribute("href")).toBe("/register/producer");
    expect(screen.getByTestId("join-tools-back").getAttribute("href")).toBe("/join");
  });

  // Sapir 22/12 («לקצר ולאחד»): the full comparison and the sample card left /join for here.
  it("shows all six comparison rows and the sample product card", async () => {
    render(await JoinToolsPage({ params: Promise.resolve({ locale: "he" }) }));
    expect(screen.getAllByTestId("join-compare-row")).toHaveLength(6);
    expect(screen.getByTestId("join-live-demo")).toBeTruthy();
  });
});
