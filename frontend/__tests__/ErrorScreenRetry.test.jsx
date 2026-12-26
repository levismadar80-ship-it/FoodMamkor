/**
 * MEH-4467 — «נסו שוב» on both error screens asks for the page again. `reset`
 * alone sends nothing, so after a download cut mid-way the error came back at
 * every press (25/12). In a browser: e2e/flows/97-page-cut-mid-way.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/sentry-capture", () => ({ captureException: vi.fn() }));

import GlobalError from "@/app/global-error";
import LocaleError from "@/app/[locale]/error";

const { retry } = he.errors.boundary;

describe("«נסו שוב» asks for the page again", () => {
  afterEach(() => vi.unstubAllGlobals());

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
});
