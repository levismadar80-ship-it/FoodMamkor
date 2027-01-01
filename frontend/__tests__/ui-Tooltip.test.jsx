import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Tooltip from "@/components/ui/Tooltip";

// ui/Tooltip toggles a role=tooltip bubble on hover / focus / click.
describe("ui/Tooltip", () => {
  it("renders the trigger children", () => {
    render(
      <Tooltip content="הסבר">
        <span>טריגר</span>
      </Tooltip>,
    );
    expect(screen.getByText("טריגר")).toBeInTheDocument();
  });

  it("starts hidden", () => {
    render(
      <Tooltip content="הסבר">
        <span>טריגר</span>
      </Tooltip>,
    );
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("shows on mouse enter and hides on mouse leave", () => {
    render(
      <Tooltip content="הסבר">
        <span>טריגר</span>
      </Tooltip>,
    );
    const trigger = screen.getByText("טריגר").parentElement;
    fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
    expect(screen.getByRole("tooltip")).toHaveTextContent("הסבר");
    fireEvent.pointerLeave(trigger, { pointerType: "mouse" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("shows on focus and hides on blur (keyboard access)", () => {
    render(
      <Tooltip content="הסבר">
        <span>טריגר</span>
      </Tooltip>,
    );
    const trigger = screen.getByText("טריגר").parentElement;
    fireEvent.focus(trigger);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.blur(trigger);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  // Keyboard reach (WCAG 2.1.1): every consumer passes a plain pill, so the
  // trigger itself must take focus. jsdom's focus() is a no-op on an element
  // that is not focusable, so activeElement discriminates.
  it("the trigger is a Tab stop: focus() lands on it and links the bubble as its description", () => {
    render(
      <Tooltip content="הסבר">
        <span>טריגר</span>
      </Tooltip>,
    );
    const trigger = screen.getByRole("button", { name: "טריגר" });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    fireEvent.focus(trigger); // jsdom's focus() does not reach React's handler
    const bubble = screen.getByRole("tooltip");
    expect(trigger).toHaveAttribute("aria-describedby", bubble.id);
    expect(trigger).toHaveAccessibleDescription("הסבר");
  });

  it("Enter and Space toggle the bubble from the keyboard", () => {
    render(
      <Tooltip content="הסבר">
        <span>טריגר</span>
      </Tooltip>,
    );
    const trigger = screen.getByRole("button", { name: "טריגר" });
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(screen.getByRole("tooltip")).toHaveTextContent("הסבר");
    fireEvent.keyDown(trigger, { key: " " });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: "a" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("toggles on click (touch fallback)", () => {
    render(
      <Tooltip content="הסבר">
        <span>טריגר</span>
      </Tooltip>,
    );
    const trigger = screen.getByText("טריגר").parentElement;
    fireEvent.click(trigger);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  // MEH-4821 (31/12 sweep): a bare click passed while a real tap shut the
  // bubble. These replay the whole sequence a browser fires (as InfoTooltip's
  // MEH-2178 tests do), so they fail against the old onMouseEnter + toggle.
  const tap = (el) => {
    fireEvent.pointerEnter(el, { pointerType: "touch" });
    fireEvent.mouseEnter(el);
    fireEvent.pointerDown(el, { pointerType: "touch" });
    fireEvent.mouseDown(el);
    fireEvent.focus(el);
    fireEvent.click(el);
  };

  it("a finger tap opens the bubble, and a second tap closes it", () => {
    render(
      <Tooltip content="הסבר">
        <span>טריגר</span>
      </Tooltip>,
    );
    const trigger = screen.getByRole("button", { name: "טריגר" });
    tap(trigger);
    expect(screen.getByRole("tooltip")).toHaveTextContent("הסבר");
    fireEvent.click(trigger);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("a mouse that hovers then clicks keeps the bubble open", () => {
    render(
      <Tooltip content="הסבר">
        <span>טריגר</span>
      </Tooltip>,
    );
    const trigger = screen.getByRole("button", { name: "טריגר" });
    fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
    fireEvent.mouseEnter(trigger);
    fireEvent.focus(trigger);
    fireEvent.click(trigger);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
  });

  it("applies the requested position classes", () => {
    render(
      <Tooltip content="הסבר" position="bottom">
        <span>טריגר</span>
      </Tooltip>,
    );
    fireEvent.pointerEnter(screen.getByText("טריגר").parentElement, { pointerType: "mouse" });
    expect(screen.getByRole("tooltip").className).toContain("top-full");
  });

  // MEH-1459: start-anchored bottom variant + responsive width keep the
  // TrustBadge social-proof strip inside the narrow 2-col mobile card.
  it("applies the start-anchored bottom variant and a responsive, wrapping width", () => {
    render(
      <Tooltip content="10+ ביקורות עם דירוג ממוצע 4.5 ומעלה" position="bottom-start">
        <span>טריגר</span>
      </Tooltip>,
    );
    fireEvent.pointerEnter(screen.getByText("טריגר").parentElement, { pointerType: "mouse" });
    const bubble = screen.getByRole("tooltip");
    expect(bubble.className).toContain("top-full");
    expect(bubble.className).toContain("start-0");
    expect(bubble.className).toContain("break-words");
    expect(bubble.className).toContain("max-w-[8.5rem]");
    expect(bubble.className).not.toContain("w-52");
  });

  it("falls back to the top position for an unknown position", () => {
    render(
      <Tooltip content="הסבר" position="diagonal">
        <span>טריגר</span>
      </Tooltip>,
    );
    fireEvent.pointerEnter(screen.getByText("טריגר").parentElement, { pointerType: "mouse" });
    expect(screen.getByRole("tooltip").className).toContain("bottom-full");
  });

  // MEH-1871 — mirrors the ui/Popover contract exactly (separate primitives,
  // MEH-792: same behaviour, no shared abstraction).
  describe("overlay mode — dismiss on scroll (MEH-1871)", () => {
    // Dismissal is triggered by the viewport MOVING, not by a scroll event
    // arriving — see the ui/Popover suite for the measured 150ms-late event.
    const setScroll = (y) => {
      Object.defineProperty(window, "scrollY", { value: y, configurable: true, writable: true });
    };
    afterEach(() => setScroll(0));

    const renderOverlay = () =>
      render(
        <Tooltip content="הסבר" overlay>
          <span>טריגר</span>
        </Tooltip>,
      );

    it("closes when the window scrolls while visible", () => {
      renderOverlay();
      fireEvent.pointerEnter(screen.getByText("טריגר").parentElement, { pointerType: "mouse" });
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      setScroll(240);
      fireEvent.scroll(globalThis);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    });

    it("does NOT close on a scroll event at the SAME position it opened at", () => {
      setScroll(281);
      renderOverlay();
      fireEvent.pointerEnter(screen.getByText("טריגר").parentElement, { pointerType: "mouse" });
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      fireEvent.scroll(globalThis); // late event, position unchanged
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      setScroll(400);
      fireEvent.scroll(globalThis);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    });

    it("closes when an ANCESTOR container scrolls (capture phase)", () => {
      const container = document.createElement("div");
      document.body.appendChild(container);
      try {
        renderOverlay();
        fireEvent.pointerEnter(screen.getByText("טריגר").parentElement, { pointerType: "mouse" });
        expect(screen.getByRole("tooltip")).toBeInTheDocument();
        setScroll(120);
        fireEvent.scroll(container);
        expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      } finally {
        container.remove();
      }
    });

    it("closes on resize and on orientationchange", () => {
      renderOverlay();
      const trigger = screen.getByText("טריגר").parentElement;
      fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
      fireEvent(globalThis, new Event("resize"));
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

      fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      fireEvent(globalThis, new Event("orientationchange"));
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    });

    // Parity with the ui/Popover suite (MEH-792: mirror implementations, so
    // cleanup is asserted on BOTH rather than inferred from one).
    it("removes its listeners on close, so a later scroll is inert", () => {
      const spy = vi.spyOn(window, "removeEventListener");
      renderOverlay();
      const trigger = screen.getByText("טריגר").parentElement;
      fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
      setScroll(300);
      fireEvent.scroll(globalThis);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      const removed = spy.mock.calls.map((call) => call[0]);
      expect(removed).toContain("scroll");
      expect(removed).toContain("resize");
      expect(removed).toContain("orientationchange");
      spy.mockRestore();
      // Re-open still works — cleanup did not tear down the show path.
      fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
    });

    it("NON-overlay is unaffected: scroll leaves the anchored bubble visible", () => {
      render(
        <Tooltip content="הסבר">
          <span>טריגר</span>
        </Tooltip>,
      );
      fireEvent.pointerEnter(screen.getByText("טריגר").parentElement, { pointerType: "mouse" });
      fireEvent.scroll(globalThis);
      fireEvent(globalThis, new Event("resize"));
      const bubble = screen.getByRole("tooltip");
      expect(bubble).toBeInTheDocument();
      expect(bubble.className).toContain("absolute");
    });
  });
});

// MEH-3271 (WCAG 1.4.13): the bubble can be dismissed without moving the
// pointer or focus.
describe("ui/Tooltip — Escape", () => {
  it("Escape hides an open bubble; a later hover shows it again", () => {
    render(
      <Tooltip content="הסבר">
        <button type="button">טריגר</button>
      </Tooltip>,
    );
    const trigger = screen.getByText("טריגר");
    fireEvent.pointerEnter(trigger.parentElement, { pointerType: "mouse" });
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    fireEvent.pointerEnter(trigger.parentElement, { pointerType: "mouse" });
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
  });

  it("another key leaves it open", () => {
    render(
      <Tooltip content="הסבר">
        <button type="button">טריגר</button>
      </Tooltip>,
    );
    fireEvent.pointerEnter(screen.getByText("טריגר").parentElement, { pointerType: "mouse" });
    fireEvent.keyDown(window, { key: "a" });
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
  });
});

// MEH-3271 reviewer finding: inside a dialog, the first Escape closes only the
// bubble (innermost layer first); the dialog's own Escape still works after.
describe("ui/Tooltip — Escape inside a dialog", () => {
  it("first Escape hides the bubble and leaves the dialog open; the second closes the dialog", () => {
    const onDialogEscape = vi.fn();
    const onKey = (e) => {
      if (e.key === "Escape") onDialogEscape();
    };
    window.addEventListener("keydown", onKey);
    try {
      render(
        <div role="dialog">
          <Tooltip content="הסבר">
            <button type="button">טריגר</button>
          </Tooltip>
        </div>,
      );
      fireEvent.pointerEnter(screen.getByText("טריגר").parentElement, { pointerType: "mouse" });
      expect(screen.getByRole("tooltip")).toBeInTheDocument();

      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      expect(onDialogEscape).not.toHaveBeenCalled();

      fireEvent.keyDown(window, { key: "Escape" });
      expect(onDialogEscape).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", onKey);
    }
  });
});
