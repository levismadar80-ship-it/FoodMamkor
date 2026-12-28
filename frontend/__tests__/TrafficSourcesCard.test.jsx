import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import TrafficSourcesCard from "@/components/producer/TrafficSourcesCard";

// MEH-4609 — «מאיפה הגיעו אליכם». States: no key (older payload, hidden),
// zero rows (empty line), one row, many rows across the three groups. The
// period picks the window; «הכל» falls back to 30 days and says so.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k) => `${ns}.${k}`,
  useLocale: () => "he",
}));
vi.mock("@/components/InfoTooltip", () => ({ default: () => null }));

const many = {
  last_7d: [{ key: "google", count: 3 }],
  last_30d: [
    { key: "search", count: 12 },
    { key: "share", count: 4 },
    { key: "google", count: 9 },
    { key: "ai", count: 2 },
    { key: "direct", count: 5 },
    { key: "from_the_future", count: 1 },
  ],
};

describe("TrafficSourcesCard", () => {
  it("renders nothing on a payload without the key", () => {
    const { container } = render(<TrafficSourcesCard sources={undefined} period="last_30d" />);
    expect(container.innerHTML).toBe("");
  });

  it("shows the empty line when no visit came", () => {
    render(<TrafficSourcesCard sources={{ last_7d: [], last_30d: [] }} period="last_30d" />);
    expect(screen.getByTestId("insights-traffic-sources-empty")).toBeTruthy();
  });

  it("one source: one group, one row, the 7-day window", () => {
    render(<TrafficSourcesCard sources={many} period="last_7d" />);
    expect(screen.getByTestId("insights-traffic-row-google").textContent).toContain("3");
    expect(screen.queryByTestId("insights-traffic-group-site")).toBeNull();
    expect(screen.getByTestId("insights-traffic-sources-window").textContent).toBe("dashboard.producer.analytics.kpi.window_7d");
  });

  it("many sources: three groups in order, an unknown key skipped", () => {
    render(<TrafficSourcesCard sources={many} period="last_30d" />);
    const groups = screen.getAllByTestId(/^insights-traffic-group-/).map((g) => g.dataset.testid);
    expect(groups).toEqual([
      "insights-traffic-group-site",
      "insights-traffic-group-owner",
      "insights-traffic-group-outside",
    ]);
    expect(screen.getByTestId("insights-traffic-row-ai").textContent).toContain("2");
    expect(screen.queryByTestId("insights-traffic-row-from_the_future")).toBeNull();
  });

  it("the all-time period shows 30 days and says so", () => {
    render(<TrafficSourcesCard sources={many} period="total" />);
    expect(screen.getByTestId("insights-traffic-sources-window").textContent).toContain("window_30d");
    expect(screen.getByTestId("insights-traffic-row-search").textContent).toContain("12");
  });
});
