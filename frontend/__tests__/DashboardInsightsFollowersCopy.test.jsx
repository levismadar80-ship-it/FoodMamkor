/**
 * MEH-2884 item 9 — the copy fallback (no share sheet). Split from
 * DashboardInsightsFollowersShare.test.jsx: one click per file (see there).
 * MEH-2884 — dashboard placement audit items 6 + 9.
 * (6) /producer/dashboard/followers is a redirect to insights; the insights
 *     «שמרו במועדפים» card carries the count AND the share action.
 * (9) «שתפו את העמוד» SHARES the public link (share sheet, else copy) — it
 *     used to be a link that navigated to the page.
 *
 * ONE click per file, in the LAST test. Measured 10/11: on this page, after a
 * click, any later waitFor / findBy in the same worker never settles and the
 * file hangs — each click test passes alone, two hang; two renders without a
 * click pass. The same hang MEH-2876 quarantined; the copy path therefore
 * lives in DashboardInsightsFollowersCopy.test.jsx. No waitFor is needed
 * after the click: shareOrCopy calls navigator.share / clipboard.writeText
 * synchronously inside it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Heart } from "@phosphor-icons/react";
import he from "../messages/he.json";
import api from "@/lib/api";
import { SITE_URL } from "@/lib/env";
import InsightsPage from "@/app/[locale]/producer/dashboard/insights/page";

const { redirectSpy } = vi.hoisted(() => ({ redirectSpy: vi.fn() }));

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: 1, role: "producer" }, loading: false }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  redirect: redirectSpy,
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));

const zero = { last_7d: 0, last_30d: 0, total: 0 };
const analytics = (follower_count) => ({
  profile_views: zero,
  search_appearances: zero,
  whatsapp_clicks: zero,
  contact_clicks: zero,
  follower_count,
  new_followers_this_week: 0,
  average_rating: 0,
  total_reviews: 0,
  views_by_day: [],
  top_cities: [],
});

function mockApi(profile, followers) {
  api.get.mockImplementation((url) => {
    if (url === "/producers/me/analytics") return Promise.resolve({ data: analytics(followers) });
    if (url === "/producers/me") return Promise.resolve({ data: profile });
    return Promise.resolve({ data: [] });
  });
}

const renderPage = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <InsightsPage />
    </NextIntlClientProvider>,
  );

const APPROVED = { id: 1, status: "approved", slug: "arugot-noam" };
const SHARE_URL = `${SITE_URL}/p/${APPROVED.slug}`;
let shareSpy;

beforeEach(() => {
  vi.clearAllMocks();
  shareSpy = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, "share", { value: shareSpy, configurable: true });
});
afterEach(() => {
  delete navigator.share;
});

describe("insights followers card, no share sheet (MEH-2884 item 9)", () => {
  // Sapir 30/12: a leaf stood beside «שמרו אתכם במועדפים».
  it("the number saved to favourites has a heart", async () => {
    mockApi(APPROVED, 12);
    renderPage();
    const card = await screen.findByTestId("insights-audience");
    const { container } = render(<Heart />);
    expect(card.querySelector("svg").innerHTML).toBe(container.querySelector("svg").innerHTML);
  });

  it("the tap copies /p/{slug} instead", async () => {
    delete navigator.share;
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    mockApi(APPROVED, 0);
    renderPage();
    const button = await screen.findByTestId("followers-share");
    fireEvent.click(button);
    expect(writeText).toHaveBeenCalledWith(SHARE_URL);
  });
});
