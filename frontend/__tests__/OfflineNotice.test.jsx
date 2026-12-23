/**
 * MEH-4467 — a link tapped with no internet keeps the reader on her page and
 * says why. Silent while she only reads, and when a page we hold opens. What
 * the browser does with a held move: e2e/flows/85-link-with-no-internet.spec.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn() } }));
import OfflineNotice from "@/components/OfflineNotice";
import { navigationStarted, navigationSettled, pendingTarget } from "@/lib/nav-progress";
import { showToast } from "@/lib/toast";

const OFFLINE = he.error.mapper.offline;
const ui = () => (
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
    <OfflineNotice />
  </NextIntlClientProvider>
);

/** The browser's `navigate` event for a link the router handed over. */
function browserMove(over = {}) {
  const event = Object.assign(new Event("navigate", { cancelable: true }), {
    navigationType: "push",
    formData: null,
    downloadRequest: null,
    destination: { url: `${window.location.origin}/about`, sameDocument: false },
    ...over,
  });
  act(() => {
    window.navigation.dispatchEvent(event);
    vi.advanceTimersByTime(0);
  });
  return event;
}

let online;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  vi.stubGlobal("navigation", new EventTarget());
  navigationSettled();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a link tapped with no internet", () => {
  it("keeps the page and says there is no internet", () => {
    render(ui());
    act(() => navigationStarted("/about", "push"));
    expect(browserMove().defaultPrevented).toBe(true);
    expect(showToast.error).toHaveBeenCalledExactlyOnceWith(OFFLINE, { duration: 5000 });
    expect(pendingTarget()).toBeNull();
  });

  it("answers a second tap, which the router does not hand to the browser", () => {
    render(ui());
    act(() => navigationStarted("/about", "push"));
    act(() => vi.advanceTimersByTime(400));
    expect(showToast.error).toHaveBeenCalledTimes(1);
    expect(pendingTarget()).toBeNull();
  });

  it("says nothing when a page we hold opens at once", () => {
    render(ui());
    act(() => navigationStarted("/about", "push"));
    act(() => navigationSettled()); // it arrived
    act(() => vi.advanceTimersByTime(5000));
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it.each([
    ["Back", { navigationType: "traverse" }],
    ["a reload", { navigationType: "reload" }],
    ["a move inside the page", { destination: { url: `${window.location.origin}/#a`, sameDocument: true } }],
    ["another site", { destination: { url: "https://wa.me/972500000000", sameDocument: false } }],
    ["a form post", { formData: new FormData() }],
    ["a download", { downloadRequest: "file.pdf" }],
  ])("leaves %s to the browser", (_name, over) => {
    render(ui());
    expect(browserMove(over).defaultPrevented).toBe(false);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it("does nothing while online", () => {
    online.mockReturnValue(true);
    render(ui());
    act(() => navigationStarted("/about", "push"));
    expect(browserMove().defaultPrevented).toBe(false);
    act(() => vi.advanceTimersByTime(5000));
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it("stays out of the way in a browser without the Navigation API", () => {
    vi.unstubAllGlobals();
    render(ui());
    act(() => navigationStarted("/about", "push"));
    act(() => vi.advanceTimersByTime(5000));
    expect(showToast.error).not.toHaveBeenCalled();
  });
});
