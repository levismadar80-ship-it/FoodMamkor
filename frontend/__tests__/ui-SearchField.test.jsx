import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SearchField from "@/components/ui/SearchField";

const noop = () => {};

describe("ui/SearchField", () => {
  it("is a named search field with its keyboard, glass and no autofill", () => {
    const { container } = render(<SearchField value="" onValueChange={noop} label="חיפוש מוצר" testId="s" />);
    const input = screen.getByRole("searchbox", { name: "חיפוש מוצר" });
    expect(input).toBe(screen.getByTestId("s"));
    expect(input).toHaveAttribute("autocomplete", "off");
    expect(input).toHaveAttribute("enterkeyhint", "search");
    const html = container.innerHTML;
    const [glass] = html.match(/<svg[^>]*>/);
    expect(glass).toContain('aria-hidden="true"');
    expect(glass).toContain('width="18"');
  });

  it("takes aria-label, puts className around the field and makes room in sm", () => {
    const { container } = render(<SearchField value="" onValueChange={noop} aria-label="חיפוש" size="sm" className="flex-1" maxLength={40} />);
    const input = screen.getByRole("searchbox", { name: "חיפוש" });
    expect(container.innerHTML).toMatch(/^<div class="flex-1">/);
    expect(input).not.toHaveClass("flex-1");
    expect(input).toHaveClass("!ps-9");
    expect(input).toHaveAttribute("maxlength", "40");
  });

  it("hands over the typed string", () => {
    const onValueChange = vi.fn();
    render(<SearchField value="" onValueChange={onValueChange} label="חיפוש" />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "דבש" } });
    expect(onValueChange).toHaveBeenCalledWith("דבש");
  });

  it("Escape clears text and stops there; on an empty field it passes on", () => {
    const onValueChange = vi.fn();
    const outer = vi.fn();
    const own = vi.fn();
    const ui = (value) => (
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions
      <div onKeyDown={outer}>
        <SearchField value={value} onValueChange={onValueChange} onKeyDown={own} label="חיפוש" />
      </div>
    );
    const { rerender } = render(ui("דבש"));
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(onValueChange).toHaveBeenCalledWith("");
    expect(outer).not.toHaveBeenCalled();
    rerender(ui(""));
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(outer).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(own).toHaveBeenCalledTimes(2);
  });
});
