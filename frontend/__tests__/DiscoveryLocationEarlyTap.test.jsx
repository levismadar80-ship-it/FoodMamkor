// The header hydrates before the route's page registers its area action, so a
// tap on «אזור» in that gap reached `undefined` and did nothing (CI 15/12,
// map-02 «applied delivery stays visible»: the button took focus, no sheet).
// The store now keeps that one request and the page runs it on register.
import { describe, expect, it, vi, afterEach } from "vitest";
import { render } from "@testing-library/react";
import { requestDiscoveryLocation, useMobileDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";

function Page({ route, onLocation, locationLabel, savedCity }) {
  useMobileDiscoveryToolbar({ route, onLocation, locationLabel, savedCity });
  return null;
}

afterEach(() => { vi.useRealTimers(); });

describe("a tap on the area button before the page registers", () => {
  it("opens the page's area sheet once the page registers", () => {
    const open = vi.fn();
    requestDiscoveryLocation("/early-a");
    expect(open).not.toHaveBeenCalled();
    render(<Page route="/early-a" onLocation={open} />);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("runs at once when the page is already there, and is not replayed later", () => {
    const open = vi.fn();
    const { unmount } = render(<Page route="/early-b" onLocation={open} />);
    requestDiscoveryLocation("/early-b");
    expect(open).toHaveBeenCalledTimes(1);
    unmount();
    render(<Page route="/early-b" onLocation={open} />);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("drops a request older than five seconds instead of opening the sheet on a later visit", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
    const open = vi.fn();
    requestDiscoveryLocation("/early-c");
    vi.setSystemTime(new Date("2026-12-15T10:00:06Z"));
    const { unmount } = render(<Page route="/early-c" onLocation={open} />);
    expect(open).not.toHaveBeenCalled();
    unmount();
    render(<Page route="/early-c" onLocation={open} />);
    expect(open).not.toHaveBeenCalled();
  });

  // MEH-3080: the header showed «חיפה?» when she tapped.
  it.each([
    ["applies the offered city", { city: "חיפה" }, "", 1, 0],
    ["opens the sheet when no city is saved", { city: null }, "", 0, 1],
    ["opens the sheet when the link already names a city", { city: "חיפה" }, "עכו", 0, 1],
  ])("%s, once the page knows its offer", (_, saved, locationLabel, picked, opened) => {
    const route = `/early-${picked}${locationLabel}`;
    const open = vi.fn();
    const onPick = vi.fn();
    requestDiscoveryLocation(route);
    const page = (ready) => <Page route={route} onLocation={open} locationLabel={locationLabel} savedCity={{ ...saved, ready, onPick }} />;
    const { rerender } = render(page(false));
    expect([onPick.mock.calls.length, open.mock.calls.length]).toEqual([0, 0]);
    rerender(page(true));
    expect([onPick.mock.calls.length, open.mock.calls.length]).toEqual([picked, opened]);
  });

  it("keeps the request for another route's page out of this one", () => {
    const open = vi.fn();
    requestDiscoveryLocation("/early-d");
    render(<Page route="/early-e" onLocation={open} />);
    expect(open).not.toHaveBeenCalled();
  });
});
