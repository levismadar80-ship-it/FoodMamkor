/** MEH-4467 (Sapir 23/12): «אודות» opens with three lines; «קראו עוד» shows the rest. */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/FadeInSection", () => ({ default: ({ children }) => <section>{children}</section>, REVEAL_PRESET: {} }));

import AboutSection from "@/app/[locale]/producer/[id]/components/AboutSection";

const LONG = "אנחנו מגדלים ירקות בעמק כבר שלושה דורות. ".repeat(12);
const show = (producer) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <AboutSection producer={{ id: 1, name: "חוות", ...producer }} />
    </NextIntlClientProvider>,
  );
const clamped = () => screen.getByTestId("about-text").className.split(" ").includes("line-clamp-3");

describe("AboutSection", () => {
  it("a short text: whole, with no button", () => {
    show({ description: "דבש מהגליל.", contact_name: "יעל", owner_bio: "כוורנית" });
    expect(clamped()).toBe(false);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("כוורנית")).toBeVisible();
  });

  it("a long text: cut, then whole, then cut again", () => {
    show({ description: LONG });
    expect(clamped()).toBe(true);
    const button = screen.getByRole("button", { name: "קראו עוד" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    expect(clamped()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "הצגת פחות" }));
    expect(clamped()).toBe(true);
  });

  it("long only on a phone's narrow lines: cut and has a button only there", () => {
    show({ description: "אנחנו מגדלים ירקות בעמק כבר שלושה דורות. ".repeat(5) });
    expect(screen.getByTestId("about-text").className).toMatch(/(^| )max-sm:line-clamp-3( |$)/);
    expect(clamped()).toBe(false);
    expect(screen.getByRole("button", { name: "קראו עוד" })).toHaveClass("sm:hidden");
  });

  it("over three lines of 75 characters on a desktop: cut there too", () => {
    show({ description: "אנחנו מגדלים ירקות בעמק כבר שלושה דורות. ".repeat(6) });
    expect(clamped()).toBe(true);
  });

  it("many short lines count as long, not only many letters", () => {
    show({ description: "חלב\nגבינות\nיוגורט\nלאבנה\nחמאה" });
    expect(clamped()).toBe(true);
  });

  it("a long owner story waits for the button, stays in the page, and the owner's name stays in view", () => {
    show({ description: "דבש מהגליל.", contact_name: "יעל", owner_bio: LONG });
    expect(screen.getByText("יעל")).toBeInTheDocument();
    const bio = screen.getByText((_, el) => el.tagName === "P" && el.textContent === LONG.trim());
    expect(bio).toHaveClass("hidden");
    fireEvent.click(screen.getByRole("button", { name: "קראו עוד" }));
    expect(bio).not.toHaveClass("hidden");
  });
});
