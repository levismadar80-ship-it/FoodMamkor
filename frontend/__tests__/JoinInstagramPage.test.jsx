/**
 * /join/instagram (MEH-4574): the comparison with Instagram and WhatsApp as a
 * page of its own. Rendered with the real he.json. What must hold: the rows it
 * weighs are fair (no row about a WhatsApp group only), it says when Instagram
 * is enough and what Mehamakor lacks, and it leads to the price and sign-up.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import he from "../messages/he.json";

const { translator } = vi.hoisted(() => ({ translator: { make: null } }));
vi.mock("next-intl", async (importOriginal) => {
  const actual = await importOriginal();
  translator.make = (namespace) => actual.createTranslator({ locale: "he", namespace, messages: he });
  return { ...actual, useTranslations: (ns) => translator.make(ns) };
});
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async ({ namespace }) => translator.make(namespace),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : href.pathname} {...rest}>{children}</a>,
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));

import JoinInstagramPage from "@/app/[locale]/join/instagram/page";
import JoinCompare, { PAGE_ROWS, SHORT_ROWS } from "@/components/join/JoinCompare";

const renderPage = async () => render(await JoinInstagramPage({ params: Promise.resolve({ locale: "he" }) }));

describe("/join/instagram", () => {
  it("shows every row in view, without the row that is true only of a WhatsApp group", async () => {
    await renderPage();
    expect(screen.getAllByTestId("join-compare-row")).toHaveLength(PAGE_ROWS.length);
    expect(PAGE_ROWS).not.toContain("open");
    expect(screen.queryByTestId("join-compare-more")).toBeNull();
    expect(screen.queryByTestId("join-compare-note")).toBeNull();
    expect(screen.queryByTestId("join-compare-full")).toBeNull();
  });

  it("is one table: each column is named once, and every row has its topic and both sides", async () => {
    await renderPage();
    const table = screen.getByRole("table", { name: he.join.compare.heading });
    expect(within(table).getAllByRole("columnheader").map((el) => el.textContent)).toEqual([
      he.join.compare.col_social,
      he.join.compare.col_page,
    ]);
    const rows = within(table).getAllByTestId("join-compare-row");
    const read = rows.map((row) => [
      within(row).getByRole("rowheader").textContent,
      ...within(row).getAllByRole("cell").map((el) => el.textContent),
    ]);
    const copy = new Map(Object.entries(he.join.compare.rows));
    expect(read).toEqual(PAGE_ROWS.map((key) => [copy.get(key).topic, copy.get(key).social, copy.get(key).page]));
  });

  it("says when Instagram is enough and what Mehamakor does not have", async () => {
    await renderPage();
    for (const key of ["enough", "helps", "missing"]) {
      expect(within(screen.getByTestId(`join-instagram-${key}`)).getAllByRole("listitem")).toHaveLength(3);
    }
  });

  it("marks both pictures as a sample business, so nobody takes its name or badge for a real one", async () => {
    await renderPage();
    const tags = screen.getAllByTestId("join-sample-label");
    expect(tags.map((el) => el.textContent)).toEqual([he.join.features.sample_label, he.join.features.sample_label]);
  });

  it("answers the price with its commission and links to the price list and sign-up", async () => {
    await renderPage();
    const cost = screen.getByTestId("join-instagram-cost");
    expect(cost).toHaveTextContent("עמלה");
    // The price answer and the sign-up button share the closing band now, so the price link is named.
    expect(within(cost).getByRole("link", { name: he.pricing.link_full })).toHaveAttribute("href", "/join/pricing");
    expect(screen.getByTestId("join-instagram-cta")).toHaveAttribute("href", "/register/producer");
    expect(screen.getByTestId("join-instagram-hero-cta")).toHaveAttribute("href", "/register/producer");
  });

  it.each([["/join", { rows: SHORT_ROWS, embedded: true }], ["/join/tools", {}]])("the block on %s links here", (_where, props) => {
    render(<JoinCompare {...props} />);
    expect(screen.getByTestId("join-compare-full")).toHaveAttribute("href", "/join/instagram");
  });
});
