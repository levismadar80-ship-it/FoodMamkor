import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen, fireEvent, createEvent } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => (key === "trigger" ? "מה זה?" : key) }));

import HelpMark from "@/components/ui/HelpMark";

// React derives enter/leave from over/out; jsdom drops pointerType from the
// init, so it is set by hand.
function pointer(type, el, pointerType) {
  const event = createEvent[type](el);
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(el, event);
}
const button = () => screen.getByRole("button", { name: "מה זה? מינימום" });

afterEach(() => vi.useRealTimers());

describe("ui/HelpMark inline", () => {
  it("is a named 44px button with a 20px mark, closed at first", () => {
    const { container } = render(<HelpMark label="מינימום" testId="h">הסבר</HelpMark>);
    expect(button()).toHaveClass("min-h-touch", "min-w-touch");
    expect(button()).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("h").innerHTML).toMatch(/^<span aria-hidden="true" class="[^"]*\bh-5 w-5\b[^"]*\bborder-primary\b[^"]*\bfont-bold\b/);
    expect(screen.getByText("הסבר")).not.toBeVisible();
    // The panel has no class while closed: a display class would show it despite `hidden`.
    expect(container.innerHTML).toContain(`<span id="${button().getAttribute("aria-controls")}" hidden="">`);
  });

  it("opens and closes the panel, under the caller's id", () => {
    const { container } = render(<HelpMark label="מינימום" panelId="about">הסבר</HelpMark>);
    fireEvent.click(button());
    const box = screen.getByText("הסבר");
    expect(box).toBeVisible();
    expect(box).toHaveClass("max-w-read", "bg-background-alt");
    expect(button()).toHaveAttribute("aria-controls", "about");
    expect(container.innerHTML).toContain('<span id="about" class="block basis-full">');
    expect(button()).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(button());
    expect(box).not.toBeVisible();
  });
});

describe("ui/HelpMark float", () => {
  const setup = () => render(<HelpMark label="מינימום" panel="float">הסבר</HelpMark>);

  it("opens by tap, describes the button, and closes by a second tap", () => {
    setup();
    expect(screen.queryByRole("tooltip")).toBeNull();
    pointer("pointerOver", button(), "touch");
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(button());
    expect(screen.getByRole("tooltip")).toHaveTextContent("הסבר");
    expect(button()).toHaveAccessibleDescription("הסבר");
    fireEvent.click(button());
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(button()).not.toHaveAttribute("aria-describedby");
  });

  it("closes on Escape and on an outside press", () => {
    setup();
    fireEvent.click(button());
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(button());
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("opens on mouse hover and closes shortly after the mouse leaves", () => {
    vi.useFakeTimers();
    setup();
    pointer("pointerOver", button(), "mouse");
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    pointer("pointerOut", button(), "mouse");
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("a click on a hovered mark holds it open; the next one closes it", () => {
    vi.useFakeTimers();
    setup();
    pointer("pointerOver", button(), "mouse");
    fireEvent.click(button());
    pointer("pointerOut", button(), "mouse");
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.click(button());
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
