import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

import Breadcrumb from "@/components/Breadcrumb";

const ITEMS = [
  { href: "/", label: "בית" },
  { href: "/events", label: "אירועים" },
  { label: "ערב טעימות" },
];

// Sapir 13/12 (staging review, «להוריד מכל הדפים»): no «בית › … › page» trail
// on any width. What is left is the «→ חזרה» row, the same on phone and desktop,
// shown only when a page of the site is behind this one.
describe("Breadcrumb draws no trail, only «→ חזרה» (13/12)", () => {
  const classesOf = (el) => el.className.split(/\s+/);
  const setCameFromSite = (value) => {
    // Navigation API: the first thing HistoryBackLink's read looks at.
    Object.defineProperty(window, "navigation", { value: { canGoBack: value }, configurable: true });
  };
  afterEach(() => {
    cleanup();
    delete window.navigation;
  });

  it("no trail, no crumb links, no breadcrumb landmark", () => {
    setCameFromSite(true);
    render(<Breadcrumb items={ITEMS} />);
    expect(screen.queryByTestId("breadcrumb-nav")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByText("ערב טעימות")).toBeNull();
  });

  it("arrival from a page of the site: one «→ חזרה», on every width", () => {
    setCameFromSite(true);
    render(<Breadcrumb items={ITEMS} />);
    const backs = screen.getAllByTestId("history-back");
    expect(backs).toHaveLength(1);
    expect(classesOf(backs[0])).not.toContain("lg:hidden");
    expect(classesOf(backs[0])).not.toContain("hidden");
  });

  it("the page's own spacing replaces the default gap", () => {
    setCameFromSite(true);
    render(<Breadcrumb items={ITEMS} className="mb-4" />);
    const cls = classesOf(screen.getByTestId("history-back"));
    expect(cls).toContain("mb-4");
    expect(cls).not.toContain("mb-2");
  });

  it("direct arrival (WhatsApp, Google): nothing at all", () => {
    setCameFromSite(false);
    render(<Breadcrumb items={ITEMS} />);
    expect(screen.queryByTestId("history-back")).toBeNull();
  });

  it("phoneBack={false}: a page with its own back control gets nothing from here", () => {
    setCameFromSite(true);
    const { container } = render(<Breadcrumb items={ITEMS} phoneBack={false} />);
    expect(container.innerHTML).toBe("");
  });
});
