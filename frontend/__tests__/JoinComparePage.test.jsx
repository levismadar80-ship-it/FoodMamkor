/**
 * /join/compare (MEH-4574): the comparison with Instagram and WhatsApp as a
 * page of its own, next to the one with the business's own site. Rendered with
 * the real he.json. What must hold: both comparisons are in the HTML and one is
 * in view, the other side wins some topics, and it leads to price and sign-up.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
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

import JoinComparePage from "@/app/[locale]/join/compare/page";
import { latestPriceList } from "@/lib/pricing";
import JoinCompare, { SHORT_ROWS } from "@/components/join/JoinCompare";
import { numberFormat } from "@/lib/intl-cache";

const renderPage = async () => render(await JoinComparePage({ params: Promise.resolve({ locale: "he" }) }));

const copy = he.join.compare_page;
const SIDES = [["social", copy.social, he.join.compare.col_social], ["site", copy.site, copy.col_site]];

describe("/join/compare", () => {
  beforeEach(() => window.history.replaceState(null, "", "/join/compare"));

  it("opens on the no-site comparison, keeps the own-site comparison in the HTML, and switches on a tap", async () => {
    await renderPage();
    expect(screen.getByTestId("join-compare-social")).toBeVisible();
    expect(screen.getByTestId("join-compare-site")).not.toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: copy.tab_site }));
    expect(screen.getByTestId("join-compare-site")).toBeVisible();
    expect(screen.getByTestId("join-compare-social")).not.toBeVisible();
    expect(window.location.hash).toBe("#site");
  });

  it("opens on the own-site comparison from a #site link", async () => {
    window.history.replaceState(null, "", "/join/compare#site");
    await renderPage();
    expect(screen.getByTestId("join-compare-site")).toBeVisible();
    expect(screen.getByRole("tab", { name: copy.tab_site })).toHaveAttribute("aria-selected", "true");
  });

  it.each(SIDES)("%s: every topic shows both sides, and the marks go to both of them", async (side, words, column) => {
    await renderPage();
    const table = within(screen.getByTestId(`join-compare-${side}`)).getByRole("table", { hidden: true });
    expect(within(table).getAllByRole("columnheader", { hidden: true }).map((el) => el.textContent)).toEqual([copy.col_topic, column, copy.col_page]);
    const rows = within(table).getAllByTestId("comparison-row");
    const read = rows.map((row) => [
      within(row).getByRole("rowheader", { hidden: true }).textContent,
      ...within(row).getAllByRole("cell", { hidden: true }).map((el) => el.firstChild.textContent),
    ]);
    expect(read).toEqual(Object.values(words.rows).map((row) => [row.topic, row.other, row.ours]));
    // A page that wins every topic is not believed: the other side takes at least two.
    const wins = rows.map((row) => row.dataset.wins);
    expect(wins.filter((w) => w === "other").length).toBeGreaterThanOrEqual(2);
    // The word «יתרון» stands in the winning cell only.
    rows.forEach((row) => {
      const marked = within(row).getAllByRole("cell", { hidden: true }).map((el) => within(el).queryByTestId("comparison-mark")?.textContent === copy.stronger);
      expect(marked).toEqual([row.dataset.wins === "other", row.dataset.wins === "ours"]);
    });
  });

  it.each(SIDES)("%s: the full table waits behind a tap, and opens", async (side) => {
    await renderPage();
    const row = screen.getByTestId(`join-compare-${side}-table`);
    expect(row).not.toHaveAttribute("open");
    fireEvent.click(within(row).getByText(copy.full_table));
    expect(row).toHaveAttribute("open");
  });

  it("marks every picture of the sample business, so nobody takes it for a real one", async () => {
    await renderPage();
    const tags = screen.getAllByTestId("join-sample-label");
    expect(tags.map((el) => el.textContent)).toEqual(Array(4).fill(he.join.features.sample_label));
  });

  it("says a commission is coming and links to the price list and sign-up", async () => {
    await renderPage();
    const cost = screen.getByTestId("join-compare-page-cost");
    // What a business will be charged by, so the newest price list, not today's.
    const list = latestPriceList();
    expect(cost).toHaveTextContent(`נודיע ${list.noticeDays} יום לפני שמתחילים לגבות`);
    expect(cost).toHaveTextContent(`רק על מה שמעבר ל-${numberFormat("en-US").format(list.thresholdPaidBookingsPerMonth)} ₪`);
    // Paid workshops and events are billed too, so the sentence names sign-ups.
    expect(cost).toHaveTextContent("הזמנות והרשמות בתשלום");
    // The commission is named here; its rates stay in the price list, the one place that prints them.
    expect(cost).toHaveTextContent(copy.cost.fee);
    expect(cost.textContent).not.toMatch(/%/);
    expect(cost.textContent).not.toMatch(/[{}]/);
    // The price answer and the sign-up button share a section, so the price link is named.
    expect(within(cost).getByRole("link", { name: copy.cost.link })).toHaveAttribute("href", "/join/pricing");
    expect(screen.getByTestId("join-compare-page-cta")).toHaveAttribute("href", "/register/producer");
    expect(screen.getByTestId("join-compare-page-hero-cta")).toHaveAttribute("href", "/register/producer");
  });

  it.each([["/join", { rows: SHORT_ROWS, embedded: true }], ["/join/tools", {}]])("the block on %s links here", (_where, props) => {
    render(<JoinCompare {...props} />);
    expect(screen.getByTestId("join-compare-full")).toHaveAttribute("href", "/join/compare");
  });
});
