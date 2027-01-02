import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { runFlagsScript } from "./helpers/run-flags-script";
import { STAYS_ON_THE_DEVICE } from "@/lib/browser-storage";

const { locale, replace } = vi.hoisted(() => ({ locale: { current: "he" }, replace: vi.fn() }));
vi.mock("next-intl", () => ({ useLocale: () => locale.current, useTranslations: () => (/** @type {string} */ k) => k }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ replace }), usePathname: () => "/producers" }));

import LanguageOffer from "@/components/LanguageOffer";

const device = (/** @type {string[]} */ ...languages) => {
  vi.spyOn(window.navigator, "languages", "get").mockReturnValue(languages);
  runFlagsScript();
  return document.documentElement.getAttribute("data-offer-language");
};

beforeEach(() => {
  locale.current = "he";
  replace.mockClear();
  localStorage.clear();
  document.documentElement.removeAttribute("data-offer-language");
});
afterEach(() => vi.restoreAllMocks());

describe("the line that offers the page in the reader's language (MEH-4821)", () => {
  it.each([
    [["en-US", "en"], "en"],
    [["fr-FR"], "en"],
    [["he-IL", "en-US"], "he"],
    [["iw"], "he"],
    // reads both: no line on either language's pages
    [["en-US", "he-IL"], null],
  ])("a device in %j is offered %s", (languages, offered) => {
    expect(device(...languages)).toBe(offered);
  });

  it("speaks the reader's language, and keeps her on the same page", () => {
    window.history.replaceState(null, "", "/producers?city=haifa");
    render(<LanguageOffer />);
    const line = screen.getByTestId("language-offer");
    expect(line).toHaveAttribute("lang", "en");
    expect(line).toHaveAttribute("dir", "ltr");
    fireEvent.click(screen.getByRole("button", { name: "View this page in English" }));
    expect(replace).toHaveBeenCalledWith("/producers?city=haifa", { locale: "en" });
  });

  it("offers the way back on an English page", () => {
    locale.current = "en";
    render(<LanguageOffer />);
    expect(screen.getByTestId("language-offer")).toHaveAttribute("dir", "rtl");
    expect(screen.getByRole("button", { name: "לצפייה בעמוד בעברית" })).toBeInTheDocument();
  });

  it("closed once, it stays closed on this device, after a sign-out too", () => {
    expect(device("en-US")).toBe("en");
    render(<LanguageOffer />);
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(document.documentElement).not.toHaveAttribute("data-offer-language");
    expect(device("en-US")).toBeNull();
    expect(STAYS_ON_THE_DEVICE).toContain("meh_language_offer");
  });

  it("is hidden until the script in <head> says otherwise", () => {
    const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    expect(css).toMatch(/\[data-language-offer\] \{\s*display: none;/);
    expect(css).toMatch(/html\[data-offer-language="en"\] \[data-language-offer="en"\]/);
    expect(css).toMatch(/html\[data-offer-language="he"\] \[data-language-offer="he"\]/);
  });
});
