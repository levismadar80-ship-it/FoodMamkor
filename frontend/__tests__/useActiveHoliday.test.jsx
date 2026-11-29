/**
 * MEH-3994: useActiveHoliday — the admin override from /holiday-mode wins when
 * it names a holiday; otherwise (off, missing, failed) the date decides.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";

const getMock = vi.hoisted(() => vi.fn());
const holidayMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { get: getMock } }));
vi.mock("@/lib/holidays", () => ({ getActiveHoliday: holidayMock }));

import useActiveHoliday from "@/lib/use-active-holiday";

const wrapper = ({ children }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
);

beforeEach(() => {
  getMock.mockReset();
  holidayMock.mockReset();
  holidayMock.mockImplementation((key) => ({ key: key || "chanuka" }));
});

describe("useActiveHoliday (MEH-3994)", () => {
  it("an enabled override names the holiday", async () => {
    getMock.mockResolvedValue({ data: { enabled: true, key: "sukkot" } });
    const { result } = renderHook(() => useActiveHoliday(), { wrapper });
    await waitFor(() => expect(result.current?.key).toBe("sukkot"));
  });

  it.each([
    ["override off", () => getMock.mockResolvedValue({ data: { enabled: false, key: "sukkot" } })],
    ["read failed", () => getMock.mockRejectedValue(new Error("down"))],
  ])("%s: the date decides", async (_label, arrange) => {
    arrange();
    const { result } = renderHook(() => useActiveHoliday(), { wrapper });
    await waitFor(() => expect(getMock).toHaveBeenCalled());
    expect(result.current?.key).toBe("chanuka");
  });
});
