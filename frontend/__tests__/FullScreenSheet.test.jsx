/**
 * Sapir 14/12: the location screen opens from inside the search sheet, so two
 * FullScreenSheets can be open at once. Esc and Tab belong to the newest one,
 * and the page behind stays locked until the last one closes.
 */
/* eslint-disable design-system/no-html-button -- plain focusable controls are the fixture: the test is about the sheet's focus trap, not a button */
import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";

import FullScreenSheet from "@/components/ui/FullScreenSheet";

function Nested({ onOuterClose = () => {} }) {
  const [outer, setOuter] = useState(true);
  const [inner, setInner] = useState(false);
  return (
    <FullScreenSheet
      open={outer}
      onClose={() => {
        onOuterClose();
        setOuter(false);
      }}
      label="outer"
      testId="outer"
    >
      <button type="button" onClick={() => setInner(true)}>
        open inner
      </button>
      <button type="button" onClick={() => setOuter(false)}>
        close outer
      </button>
      <FullScreenSheet open={inner} onClose={() => setInner(false)} label="inner" testId="inner">
        <button type="button">inner first</button>
        <button type="button">inner last</button>
      </FullScreenSheet>
    </FullScreenSheet>
  );
}

describe("FullScreenSheet inside another (Sapir 14/12)", () => {
  it("Esc closes only the newest sheet", () => {
    const onOuterClose = vi.fn();
    render(<Nested onOuterClose={onOuterClose} />);
    fireEvent.click(screen.getByText("open inner"));
    expect(screen.getByTestId("inner")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("inner")).toBeNull();
    expect(screen.getByTestId("outer")).toBeInTheDocument();
    expect(onOuterClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("outer")).toBeNull();
  });

  it("Tab stays in the newest sheet, and the sheet below does not take it", () => {
    render(<Nested />);
    fireEvent.click(screen.getByText("open inner"));
    // From the newest sheet's first control, Tab is the browser's own move
    // (not prevented): the sheet below must not pull focus to itself.
    const first = screen.getByText("inner first");
    first.focus();
    expect(fireEvent.keyDown(window, { key: "Tab" })).toBe(true);
    expect(first).toHaveFocus();
    // From its last control, Tab wraps to its own first.
    screen.getByText("inner last").focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(first).toHaveFocus();
  });

  it("the page stays locked until the last sheet closes, then unlocks", () => {
    render(<Nested />);
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(screen.getByText("open inner"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(screen.getByText("open inner"));
    // The outer closes while the inner is open (both unmount together).
    fireEvent.click(screen.getByText("close outer"));
    expect(document.body.style.overflow).toBe("");
  });
});
