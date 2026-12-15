import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

import Breadcrumb from "@/components/Breadcrumb";

const ITEMS = [
  { href: "/", label: "בית" },
  { href: "/events", label: "אירועים" },
  { label: "ערב טעימות" },
];

// Sapir 13/12: no «בית › … › page» trail on any width. Sapir 15/12
// (MEH-3080): no «→ חזרה» button either; the browser's Back does that.
describe("Breadcrumb draws nothing: no trail, no back button (13/12, 15/12)", () => {
  afterEach(() => {
    cleanup();
    delete window.navigation;
  });

  it.each([true, false])("a page of the site behind = %s: nothing is drawn", (canGoBack) => {
    Object.defineProperty(window, "navigation", { value: { canGoBack }, configurable: true });
    const { container } = render(<Breadcrumb items={ITEMS} className="mb-4" />);
    expect(container.innerHTML).toBe("");
    expect(screen.queryByTestId("history-back")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
