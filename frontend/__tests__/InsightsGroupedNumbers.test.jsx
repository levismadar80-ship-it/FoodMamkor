import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

/**
 * MEH-4467 screen 5 — the four period numbers sit in ONE card, and the
 * followers + rating numbers in another. Every number keeps its tooltip, and
 * nothing around a cell clips (InfoTooltip's bubble is absolute inside the
 * cell, so an overflow-hidden ancestor would cut it off).
 */

const { apiGet } = vi.hoisted(() => ({ apiGet: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get: apiGet } }));
const auth = { user: { role: "producer" }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
const router = { push: vi.fn() };
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => router,
  Link: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));

import InsightsPage from "@/app/[locale]/producer/dashboard/insights/page";

const w = (a, b, c) => ({ last_7d: a, last_30d: b, total: c });
const analytics = {
  profile_views: w(12, 340, 1834),
  search_appearances: w(1, 2, 3),
  whatsapp_clicks: w(4, 5, 6),
  contact_clicks: w(7, 8, 9),
  follower_count: 3,
  new_followers_this_week: 1,
  average_rating: 4.5,
  total_reviews: 2,
  views_by_day: [],
  top_cities: [],
};

beforeEach(() => {
  apiGet.mockImplementation((url) =>
    Promise.resolve({ data: url === "/producers/me" ? { status: "approved", slug: "x" } : analytics }),
  );
});

const clips = (el) => {
  for (let n = el.parentElement; n; n = n.parentElement) {
    if (n.classList?.contains("overflow-hidden")) return true;
  }
  return false;
};

describe("insights numbers grouped into one card (MEH-4467)", () => {
  it("puts the four period numbers in one group, each with its tooltip, and nothing clips them", async () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <InsightsPage />
      </NextIntlClientProvider>,
    );
    const group = await screen.findByTestId("insights-metrics");
    const cells = within(group).getAllByTestId("windowed-card");
    expect(cells).toHaveLength(4);
    for (const cell of cells) {
      expect(within(cell).getAllByRole("button").length).toBeGreaterThanOrEqual(1);
      expect(clips(cell)).toBe(false);
    }
    const audience = screen.getByTestId("insights-audience");
    expect(within(audience).getByText(he.dashboard.producer.analytics.simple_cards.followers_label)).toBeTruthy();
    expect(within(audience).getByText(he.dashboard.producer.analytics.simple_cards.rating_label)).toBeTruthy();
    expect(clips(audience.firstElementChild)).toBe(false);
  });
});
