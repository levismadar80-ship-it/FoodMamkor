/**
 * MEH-4467 — global-error.js replaces the root layout, so its texts are typed
 * in the file. In every language of the site it must say what error.js says
 * (errors.boundary in messages/<code>.json), and speak the language of the
 * address: until 29/12/2026 a visitor of /en got it in Hebrew, right to left.
 * The «write to us» line is not there: HebrewLiteralRatchet lets the file hold
 * four literals and no more.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { LOCALES, languageOf, localePrefix } from "@/i18n/languages";
import { brandNameFor } from "@/lib/constants";

vi.mock("@/lib/sentry-capture", () => ({ captureException: vi.fn() }));

import GlobalError from "@/app/global-error";

/** @type {import("react-dom/client").Root} */
let root;

// The screen draws <html> itself, so it is mounted on a document of its own.
function open(address) {
  window.history.replaceState(null, "", address);
  const page = document.implementation.createHTMLDocument("");
  root = createRoot(page);
  flushSync(() => root.render(<GlobalError error={new Error("x")} />));
  return page;
}

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  act(() => root.unmount());
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

describe.each(LOCALES)("global-error on a page in «%s»", (locale) => {
  const address = `${localePrefix(locale)}/producers`;

  it("says the same as error.js, in its language and direction", async () => {
    const { errors } = (await import(`../messages/${locale}.json`)).default;
    const { heading, message, retry } = errors.boundary;
    const page = open(address);
    expect(page.querySelector("h1").textContent).toBe(heading);
    expect(page.querySelector("p").textContent).toBe(message);
    expect(page.querySelector("button").textContent).toBe(retry);
    expect(page.querySelector("a").textContent).toBe(errors.not_found.home);
    expect(page.querySelector("a").getAttribute("href")).toBe(localePrefix(locale) || "/");
    expect(page.documentElement.lang).toBe(locale);
    expect(page.documentElement.dir).toBe(languageOf(locale).dir);
    // The tab: the layout that named it is gone.
    expect(page.title).toBe(`${heading} | ${brandNameFor(locale)}`);
  });

  it("draws both ways out in one column, so they share one width", () => {
    const page = open(address);
    const again = page.querySelector("button");
    const back = page.querySelector("a");
    expect(again.parentElement).toBe(back.parentElement);
    expect(again.parentElement.style.display).toMatch(/grid/);
    expect(again.style.lineHeight).toBe(back.style.lineHeight);
    expect(again.style.padding).toBe(back.style.padding);
  });
});
