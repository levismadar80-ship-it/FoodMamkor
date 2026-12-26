import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import PagePayoffsCard from "@/components/producer/PagePayoffsCard";

// MEH-4617 — hidden with nothing missing; one row per known item with its own
// edit-page link; the site-wide numbers only when both are sent.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns}.${k}${v ? JSON.stringify(v) : ""}`,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    // eslint-disable-next-line design-system/no-html-anchor -- test stand-in for next-intl's Link
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("PagePayoffsCard", () => {
  it("renders nothing when the page is missing nothing (or the payload is junk)", () => {
    expect(render(<PagePayoffsCard payoffs={[]} />).container).toBeEmptyDOMElement();
    expect(render(<PagePayoffsCard payoffs="nope" />).container).toBeEmptyDOMElement();
    expect(render(<PagePayoffsCard />).container).toBeEmptyDOMElement();
  });

  it("one item, no numbers: the item and its link, no rate, no footnote", () => {
    render(<PagePayoffsCard payoffs={[{ key: "owner_photo", with_per_100: null, without_per_100: null }]} />);
    const row = screen.getByTestId("insights-page-payoff-owner_photo");
    expect(within(row).getByRole("link")).toHaveAttribute("href", "/producer/dashboard/edit#owner-story");
    expect(screen.queryByTestId("insights-page-payoff-owner_photo-rate")).toBeNull();
    expect(screen.queryByText(/footnote/)).toBeNull();
  });

  it("many items: unknown keys dropped, numbers shown only where both are present", () => {
    render(
      <PagePayoffsCard
        payoffs={[
          { key: "gallery", with_per_100: 6, without_per_100: 2 },
          { key: "product_photos", with_per_100: 4, without_per_100: null },
          { key: "bogus", with_per_100: 9, without_per_100: 1 },
        ]}
      />,
    );
    expect(screen.getByTestId("insights-page-payoff-gallery-rate").textContent).toContain('"with":6');
    expect(screen.queryByTestId("insights-page-payoff-product_photos-rate")).toBeNull();
    expect(screen.queryByTestId("insights-page-payoff-bogus")).toBeNull();
    expect(screen.getByText(/page_payoffs\.footnote/)).toBeTruthy();
  });

  it("product photos: the count when it is sent, «all» when none has one, the general line without counts", () => {
    const item = (extra) => [{ key: "product_photos", with_per_100: null, without_per_100: null, ...extra }];
    const { rerender } = render(<PagePayoffsCard payoffs={item({ missing_count: 9, total: 20 })} />);
    expect(screen.getByText(/missing_counted\{"scope":"some","missing":9,"total":20\}/)).toBeTruthy();
    rerender(<PagePayoffsCard payoffs={item({ missing_count: 9, total: 9 })} />);
    expect(screen.getByText(/missing_counted\{"scope":"all"/)).toBeTruthy();
    rerender(<PagePayoffsCard payoffs={item({})} />);
    expect(screen.getByText(/product_photos\.missing$/)).toBeTruthy();
  });
});
