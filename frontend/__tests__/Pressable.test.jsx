// MEH-4467: ui/Pressable — the codemod's target. The look stays the caller's;
// what it owns is the type default, the opt-in hit area and the ref.
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { createRef } from "react";
import Pressable from "@/components/ui/Pressable";

describe("ui/Pressable", () => {
  it("does not submit a surrounding form by default", () => {
    const onSubmit = vi.fn((e) => e.preventDefault());
    render(<form onSubmit={onSubmit}><Pressable>שורה</Pressable></form>);
    fireEvent.click(screen.getByRole("button", { name: "שורה" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits when the codemod wrote type=submit", () => {
    const onSubmit = vi.fn((e) => e.preventDefault());
    render(<form onSubmit={onSubmit}><Pressable type="submit">שליחה</Pressable></form>);
    fireEvent.click(screen.getByRole("button", { name: "שליחה" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("keeps the caller's className as the whole look, and adds .tap-area only on request", () => {
    render(<><Pressable className="p-4 w-full">א</Pressable><Pressable tapArea className="text-sm">ב</Pressable></>);
    expect(screen.getByRole("button", { name: "א" }).className).toBe("p-4 w-full");
    expect(screen.getByRole("button", { name: "ב" }).className).toBe("tap-area text-sm");
  });

  it("forwards the ref to the native button", () => {
    const ref = createRef();
    render(<Pressable ref={ref}>ג</Pressable>);
    expect(ref.current).toBe(screen.getByRole("button", { name: "ג" }));
  });
});
