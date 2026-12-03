import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import he from "@/messages/he.json";
import AvailabilityStillRight from "@/components/dashboard/AvailabilityStillRight";

// MEH-2697 — «הזמינות עדיין נכונה?» on the dashboard. Cells: fresh stamp
// (nothing shown) · stale stamp (asked) · never confirmed (asked) · confirm →
// thanks + onConfirmed with the server's time · confirm fails → toast, the
// question stays.

const apiMock = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ showToast: { error: toastError } }));
vi.mock("next-intl", () => ({
  useTranslations: (scope) => (key) =>
    `${scope}.${key}`.split(".").reduce((o, k) => o?.[k], he) ?? key,
}));

const NOW = new Date("2026-12-03T10:00:00Z");
const daysAgo = (n) => new Date(NOW.getTime() - n * 24 * 3600 * 1000).toISOString();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  apiMock.post.mockReset();
  toastError.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("AvailabilityStillRight (MEH-2697)", () => {
  it("fresh confirmation (3 days): nothing to ask", () => {
    render(<AvailabilityStillRight confirmedAt={daysAgo(3)} />);
    expect(screen.queryByTestId("availability-still-right")).toBeNull();
  });

  it("stale confirmation (14 days): asks", () => {
    render(<AvailabilityStillRight confirmedAt={daysAgo(14)} />);
    expect(screen.getByText("הזמינות עדיין נכונה?")).toBeTruthy();
    expect(screen.getByTestId("availability-still-right-confirm").textContent).toContain("עדיין נכון");
  });

  it("a vacation that already ended by itself: not asked (the switch is the fix)", () => {
    render(<AvailabilityStillRight confirmedAt={null} state="on_vacation" vacationUntil="2026-12-01" />);
    expect(screen.queryByTestId("availability-still-right")).toBeNull();
  });

  it("a vacation still running: asked", () => {
    render(<AvailabilityStillRight confirmedAt={null} state="on_vacation" vacationUntil="2026-12-10" />);
    expect(screen.getByTestId("availability-still-right")).toBeTruthy();
  });

  it("never confirmed: asks", () => {
    render(<AvailabilityStillRight confirmedAt={null} />);
    expect(screen.getByTestId("availability-still-right")).toBeTruthy();
  });

  it("confirm: thanks and hands the server's time to the page", async () => {
    apiMock.post.mockResolvedValue({ data: { availability_confirmed_at: "2026-12-03T10:00:01+00:00" } });
    const onConfirmed = vi.fn();
    render(<AvailabilityStillRight confirmedAt={null} onConfirmed={onConfirmed} />);
    fireEvent.click(screen.getByTestId("availability-still-right-confirm"));
    await waitFor(() => expect(screen.getByTestId("availability-still-right-thanks").textContent).toBe("תודה, עודכן."));
    expect(apiMock.post).toHaveBeenCalledWith("/producers/me/availability-confirm");
    expect(onConfirmed).toHaveBeenCalledWith("2026-12-03T10:00:01+00:00");
  });

  it("confirm fails: an error toast, the question stays", async () => {
    apiMock.post.mockRejectedValue(new Error("boom"));
    const onConfirmed = vi.fn();
    render(<AvailabilityStillRight confirmedAt={null} onConfirmed={onConfirmed} />);
    fireEvent.click(screen.getByTestId("availability-still-right-confirm"));
    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("availability-still-right")).toBeTruthy();
    expect(onConfirmed).not.toHaveBeenCalled();
  });
});
