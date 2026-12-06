/**
 * MEH-4358 — «מראה: בהיר · כהה · אוטומטי». A pick repaints the page at once
 * (the <html data-theme> attribute the CSS reads) and is remembered
 * (localStorage, read by the pre-paint script on the next load).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import ThemePicker from "@/components/ThemePicker";
import { THEME_KEY } from "@/lib/theme-choice";
import { PREHYDRATION_FLAGS_SCRIPT } from "@/lib/prehydration-flags-inline";
import he from "@/messages/he.json";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns === "appearance" ? he.appearance[key] : key),
}));

const html = document.documentElement;
const radio = (name) => screen.getByRole("radio", { name });
// Every picker is one closed line «מראה: …» until tapped (Sapir 06/12).
const openAll = () =>
  screen.getAllByRole("button", { name: /מראה/ }).forEach((b) => fireEvent.click(b));

beforeEach(() => {
  localStorage.clear();
  html.removeAttribute("data-theme");
  html.setAttribute("dir", "rtl");
});
afterEach(cleanup);

describe("ThemePicker", () => {
  it("offers the three choices under «מראה», light checked by default", () => {
    render(<ThemePicker />);
    openAll();
    const group = screen.getByRole("radiogroup", { name: "מראה" });
    expect(group).toBeTruthy();
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["בהיר", "כהה", "אוטומטי"]);
    expect(radio("בהיר").getAttribute("aria-checked")).toBe("true");
    expect(radio("כהה").getAttribute("aria-checked")).toBe("false");
  });

  it("dark: repaints now and is remembered for the next load", async () => {
    render(<ThemePicker />);
    openAll();
    fireEvent.click(radio("כהה"));
    expect(html.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    // aria-checked follows the attribute (MutationObserver, a microtask later).
    await vi.waitFor(() => expect(radio("כהה").getAttribute("aria-checked")).toBe("true"));
    // The next page load: the pre-paint script reads what the picker wrote.
    html.removeAttribute("data-theme");
    new Function(PREHYDRATION_FLAGS_SCRIPT)();
    expect(html.getAttribute("data-theme")).toBe("dark");
  });

  it("automatic sets system; light clears both the attribute and the key", () => {
    render(<ThemePicker />);
    openAll();
    fireEvent.click(radio("אוטומטי"));
    expect(html.getAttribute("data-theme")).toBe("system");
    expect(localStorage.getItem(THEME_KEY)).toBe("system");
    fireEvent.click(radio("בהיר"));
    expect(html.hasAttribute("data-theme")).toBe(false);
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });

  it("starts from the choice already on the page", () => {
    html.setAttribute("data-theme", "system");
    render(<ThemePicker />);
    openAll();
    expect(radio("אוטומטי").getAttribute("aria-checked")).toBe("true");
    expect(radio("אוטומטי").tabIndex).toBe(0);
    expect(radio("בהיר").tabIndex).toBe(-1);
  });

  it("arrow keys move and select, ArrowLeft goes forward in RTL", () => {
    render(<ThemePicker />);
    openAll();
    act(() => radio("בהיר").focus());
    fireEvent.keyDown(radio("בהיר"), { key: "ArrowLeft" });
    expect(html.getAttribute("data-theme")).toBe("dark");
    expect(document.activeElement).toBe(radio("כהה"));
    fireEvent.keyDown(radio("כהה"), { key: "ArrowRight" });
    expect(html.hasAttribute("data-theme")).toBe(false);
  });
});

describe("ThemePicker cards (account sheet, MEH-4358)", () => {
  const scopes = (name) =>
    [...radio(name).querySelectorAll("[data-theme-preview]")].map((el) =>
      el.getAttribute("data-theme-preview"),
    );

  it("draws each choice as a preview of its own mode; automatic is light under dark", () => {
    render(<ThemePicker />);
    openAll();
    expect(scopes("בהיר")).toEqual(["light"]);
    expect(scopes("כהה")).toEqual(["dark"]);
    expect(scopes("אוטומטי")).toEqual(["light", "dark"]);
  });

  it("a card still picks, and the preview is hidden from screen readers", () => {
    render(<ThemePicker />);
    openAll();
    fireEvent.click(radio("כהה"));
    expect(html.getAttribute("data-theme")).toBe("dark");
    expect(radio("כהה").querySelector(".theme-card-preview").getAttribute("aria-hidden")).toBe("true");
  });
});

describe("ThemePicker closed line (MEH-4358)", () => {
  it("is one closed line until opened, then lists the three choices", async () => {
    render(<ThemePicker />);
    const toggle = screen.getByRole("button", { name: /מראה/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("radio", { name: "כהה" })).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(radio("כהה"));
    expect(html.getAttribute("data-theme")).toBe("dark");
    await vi.waitFor(() => expect(radio("כהה").getAttribute("aria-checked")).toBe("true"));
  });

  it("a pick in one picker shows in every other picker on the page", async () => {
    render(
      <>
        <ThemePicker />
        <ThemePicker />
      </>,
    );
    openAll();
    const [firstDark, secondDark] = screen.getAllByRole("radio", { name: "כהה" });
    fireEvent.click(firstDark);
    await vi.waitFor(() => expect(secondDark.getAttribute("aria-checked")).toBe("true"));
  });
});
