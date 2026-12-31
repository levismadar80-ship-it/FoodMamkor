/**
 * MEH-4459 (Sapir 08/12, approved word for word): «ערים מובילות» says how the
 * cities are counted — the signed-in viewer's account city, so the numbers
 * are lower than the views — behind an info button next to the title.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import InsightsPage from "@/app/[locale]/producer/dashboard/insights/page";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: 1, role: "producer" }, loading: false }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
}));

const w = { last_7d: 0, last_30d: 0, total: 0 };
const A = he.dashboard.producer.analytics;

describe("insights: how top cities are counted (MEH-4459)", () => {
  it("the title carries a named info button that reveals the approved text", async () => {
    api.get.mockImplementation((url) => {
      if (url === "/producers/me/analytics")
        return Promise.resolve({
          data: {
            profile_views: w, search_appearances: w, whatsapp_clicks: w, contact_clicks: w,
            follower_count: 0, new_followers_this_week: 0, average_rating: 0, total_reviews: 0,
            views_by_day: [], top_cities: [{ city: "חיפה", count: 4 }],
          },
        });
      if (url === "/producers/me") return Promise.resolve({ data: { id: 1, status: "approved", slug: "m" } });
      return Promise.resolve({ data: [] });
    });
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <InsightsPage />
      </NextIntlClientProvider>,
    );
    const title = await screen.findByRole("heading", { name: new RegExp(A.top_cities_title) });
    // ui/HelpMark stands beside the heading; its name ends with what it explains.
    const trigger = title.parentElement.querySelector(`button[aria-label$="${A.top_cities_tooltip_title}"]`);
    expect(trigger).not.toBeNull();
    fireEvent.click(trigger);
    expect(await screen.findByText(A.top_cities_tooltip)).toBeVisible();
    expect(A.windowed.profile_views_tooltip).toContain("כניסות שלכם כשאתם מחוברים, של צוות מהמקור ושל תוכנות אוטומטיות לא נספרות.");
  });
});
