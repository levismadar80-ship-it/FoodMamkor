/**
 * MEH-4467 — «נסו שוב» on both error screens asks for the page again. `reset`
 * alone sends nothing, so after a download cut mid-way the error came back at
 * every press (25/12). In a browser: e2e/flows/97-page-cut-mid-way.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { captureException } from "@/lib/sentry-capture";

vi.mock("@/lib/sentry-capture", () => ({ captureException: vi.fn() }));

import GlobalError from "@/app/global-error";
import LocaleError from "@/app/[locale]/error";

const { retry } = he.errors.boundary;

describe("«נסו שוב» asks for the page again", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("error.js: Next's retry, not reset", () => {
    const again = vi.fn();
    const reset = vi.fn();
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <LocaleError error={new Error("x")} retry={again} reset={reset} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: retry }));
    expect(again).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
  });

  it("global-error.js: a full reload", () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { reload });
    const reset = vi.fn();
    vi.spyOn(console, "error").mockImplementation(() => {}); // <html> inside the test's <div>
    render(<GlobalError error={new Error("x")} reset={reset} />);
    fireEvent.click(screen.getByRole("button", { name: retry }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
  });

  it("global-error.js: the page comes back when the network does, a fault of our own does not reload", () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { reload });
    vi.spyOn(console, "error").mockImplementation(() => {}); // <html> inside the test's <div>
    const { unmount } = render(<GlobalError error={new TypeError("Load failed")} />);
    act(() => window.dispatchEvent(new Event("online")));
    expect(reload).toHaveBeenCalledTimes(1);
    unmount();
    render(<GlobalError error={new TypeError("x is not a function")} />);
    act(() => window.dispatchEvent(new Event("online")));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  const draw = (error, again) =>
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <LocaleError error={error} retry={again} />
      </NextIntlClientProvider>,
    );

  it.each(["Load failed", "Failed to fetch", "network error", "Connection closed."])("«%s»: one try by itself, reported only when it failed too", (message) => {
    vi.useFakeTimers();
    window.history.pushState({}, "", `/${encodeURIComponent(message)}`);
    captureException.mockClear();
    const again = vi.fn();
    const { unmount } = draw(new TypeError(message), again);
    expect(captureException).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(again).toHaveBeenCalledTimes(1);
    unmount();

    draw(new TypeError(message), again); // the try failed: the screen is drawn anew
    expect(captureException).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(30_000));
    expect(again).toHaveBeenCalledTimes(1);
    act(() => window.dispatchEvent(new Event("online")));
    expect(again).toHaveBeenCalledTimes(2);
  });

  it("a fault of our own is reported at once and never retried unasked", () => {
    vi.useFakeTimers();
    window.history.pushState({}, "", "/own-fault");
    for (const error of [new TypeError("x is not a function"), Object.assign(new Error("Load failed"), { digest: "1" })]) {
      captureException.mockClear();
      const again = vi.fn();
      const { unmount } = draw(error, again);
      act(() => vi.advanceTimersByTime(30_000));
      act(() => window.dispatchEvent(new Event("online")));
      expect(again).not.toHaveBeenCalled();
      expect(captureException).toHaveBeenCalledTimes(1);
      unmount();
    }
  });
});
