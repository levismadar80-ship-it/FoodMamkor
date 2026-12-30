import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import he from "@/messages/he.json";
import StaffLeave from "@/components/dashboard/orders/StaffLeave";

// MEH-4242 — a staff member leaves the team on her own. DELETE
// /users/me/staff-membership had no caller anywhere. Cells: dialog closed ·
// open → cancel (no call) · open → confirm (call, refresh, go home) · open →
// confirm fails (error shown, stays on the page).

const apiMock = vi.hoisted(() => ({ delete: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
const refreshUser = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ refreshUser }) }));
const replace = vi.hoisted(() => vi.fn());
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ replace }) }));

vi.mock("next-intl", () => ({
  useTranslations: (scope) => (key, values = {}) => {
    const raw = `${scope}.${key}`.split(".").reduce((o, k) => o?.[k], he) ?? key;
    return String(raw).replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ""));
  },
}));

beforeEach(() => {
  apiMock.delete.mockReset();
  refreshUser.mockReset();
  replace.mockReset();
});

const open = () => {
  render(<StaffLeave name="מאפיית הגליל" />);
  fireEvent.click(screen.getByTestId("staff-leave"));
};

describe("StaffLeave (MEH-4242)", () => {
  it("closed: only the button, no dialog", () => {
    render(<StaffLeave name="מאפיית הגליל" />);
    expect(screen.getByTestId("staff-leave").textContent).toBe("לעזוב את הצוות");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("open: names the business and cancel calls nothing", () => {
    open();
    expect(screen.getByText("לעזוב את הצוות של מאפיית הגליל?")).toBeTruthy();
    fireEvent.click(screen.getByText("ביטול"));
    expect(screen.queryByText("לעזוב את הצוות של מאפיית הגליל?")).toBeNull();
    expect(apiMock.delete).not.toHaveBeenCalled();
  });

  it("confirm: leaves, refreshes the user and goes home", async () => {
    apiMock.delete.mockResolvedValue({ status: 204 });
    open();
    fireEvent.click(screen.getByTestId("staff-leave-confirm"));
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1));
    expect(refreshUser).toHaveBeenCalledWith({ roleChanged: true });
    expect(apiMock.delete).toHaveBeenCalledWith("/users/me/staff-membership");
    expect(replace).toHaveBeenCalledWith("/");
    // home before the refresh, or the dashboard flashes «no access»
    expect(replace.mock.invocationCallOrder[0]).toBeLessThan(refreshUser.mock.invocationCallOrder[0]);
  });

  it("already off the team (404): treated as left, not as an error", async () => {
    apiMock.delete.mockRejectedValue({ response: { status: 404 } });
    open();
    fireEvent.click(screen.getByTestId("staff-leave-confirm"));
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1));
    expect(replace).toHaveBeenCalledWith("/");
    expect(screen.queryByText(he.dashboard.producer.orders.staff_leave_error)).toBeNull();
  });

  it("while the call runs: cancel is disabled, confirm shows busy", () => {
    apiMock.delete.mockReturnValue(new Promise(() => {}));
    open();
    fireEvent.click(screen.getByTestId("staff-leave-confirm"));
    expect(screen.getByText("ביטול").closest("button").disabled).toBe(true);
    expect(screen.getByTestId("staff-leave-confirm").getAttribute("aria-busy")).toBe("true");
  });

  it("confirm fails: error shown, she stays", async () => {
    apiMock.delete.mockRejectedValue({ response: { status: 500 } });
    open();
    fireEvent.click(screen.getByTestId("staff-leave-confirm"));
    expect(await screen.findByText(he.dashboard.producer.orders.staff_leave_error)).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
    expect(refreshUser).not.toHaveBeenCalled();
  });
});
