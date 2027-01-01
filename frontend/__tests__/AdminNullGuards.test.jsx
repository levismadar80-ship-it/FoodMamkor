/**
 * MEH-147: Regression tests — admin pages must not crash when the API
 * returns null/undefined for optional array fields, and must show an
 * empty state instead of a blank section.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
// Up here and not inside a test: the first load of a page's code is slow on a
// loaded machine, and it counted against that test's 5 seconds.
import AdminDashboard from "@/app/[locale]/admin/page";
import { AdminDashboardProvider } from "@/app/[locale]/admin/dashboard-data";
import AdminAnalyticsPage from "@/app/[locale]/admin/analytics/page";
import AdminContentPage from "@/app/[locale]/admin/content/page";

// ── Shared icon mock ────────────────────────────────────────────────────────
vi.mock("@phosphor-icons/react", () => ({
  Bread: (p) => <span {...p} />,
  CalendarBlank: (p) => <span {...p} />,
  ChatCircleSlash: (p) => <span {...p} />,
  CheckCircle: (p) => <span {...p} />,
  CookingPot: (p) => <span {...p} />,
  Cow: (p) => <span {...p} />,
  EnvelopeSimple: (p) => <span {...p} />,
  Heart: (p) => <span {...p} />,
  HourglassSimple: (p) => <span {...p} />,
  Leaf: (p) => <span {...p} />,
  Package: (p) => <span {...p} />,
  Seal: (p) => <span {...p} />,
  Sparkle: (p) => <span {...p} />,
  Star: (p) => <span {...p} />,
  Storefront: (p) => <span {...p} />,
  Table: (p) => <span {...p} />,
  Tag: (p) => <span {...p} />,
  TextAa: (p) => <span {...p} />,
  Ticket: (p) => <span {...p} />,
  Trash: (p) => <span {...p} />,
  Truck: (p) => <span {...p} />,
  Users: (p) => <span {...p} />,
  Quotes: (p) => <span {...p} />,
  VideoCamera: (p) => <span {...p} />,
  Warning: (p) => <span {...p} />,
}));

// MEH-475 PR-A1: admin/page now reads useTranslations() from next-intl.
// Identity mock — tests assert on null-guard behavior, not copy.
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => (key, values = {}) => {
    if (values && Object.keys(values).length > 0) {
      let s = key;
      for (const [k, v] of Object.entries(values)) s = s.replaceAll(`{${k}}`, v);
      return s;
    }
    return key;
  },
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: "a1", role: "admin" }, loading: false }) }));

// ── API mock ─────────────────────────────────────────────────────────────────
const apiResponseRef = { current: { data: null } };
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(() => Promise.resolve(apiResponseRef.current)),
    post: vi.fn(() => Promise.resolve({})),
    put: vi.fn(() => Promise.resolve({})),
    delete: vi.fn(() => Promise.resolve({})),
  },
}));

// ── Helpers ──────────────────────────────────────────────────────────────────
const minDashboard = (overrides = {}) => ({
  stats: {
    total_producers: 10,
    pending_producers: 0,
    total_users: 50,
    open_reports: 0,
    new_users_this_week: 3,
    new_producers_this_week: 1,
    total_events: 2,
    total_experiences: 1,
  },
  monthly_producers: [],
  pending_producers: null,   // ← null — the old code would crash here
  recent_activity: null,     // ← null
  daily_active_users: [],
  top_cities: [],
  server_health: null,
  ...overrides,
});

const minAnalytics = (overrides = {}) => ({
  monthly: [],
  by_category: [],
  by_city: null,        // ← null
  top_producers: null,  // ← null
  map_points: null,     // ← null
  ...overrides,
});

// ── AdminDashboard (admin/page.js) ───────────────────────────────────────────
describe("AdminDashboard — null array guards (MEH-147)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("renders without crash when pending_producers and recent_activity are null", async () => {
    apiResponseRef.current = { data: minDashboard() };
    render(<AdminDashboardProvider><AdminDashboard /></AdminDashboardProvider>);
    // MEH-729: admin/page migrated to next-intl (MEH-475); the identity mock
    // above renders the i18n *key*, so assert on keys, not the Hebrew literals.
    expect(await screen.findByText("dashboard.title")).toBeInTheDocument();
    // MEH-2359: the approvals answer here is not a list, so the home says the
    // list could not be read (MEH-2096), never that nothing waits.
    expect(await screen.findByTestId("admin-home-pending-unknown")).toBeInTheDocument();
    expect(screen.queryByText("empty_title")).not.toBeInTheDocument();
  });
});

// ── AdminAnalyticsPage (admin/analytics/page.js) ────────────────────────────
describe("AdminAnalyticsPage — null array guards (MEH-147)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("renders without crash when by_city, top_producers, and map_points are null", async () => {
    apiResponseRef.current = { data: minAnalytics() };
    render(<AdminAnalyticsPage />);
    expect(await screen.findByText("analytics.title")).toBeInTheDocument();
    // The two remaining null-array cards render the empty state (MEH-729: identity
    // mock → key; top_cities/top_producers share analytics.no_data_display).
    const emptyMsgs = screen.getAllByText("analytics.no_data_display");
    expect(emptyMsgs.length).toBeGreaterThanOrEqual(2);
  });

  // 31/12: on a phone the labels are drawn larger, and the zero line ran through them.
  it("the growth chart keeps its month labels clear of the zero line", async () => {
    const row = (month) => ({ month, producers: 0, users: 2 });
    apiResponseRef.current = { data: minAnalytics({ monthly: [row("2026-11"), row("2026-12")] }) };
    const { container } = render(<AdminAnalyticsPage />);
    expect(await screen.findByText("analytics.title")).toBeInTheDocument();
    const svg = container.innerHTML.match(/<svg[\s\S]*?<\/svg>/g).find((drawing) => drawing.includes("<text"));
    // Every y of the drawn lines; the lowest is the zero line.
    const drawn = [...svg.matchAll(/<path d="([^"]*)"/g)].flatMap(([, line]) =>
      [...line.matchAll(/[ML]\s*[\d.]+[ ,]+([\d.]+)/g)].map((m) => Number(m[1])));
    expect(drawn.length).toBeGreaterThan(0);
    const labels = [...svg.matchAll(/<text[^>]* y="([\d.]+)"/g)].map((m) => Number(m[1]));
    const zero = Math.max(...drawn);
    const height = Number(svg.match(/viewBox="0 0 [\d.]+ ([\d.]+)"/)[1]);
    const LARGEST_LABEL = 20; // text-xl
    expect(labels).toHaveLength(2);
    for (const y of labels) {
      expect(y - zero).toBeGreaterThan(LARGEST_LABEL);
      expect(y).toBeLessThan(height);
    }
  });

  // Refs MEH-2109 (20/12): «פיזור גיאוגרפי» listed lat/lng pairs and was removed.
  it("shows no geographic card, even when map_points has rows", async () => {
    apiResponseRef.current = {
      data: minAnalytics({ map_points: [{ id: "1", name: "משק דוד", lat: 32.1, lng: 34.9 }] }),
    };
    render(<AdminAnalyticsPage />);
    expect(await screen.findByText("analytics.title")).toBeInTheDocument();
    expect(screen.queryByText("analytics.geographic")).toBeNull();
    expect(screen.queryByText("משק דוד")).toBeNull();
  });

  it("renders top cities list when by_city is a non-empty array", async () => {
    apiResponseRef.current = {
      data: minAnalytics({
        by_city: [{ city: "תל אביב", count: 20 }, { city: "ירושלים", count: 15 }],
        top_producers: [],
        map_points: [],
      }),
    };
    render(<AdminAnalyticsPage />);
    expect(await screen.findByText("תל אביב")).toBeInTheDocument();
    expect(screen.getByText("ירושלים")).toBeInTheDocument();
  });

  // MEH-4098: the page hands search_misses to «חיפושים שלא מצאו כלום».
  it("renders the zero-result searches from search_misses", async () => {
    apiResponseRef.current = {
      data: minAnalytics({ search_misses: [{ query: "שמן זית אשדוד", count: 2, last_at: null }] }),
    };
    render(<AdminAnalyticsPage />);
    expect(await screen.findByText("שמן זית אשדוד")).toBeInTheDocument();
  });
});

// ── AdminContentPage — CategoriesEditor (admin/content/page.js) ─────────────
describe("CategoriesEditor — empty state (MEH-147)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("shows empty state text when category list is empty", async () => {
    apiResponseRef.current = { data: [] };
    render(<AdminContentPage />);
    // MEH-729: content/page migrated to next-intl; identity mock → key.
    expect(await screen.findByText("content.categories.empty")).toBeInTheDocument();
  });

  it("renders category rows when list is non-empty", async () => {
    apiResponseRef.current = {
      data: [{ id: 1, name: "חלב ומוצריו", emoji: "🥛" }],
    };
    render(<AdminContentPage />);
    expect(await screen.findByText("חלב ומוצריו")).toBeInTheDocument();
  });
});
