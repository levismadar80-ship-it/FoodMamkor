import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { serverTextLimit } from "@/lib/server-text-limit";

function Field({ tag: Tag }) {
  const [value, setValue] = useState("");
  return (
    <div dir="rtl">
      <Tag {...serverTextLimit(4)} value={value} onChange={(e) => setValue(e.target.value)} />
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
});
