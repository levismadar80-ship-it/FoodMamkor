import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { serverTextLimit } from "@/lib/server-text-limit";

function Field({ tag: Tag, initial = "", max = 4, noLimit = false }) {
  const [value, setValue] = useState(initial);
  return (
    <div dir="rtl">
      <Tag {...serverTextLimit(noLimit ? undefined : max)} value={value} onChange={(e) => setValue(e.target.value)} />
      <output>{value}</output>
    </div>
  );
}

describe.each(["input", "textarea"])("server code points in %s", (tag) => {
  it.each(["🍎🍎🍎🍎", "א👩‍🌾", "א\u05b0🍎🍎"])("keeps exactly four code points: %s", (text) => {
    render(<Field tag={tag} />);
    const field = screen.getByRole("textbox");
    expect(field).not.toHaveAttribute("maxlength");
    fireEvent.input(field, { target: { value: text + "ב" } });
    expect(field.value).toBe(text);
    expect(screen.getByRole("status").textContent).toBe(text);
  });

  it("preserves the suffix and caret on a mid-string paste", () => {
    render(<Field tag={tag} />);
    const field = screen.getByRole("textbox");
    fireEvent.input(field, { target: { value: "אב" } });
    fireEvent.input(field, { target: { value: "א🍎🍎🍎ב", selectionStart: 7, selectionEnd: 7 }, inputType: "insertFromPaste" });
    expect(field.value).toBe("א🍎🍎ב");
    expect(field.selectionStart).toBe(5);
  });

  it("defers changes during composition and updates the controlled value on commit", () => {
    render(<Field tag={tag} />);
    const field = screen.getByRole("textbox");
    fireEvent.compositionStart(field);
    fireEvent.input(field, { target: { value: "🍎🍎🍎🍎א" }, isComposing: true });
    expect(field.value).toBe("🍎🍎🍎🍎א");
    fireEvent.compositionEnd(field);
    expect(screen.getByRole("status").textContent).toBe("🍎🍎🍎🍎");
  });

  it("never deletes text that was already there when the value is over the cap", () => {
    // An AI-filled row can arrive longer than the cap; one typed letter in the
    // middle must not eat the text in front of the caret.
    render(<Field tag={tag} initial="אבגדהו" />);
    const field = screen.getByRole("textbox");
    fireEvent.focus(field);
    fireEvent.input(field, {
      target: { value: "אבגXדהו", selectionStart: 4, selectionEnd: 4 },
      data: "X",
      inputType: "insertText",
    });
    expect(field.value).toBe("אבגדהו");
    expect(screen.getByRole("status").textContent).toBe("אבגדהו");
  });

  it("trims the end of a drop, not the text in front of it", () => {
    render(<Field tag={tag} />);
    const field = screen.getByRole("textbox");
    fireEvent.focus(field);
    fireEvent.input(field, { target: { value: "אב" }, data: "אב", inputType: "insertText" });
    // The drop lands at 1 and stays selected: «גדה» sits at 1..4.
    fireEvent.input(field, {
      target: { value: "אגדהב", selectionStart: 1, selectionEnd: 4 },
      inputType: "insertFromDrop",
    });
    expect(field.value).toBe("אגדב");
  });

  it("does nothing when the limit is missing", () => {
    render(<Field tag={tag} noLimit />);
    const field = screen.getByRole("textbox");
    fireEvent.focus(field);
    fireEvent.input(field, { target: { value: "אבגדהו", selectionStart: 6, selectionEnd: 6 }, data: "ו" });
    expect(field.value).toBe("אבגדהו");
  });
});
