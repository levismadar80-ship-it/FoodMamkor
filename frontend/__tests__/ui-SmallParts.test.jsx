/** MEH-4467: the small shared parts own their look; a screen adds only place. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CountDot from "@/components/ui/CountDot";
import Divided from "@/components/ui/Divided";
import FieldLabel from "@/components/ui/FieldLabel";
import FilePick from "@/components/ui/FilePick";
import SmallTitle from "@/components/ui/SmallTitle";
import TextAction from "@/components/ui/TextAction";

describe("words over a block or a field", () => {
  it("SmallTitle: one look on any element, place added", () => {
    render(<><SmallTitle className="mb-2">א</SmallTitle><SmallTitle as="h3">ב</SmallTitle></>);
    expect(screen.getByText("א")).toHaveClass("text-sm", "font-semibold", "text-text", "mb-2");
    expect(screen.getByRole("heading", { level: 3, name: "ב" })).toHaveClass("text-sm", "font-semibold");
  });
  it("FieldLabel names its field", () => {
    render(<><FieldLabel htmlFor="x">שם</FieldLabel><input id="x" /></>);
    expect(screen.getByLabelText("שם")).toBeInTheDocument();
  });
  it("Divided: the line is its own, the space has two sizes", () => {
    render(<><Divided data-testid="a" className="mt-4" /><Divided as="section" size="lg" data-testid="b" /></>);
    expect(screen.getByTestId("a")).toHaveClass("border-t", "border-border", "pt-4", "mt-4");
    expect(screen.getByTestId("b")).toHaveClass("pt-6");
  });
});

describe("TextAction", () => {
  it("presses, and takes the shared line and tap height", () => {
    const press = vi.fn();
    render(<TextAction tone="danger" onClick={press} className="mt-2">הסרה</TextAction>);
    const button = screen.getByRole("button", { name: "הסרה" });
    fireEvent.click(button);
    expect(press).toHaveBeenCalledOnce();
    expect(button).toHaveClass("underline", "min-h-touch", "text-danger-600", "mt-2");
  });
});

describe("FilePick", () => {
  it("is named by its words and hands over the event", () => {
    const pick = vi.fn();
    render(<FilePick onPick={pick} inputProps={{ "data-testid": "file" }}>העלאת תמונה</FilePick>);
    const input = screen.getByLabelText("העלאת תמונה");
    fireEvent.change(input, { target: { files: [new File(["x"], "x.png", { type: "image/png" })] } });
    expect(pick).toHaveBeenCalledOnce();
    expect(input).toHaveClass("sr-only");
  });
  it("busy: nothing can be picked", () => {
    render(<FilePick busy onPick={() => {}}>בהעלאה</FilePick>);
    expect(screen.getByLabelText("בהעלאה")).toBeDisabled();
  });
});

describe("CountDot", () => {
  it.each([[0, null], [1, "1"], [99, "99"], [100, "99+"]])("%i", (count, text) => {
    const { container } = render(<CountDot count={count} />);
    expect(container.textContent || null).toBe(text);
  });
  it("is silent beside a name, and says one it was given", () => {
    const { rerender } = render(<CountDot count={3} testId="dot" />);
    expect(screen.getByTestId("dot")).toHaveAttribute("aria-hidden", "true");
    rerender(<CountDot count={3} label="3 ממתינות" testId="dot" />);
    expect(screen.getByRole("img", { name: "3 ממתינות" })).toBeInTheDocument();
  });
});
