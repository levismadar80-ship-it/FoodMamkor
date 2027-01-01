/**
 * MEH-2759 (MEH-2757 chunk 2) made the availability card one «בהפסקה»
 * switch; MEH-4467 (Sapir 09/12: a bare switch could be tapped by mistake)
 * made it a status line and one named button. This file pins that button.
 *
 * Cells pinned (state × action):
 *   - accepting_orders → «פתוח להזמנות»; «יציאה להפסקה» reveals the date,
 *     POSTs nothing (MEH-999).
 *   - revealed-but-unsaved → «ביטול» hides the date, POSTs nothing.
 *   - on_vacation saved → «בהפסקה» + the date; «חזרה לקבל הזמנות» POSTs
 *     accepting_orders.
 *   - legacy available_today / full_this_week → open (read-only values).
 *   - not approved → no card (MEH-3079).
 *
 * Scaffolding mirrors __tests__/DashboardVacationDateReveal.test.jsx.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ProducerDashboardPage from "@/app/[locale]/producer/dashboard/page";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));

// One object, as in the app: a new user on every render refetches the page and resets the form.
vi.mock("@/lib/auth-context", () => {
  const auth = { user: { id: 1, name: "דנה", role: "producer" }, loading: false };
  return { useAuth: () => auth };
});

vi.mock("next-intl", () => {
  const t = (key) => key;
  t.rich = (key, parts) => [key, ...Object.values(parts ?? {}).map((f, i) => <span key={i}>{f()}</span>)];
  return { useLocale: () => "he", useTranslations: () => t };
});

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  ...(await importOriginal()), // an icon the screen gains later is the real one
  CalendarBlank: (p) => <span {...p} />,
  ChatText: (p) => <span {...p} />,
  PencilSimple: (p) => <span {...p} />,
  Warning: (p) => <span {...p} />,
  Leaf: (p) => <span {...p} />,
  Check: (p) => <span {...p} />,
  ArrowRight: (p) => <span {...p} />,
  X: (p) => <span {...p} />,
  Sparkle: (p) => <span {...p} />,
  WhatsappLogo: (p) => <span {...p} />,
  Eye: (p) => <span {...p} />,
  MagnifyingGlass: (p) => <span {...p} />,
  CaretLeft: (p) => <span {...p} />,
  CaretDown: (p) => <span {...p} />,
}));
vi.mock("@/components/InfoTooltip", () => ({ default: () => null }));
vi.mock("@/components/PhoneVerifyCard", () => ({ default: () => null }));
vi.mock("@/components/ProfileCompletenessCard", () => ({ default: () => null }));
vi.mock("@/lib/holidays", () => ({ getUpcomingHoliday: () => null }));
// MEH-1687 D: the holiday hint renders HolidayIcon (Phosphor names this file's icon mock lacks).
vi.mock("@/components/HolidayIcon", () => ({ default: () => null }));

const { postSpy, dashboardRef } = vi.hoisted(() => ({
  postSpy: vi.fn(() => Promise.resolve({})),
  dashboardRef: { current: null },
}));

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn((url) =>
      url === "/producers/me/dashboard"
        ? Promise.resolve({ data: dashboardRef.current })
        : Promise.resolve({ data: null }),
    ),
    post: postSpy,
    put: vi.fn(() => Promise.resolve({})),
  },
}));

const availabilityPost = () =>
  postSpy.mock.calls.filter((c) => c[0] === "/producers/me/availability-state");

const actionButton = () => screen.getByTestId("availability-pause-switch");
const status = () => screen.getByTestId("availability-status");
const dateField = () => screen.queryByLabelText(/vacation_return_label/);

const boot = (producer) => {
  dashboardRef.current = {
    producer: { id: 1, name: "עסק לדוגמה", status: "approved", availability_state: "accepting_orders", ...producer },
  };
};

beforeEach(() => {
  postSpy.mockClear();
  mockPush.mockClear();
  boot({});
});

describe("Dashboard availability status + pause button (MEH-4467)", () => {
  it("no switch and no radios: a status line and one button", async () => {
    render(<ProducerDashboardPage />);
    await screen.findByTestId("availability-status");
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(actionButton()).toHaveTextContent("availability.pause");
  });

  it("accepting_orders → «פתוח להזמנות»; «יציאה להפסקה» reveals the date and posts nothing", async () => {
    render(<ProducerDashboardPage />);
    await screen.findByTestId("availability-status");
    expect(status()).toHaveTextContent("availability.options.accepting_orders");
    expect(dateField()).not.toBeInTheDocument();

    fireEvent.click(actionButton());

    expect(dateField()).toBeInTheDocument();
    expect(screen.queryByTestId("availability-pause-switch")).toBeNull();
    expect(availabilityPost()).toHaveLength(0);
  });

  it("revealed but never saved → «ביטול» hides the date and still posts nothing", async () => {
    render(<ProducerDashboardPage />);
    await screen.findByTestId("availability-status");
    fireEvent.click(actionButton());
    fireEvent.click(screen.getByTestId("availability-pause-cancel"));

    expect(dateField()).not.toBeInTheDocument();
    expect(actionButton()).toHaveTextContent("availability.pause");
    expect(availabilityPost()).toHaveLength(0);
  });

  it("saved on_vacation → «בהפסקה» and its date; «חזרה לקבל הזמנות» resumes with accepting_orders", async () => {
    boot({ availability_state: "on_vacation", vacation_until: "2099-01-01" });
    render(<ProducerDashboardPage />);
    await screen.findByTestId("availability-status");
    expect(status()).toHaveTextContent("availability.options.on_vacation");
    expect(status()).toHaveTextContent("2099");
    expect(actionButton()).toHaveTextContent("availability.resume");
    expect(screen.queryByTestId("availability-pause-cancel")).toBeNull();

    fireEvent.click(actionButton());

    expect(availabilityPost()).toHaveLength(1);
    expect(availabilityPost()[0][1]).toEqual({ state: "accepting_orders" });
  });

  it("a second tap on «שמרו» while the save is out sends nothing; after a failed save it sends again", async () => {
    let refuse;
    postSpy.mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject; }));
    render(<ProducerDashboardPage />);
    await screen.findByTestId("availability-status");
    fireEvent.click(actionButton());
    fireEvent.click(screen.getByTestId("availability-no-return-date"));
    const save = () => screen.getByRole("button", { name: "availability.vacation_confirm", hidden: true });

    fireEvent.click(save());
    fireEvent.click(save());
    expect(availabilityPost()).toHaveLength(1);

    refuse(new Error("offline"));
    await waitFor(() => expect(status()).toHaveTextContent("availability.options.accepting_orders"));
    fireEvent.click(save());
    expect(availabilityPost()).toHaveLength(2);
  });

  it.each(["available_today", "full_this_week"])(
    "legacy %s → open, and pausing still works from it",
    async (state) => {
      boot({ availability_state: state });
      render(<ProducerDashboardPage />);
      await screen.findByTestId("availability-status");
      expect(status()).toHaveTextContent("availability.options.accepting_orders");
      fireEvent.click(actionButton());
      expect(dateField()).toBeInTheDocument();
      expect(availabilityPost()).toHaveLength(0);
    },
  );

  // MEH-3079: the card waits for approval; the page still renders and nothing is posted.
  it("not approved → no card, nothing posted", async () => {
    boot({ status: "pending" });
    render(<ProducerDashboardPage />);
    await screen.findByTestId("producer-overview");
    expect(screen.queryByTestId("availability-status")).toBeNull();
    expect(availabilityPost()).toHaveLength(0);
  });
});
