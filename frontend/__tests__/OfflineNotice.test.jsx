/**
 * MEH-4467 — a link tapped with no internet waits (Next's `useOffline`), and
 * the reader is told why. Silent when nothing waits, and for a cached page
 * that opens at once.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

let pathname = "/";
let offline = false;
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("next/offline", () => ({ useOffline: () => offline }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn() } }));
import OfflineNotice from "@/components/OfflineNotice";
import { navigationStarted, navigationSettled } from "@/lib/nav-progress";
import { showToast } from "@/lib/toast";

const ui = () => (
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
    <OfflineNotice />
  </NextIntlClientProvider>
);
const wait = (ms) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  pathname = "/";
  offline = false;
  window.history.replaceState(null, "", "/");
  navigationSettled();
});
afterEach(() => vi.useRealTimers());

describe("OfflineNotice", () => {
  it("says there is no internet when a tapped link is waiting", () => {
    offline = true;
    render(ui());
    act(() => navigationStarted("/about", "push"));
    wait(400);
    expect(showToast.error).toHaveBeenCalledExactlyOnceWith(he.error.mapper.offline, { duration: 6000 });
  });

  it("says it when the connection drops in the middle of a move", () => {
    const { rerender } = render(ui());
    act(() => navigationStarted("/about", "push"));
    wait(2000);
    expect(showToast.error).not.toHaveBeenCalled();
    offline = true;
    rerender(ui());
    wait(400);
    expect(showToast.error).toHaveBeenCalledTimes(1);
  });

  it("stays silent offline when nothing is waiting", () => {
    offline = true;
    render(ui());
    wait(5000);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it("stays silent when a cached page opens at once", () => {
    offline = true;
    const { rerender } = render(ui());
    act(() => navigationStarted("/about", "push"));
    wait(100);
    pathname = "/about";
    rerender(ui());
    wait(5000);
    expect(showToast.error).not.toHaveBeenCalled();
  });
});
