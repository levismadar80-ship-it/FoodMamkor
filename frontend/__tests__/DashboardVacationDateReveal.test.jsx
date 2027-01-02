/**
 * MEH-999: vacation return-date reveal + client-side guard.
 *
 * Renders the full dashboard page (whole-component convention from
 * DashboardActivityPulse.test.jsx) and drives the availability card.
 * MEH-2759: the four radios became one «בהפסקה» switch, and MEH-4467 the
 *   «יציאה להפסקה» button; the reveal-then-
 * confirm behaviour below is unchanged.
 *
 * Locked behavior under test:
 *   - selecting "on_vacation" reveals the return-date field BEFORE any POST
 *     (breaks the chicken-and-egg where the field was gated on the server
 *     already carrying state === "on_vacation").
 *   - confirming vacation with an empty date is blocked client-side: no
 *     POST to /producers/me/availability-state, inline error shown (no 422
 *     round-trip). This is the new assertion the AC requires.
 *   - confirming vacation WITH a date POSTs { state, vacation_until }.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { pickDate, dateValue } from "./helpers/pick-date";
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
  t.rich = (key, parts) => [key, ...Object.values(parts ?? {}).map((f, i) => <span key={i}>{f()}</span>)];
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

// Expose the post spy + a mutable dashboard payload (so one test can boot the
// producer already on vacation). vi.hoisted so the api mock factory can close
// over both despite vi.mock hoisting.
const { postSpy, dashboardRef } = vi.hoisted(() => ({
  postSpy: vi.fn(() => Promise.resolve({})),
  dashboardRef: { current: null },
}));

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn((url) => {
      if (url === "/producers/me/dashboard") {
        return Promise.resolve({ data: dashboardRef.current });
      }
      // analytics + /producers/me → null (KPI hero + completeness stay unmounted).
      return Promise.resolve({ data: null });
    }),
    post: postSpy,
    put: vi.fn(() => Promise.resolve({})),
  },
}));

const availabilityPost = () =>
  postSpy.mock.calls.filter((c) => c[0] === "/producers/me/availability-state");

describe("Dashboard vacation date reveal (MEH-999)", () => {
  beforeEach(() => {
    postSpy.mockClear();
    mockPush.mockClear();
    dashboardRef.current = {
      producer: {
        id: 1,
        name: "עסק לדוגמה",
        status: "approved",
        availability_state: "accepting_orders",
      },
    };
  });

  it("selecting vacation reveals the return-date field before any POST", async () => {
    render(<ProducerDashboardPage />);
    // Field is hidden until vacation is selected (server state is accepting_orders).
    await screen.findByRole("button", { name: /availability\.pause/ });
    expect(screen.queryByLabelText(/vacation_return_label/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /availability\.pause/ }));

    // Now the date field is reachable, and no POST has fired yet.
    expect(screen.getByLabelText(/vacation_return_label/)).toBeInTheDocument();
    expect(availabilityPost()).toHaveLength(0);
  });

  it("confirming vacation WITHOUT a date is blocked client-side (no POST, inline error)", async () => {
    render(<ProducerDashboardPage />);
    await screen.findByRole("button", { name: /availability\.pause/ });
    fireEvent.click(screen.getByRole("button", { name: /availability\.pause/ }));

    // Confirm with the date still empty.
    fireEvent.click(screen.getByRole("button", { name: /vacation_confirm/ }));

    // No 422 round-trip: the availability POST never fired.
    expect(availabilityPost()).toHaveLength(0);
    // Inline error surfaced.
    expect(screen.getByRole("alert")).toHaveTextContent(/vacation_date_required/);
  });

  it("confirming vacation WITH a date POSTs { state, vacation_until }", async () => {
    render(<ProducerDashboardPage />);
    await screen.findByRole("button", { name: /availability\.pause/ });
    fireEvent.click(screen.getByRole("button", { name: /availability\.pause/ }));

    pickDate(screen.getByLabelText(/vacation_return_label/), "2099-01-01");
    fireEvent.click(screen.getByRole("button", { name: /vacation_confirm/ }));

    expect(availabilityPost()).toHaveLength(1);
    expect(availabilityPost()[0][1]).toEqual({
      state: "on_vacation",
      vacation_until: "2099-01-01",
    });
  });

  it("producer already on_vacation on load: field visible without selecting; confirm POSTs the edited date", async () => {
    // Boot straight into on_vacation with an existing return date — vacationSelected
    // stays false, but the saved server state must render the mini-form immediately.
    dashboardRef.current = {
      producer: {
        id: 1,
        name: "עסק לדוגמה",
        status: "approved",
        availability_state: "on_vacation",
        vacation_until: "2099-01-01",
      },
    };
    render(<ProducerDashboardPage />);

    // Field is present on first paint — no switch click needed.
    const input = await screen.findByLabelText(/vacation_return_label/);
    expect(dateValue(input)).toBe("2099-01-01");

    // Edit the date and confirm → POST carries the updated value.
    pickDate(input, "2099-02-02");
    fireEvent.click(screen.getByRole("button", { name: /vacation_confirm/ }));

    expect(availabilityPost()).toHaveLength(1);
    expect(availabilityPost()[0][1]).toEqual({
      state: "on_vacation",
      vacation_until: "2099-02-02",
    });
  });

  // MEH-4571: a pause without a return date is «סגור זמנית».
  it("ticking «no return date yet» POSTs a dateless pause { state } only", async () => {
    render(<ProducerDashboardPage />);
    // MEH-4467: «יציאה להפסקה» is a named button now, not a switch.
    fireEvent.click(await screen.findByRole("button", { name: /availability\.pause/ }));

    const noDate = screen.getByRole("checkbox", { name: /no_return_date/ });
    expect(noDate).not.toBeChecked();
    fireEvent.click(noDate);
    // The date field is disabled while the box is ticked.
    expect(screen.getByLabelText(/vacation_return_label/)).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /vacation_confirm/ }));

    expect(availabilityPost()).toHaveLength(1);
    expect(availabilityPost()[0][1]).toEqual({ state: "on_vacation" });
  });

  it("ticking the box clears a date already typed", async () => {
    render(<ProducerDashboardPage />);
    // MEH-4467: «יציאה להפסקה» is a named button now, not a switch.
    fireEvent.click(await screen.findByRole("button", { name: /availability\.pause/ }));
    pickDate(screen.getByLabelText(/vacation_return_label/), "2099-01-01");
    fireEvent.click(screen.getByRole("checkbox", { name: /no_return_date/ }));
    expect(dateValue(screen.getByLabelText(/vacation_return_label/))).toBe("");
  });

  it("a business saved as «סגור זמנית» loads with the box ticked", async () => {
    dashboardRef.current = {
      producer: {
        id: 1,
        name: "עסק לדוגמה",
        status: "approved",
        availability_state: "on_vacation",
        vacation_until: null,
      },
    };
    render(<ProducerDashboardPage />);
    const noDate = await screen.findByRole("checkbox", { name: /no_return_date/ });
    expect(noDate).toBeChecked();
  });

  // MEH-4467: the status line follows what was just saved, without a reload.
  it("after saving a dated pause the status line shows the return date", async () => {
    render(<ProducerDashboardPage />);
    fireEvent.click(await screen.findByRole("button", { name: /availability\.pause/ }));
    pickDate(screen.getByLabelText(/vacation_return_label/), "2099-01-01");
    fireEvent.click(screen.getByRole("button", { name: /vacation_confirm/ }));
    await waitFor(() =>
      expect(screen.getByTestId("availability-status")).toHaveTextContent(/availability\.returning.*2099/),
    );
    expect(screen.getByTestId("availability-status")).toHaveTextContent(/2099/);
  });

  it("after saving a dateless pause the status line says there is no return date", async () => {
    render(<ProducerDashboardPage />);
    fireEvent.click(await screen.findByRole("button", { name: /availability\.pause/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /no_return_date/ }));
    fireEvent.click(screen.getByRole("button", { name: /vacation_confirm/ }));
    await waitFor(() =>
      expect(screen.getByTestId("availability-status")).toHaveTextContent(/no_return_date/),
    );
    expect(screen.getByTestId("availability-status")).not.toHaveTextContent(/vacation_return_label/);
  });

  it("«ביטול» drops the typed date and puts focus back on «יציאה להפסקה»", async () => {
    render(<ProducerDashboardPage />);
    fireEvent.click(await screen.findByRole("button", { name: /availability\.pause/ }));
    const input = screen.getByLabelText(/vacation_return_label/);
    expect(input).toHaveFocus();
    pickDate(input, "2099-01-01");
    fireEvent.click(screen.getByTestId("availability-pause-cancel"));
    const pause = screen.getByRole("button", { name: /availability\.pause/ });
    expect(pause).toHaveFocus();
    fireEvent.click(pause);
    expect(dateValue(screen.getByLabelText(/vacation_return_label/))).toBe("");
  });
});
