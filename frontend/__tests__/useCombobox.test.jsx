import { useState } from "react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useCombobox } from "@/lib/use-combobox";

const ROWS = ["חיפה", "חולון", "חדרה"];

function Field({ rows = ROWS, start = 0, startOpen = true, canRest = false, onPlain = () => {} }) {
  const [open, setOpen] = useState(startOpen);
  const [active, setActive] = useState(start);
  const box = useCombobox({
    listId: "f-list", optionId: (i) => `f-${i}`, open, count: rows.length, active, setActive, canRest,
    onOpen: () => setOpen(true),
  });
  return (
    <>
      <input
        aria-label="בחירה"
        {...box.inputProps}
        onKeyDown={(e) => { if (!box.handleArrow(e)) onPlain(e.key); if (e.key === "Escape") setOpen(false); }}
      />
      {box.listOpen && (
        <ul id="f-list" role="listbox">
          {rows.map((row, i) => (
            <li key={row} role="option" aria-selected={i === active} {...box.optionProps(i)}>{row}</li>
          ))}
        </ul>
      )}
    </>
  );
}
const field = () => screen.getByRole("combobox");
const press = (key) => fireEvent.keyDown(field(), { key });
/** The row the screen reader is told about, found the way it finds it. */
const spoken = () => {
  const id = field().getAttribute("aria-activedescendant");
  // eslint-disable-next-line testing-library/no-node-access -- an id is the only link aria-activedescendant gives
  return id ? document.getElementById(id)?.textContent ?? "MISSING ROW" : null;
};

describe("useCombobox", () => {
  afterEach(() => { delete Element.prototype.scrollIntoView; });

  it("the arrows move the row a screen reader hears, and stop at both ends", () => {
    render(<Field />);
    expect(spoken()).toBe("חיפה");
    press("ArrowDown"); press("ArrowDown"); press("ArrowDown");
    expect(spoken()).toBe("חדרה");
    press("ArrowUp"); press("ArrowUp"); press("ArrowUp");
    expect(spoken()).toBe("חיפה");
  });

  it("canRest: ArrowUp from the first row goes back to the typed text", () => {
    render(<Field canRest />);
    press("ArrowUp");
    expect(spoken()).toBeNull();
  });

  it("without a row yet, ArrowUp goes to the last one", () => {
    render(<Field start={-1} />);
    press("ArrowUp");
    expect(spoken()).toBe("חדרה");
  });

  it("a closed list says so, points at nothing, and ArrowDown opens it on the first row", () => {
    render(<Field start={2} />);
    press("Escape");
    expect(field()).toHaveAttribute("aria-expanded", "false");
    expect(spoken()).toBeNull();
    press("ArrowDown");
    expect(field()).toHaveAttribute("aria-expanded", "true");
    expect(spoken()).toBe("חיפה");
  });

  it("with no rows the arrows are left to the browser", () => {
    const onPlain = vi.fn();
    render(<Field rows={[]} onPlain={onPlain} />);
    expect(press("ArrowDown")).toBe(true);
    expect(onPlain).toHaveBeenCalledWith("ArrowDown");
    expect(field()).toHaveAttribute("aria-expanded", "false");
  });

  it("rows that shrink under the highlight never leave it pointing at a missing row", () => {
    const { rerender } = render(<Field start={2} />);
    rerender(<Field start={2} rows={ROWS.slice(0, 1)} />);
    expect(spoken()).toBe("חיפה");
  });

  it("a key press keeps its row in view; a hover never scrolls the list", () => {
    const scrolled = [];
    Element.prototype.scrollIntoView = function scroll() { scrolled.push(this.textContent); };
    render(<Field />);
    fireEvent.mouseEnter(screen.getByText("חדרה"));
    expect(spoken()).toBe("חדרה");
    expect(scrolled).toEqual([]);
    press("ArrowUp");
    expect(scrolled).toEqual(["חולון"]);
  });

  it("a key press that moved nothing leaves no scroll waiting for the next hover", () => {
    const scrolled = [];
    Element.prototype.scrollIntoView = function scroll() { scrolled.push(this.textContent); };
    render(<Field start={2} />);
    press("ArrowDown");
    fireEvent.mouseEnter(screen.getByText("חיפה"));
    expect(spoken()).toBe("חיפה");
    expect(scrolled).toEqual([]);
  });
});
