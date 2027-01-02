/**
 * MEH-2884 (dashboard placement audit item 7) put an always-on rescue card on
 * the dashboard home; MEH-3767 took it off. Live bags are now a row of «מה
 * מחכה לך» (OwnerAttentionCard.test.jsx), the tool stays in «כלים». So in
 * every cell — pilot on/off, approved/pending, organizer — no card on home.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import ProducerDashboardPage from "@/app/[locale]/producer/dashboard/page";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("@/lib/auth-context", () => {
  const user = { id: 1, name: "דנה", role: "producer" };
  return {
    useAuth: () => ({ user, loading: false }),
  };
});

vi.mock("next-intl", () => {
  const t = (key) => key;
  t.rich = (key) => key;
  return {
    useLocale: () => "he",
    useTranslations: () => t,
  };
});

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  ...(await importOriginal()), // an icon the screen gains later is the real one
  CheckCircle: (p) => <span {...p} />, // StepMark
  Circle: (p) => <span {...p} />, // StepMark
  ArrowLeft: (p) => <span {...p} />,
  DotsThreeVertical: (p) => <span {...p} />, // MEH-4463: the ⋮ menu on customer questions
  ChatText: (p) => <span {...p} />,
  CaretLeft: (p) => <span {...p} />, // MEH-3745: completeness link rows
  PencilSimple: (p) => <span {...p} />,
  Warning: (p) => <span {...p} />,
  Leaf: (p) => <span {...p} />,
  Check: (p) => <span {...p} />,
  ArrowRight: (p) => <span {...p} />,
  X: (p) => <span {...p} />,
  Sparkle: (p) => <span {...p} />,
  WhatsappLogo: (p) => <span {...p} />,
  Eye: (p) => <span {...p} />,
  EnvelopeSimple: (p) => <span {...p} />,
  ShoppingBag: (p) => <span {...p} />, ShoppingCartSimple: (p) => <span {...p} />,
  LockSimple: (p) => <span {...p} />,
  PaperPlaneTilt: (p) => <span {...p} />,
  MagnifyingGlass: (p) => <span {...p} />,
  CaretDown: (p) => <span {...p} />,
}));
vi.mock("@/components/InfoTooltip", () => ({ default: () => null }));
vi.mock("@/components/PhoneVerifyCard", () => ({ default: () => null }));
vi.mock("@/components/ui/Input", () => ({ default: () => null }));
vi.mock("@/lib/holidays", () => ({ getUpcomingHoliday: () => null }));
// MEH-1687 D: the holiday hint renders HolidayIcon (Phosphor names this file's icon mock lacks).
vi.mock("@/components/HolidayIcon", () => ({ default: () => null }));

// Mutable analytics payload — each test sets it before render (vi.hoisted so
// the api mock factory can close over it despite vi.mock hoisting).
const { analyticsRef, statusRef, kindRef, completeRef } = vi.hoisted(() => ({
  analyticsRef: { current: null },
  statusRef: { current: "approved" },
  kindRef: { current: "producer" },
  completeRef: { current: true },
}));

// Completeness is driven per test (the fixture profile has no images etc.).
vi.mock("@/lib/producer-completeness", async (orig) => {
  const real = await orig();
  return {
    ...real,
    producerCompleteness: (p) =>
      completeRef.current ? { missing: [], priority: "green" } : real.producerCompleteness(p),
  };
});

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn((url) => {
      if (url === "/producers/me/dashboard") {
        return Promise.resolve({
          data: {
            producer: {
              id: 1,
              name: "עסק לדוגמה",
              status: statusRef.current,
              availability_state: "accepting_orders",
            },
          },
        });
      }
      if (url === "/producers/me/analytics") {
        return Promise.resolve({ data: analyticsRef.current });
      }
      if (url === "/producers/me") {
        // The slug lives on the profile, never on /me/dashboard (MEH-2880).
        return Promise.resolve({
          data: { id: 1, slug: "arugot-noam", status: statusRef.current, kind: kindRef.current, images: [], categories: [], locations: [] },
        });
      }
      // /producers/me → null profile: the completeness card stays unmounted;
      // the pulse doesn't depend on it.
      return Promise.resolve({ data: null });
    }),
    post: vi.fn(() => Promise.resolve({})),
    put: vi.fn(() => Promise.resolve({})),
  },
}));

// Aggregate shape mirroring producer_me.py:689-705 (only the fields the
// Overview reads).
const analytics = {
  profile_views: { last_7d: 1, last_30d: 1, total: 1 },
  whatsapp_clicks: { last_7d: 0, last_30d: 0, total: 0 },
  contact_clicks: { last_7d: 0, last_30d: 0, total: 0 },
  average_rating: 0,
  total_reviews: 0,
  conversion_rate: 0,
};

describe("no rescue card on the dashboard home (MEH-3767, was MEH-2884 item 7)", () => {
  beforeEach(() => {
    statusRef.current = "approved";
    kindRef.current = "producer";
    completeRef.current = true;
    analyticsRef.current = analytics;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("pilot on, approved: no always-on card on home (MEH-3767)", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    render(<ProducerDashboardPage />);
    await screen.findByTestId("overview-kpi-strip");
    expect(screen.queryByTestId("home-rescue-card")).toBeNull();
    expect(document.querySelector('a[href="/producer/dashboard/rescue"]')).toBeNull();
  });

  it("pilot off: no card", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    render(<ProducerDashboardPage />);
    await screen.findByTestId("overview-kpi-strip");
    expect(screen.queryByTestId("home-rescue-card")).toBeNull();
  });

  it("pilot on, pending business: no card on home (the «כלים» tile still has it)", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    statusRef.current = "pending";
    render(<ProducerDashboardPage />);
    await screen.findByTestId("overview-kpi-strip");
    expect(screen.queryByTestId("home-rescue-card")).toBeNull();
  });

  it("pilot on, organizer: no card", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    kindRef.current = "organizer";
    render(<ProducerDashboardPage />);
    await screen.findByTestId("overview-kpi-strip");
    expect(screen.queryByTestId("home-rescue-card")).toBeNull();
  });
});
