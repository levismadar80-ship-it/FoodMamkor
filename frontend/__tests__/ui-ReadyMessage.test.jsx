import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import Pressable from "@/components/ui/Pressable";
import ReadyMessage from "@/components/ui/ReadyMessage";

describe("ui/ReadyMessage", () => {
  it("keeps the text's own lines, in the one box, direction by its content", () => {
    render(<ReadyMessage text={"שלום\n\nhttps://example.com"} testId="m" />);
    const box = screen.getByTestId("m");
    expect(box.textContent).toBe("שלום\n\nhttps://example.com");
    expect(box).toHaveAttribute("dir", "auto");
    expect(box).toHaveClass("own-direction");
    expect(box).toHaveClass("whitespace-pre-wrap", "[overflow-wrap:anywhere]", "bg-background-alt", "border-border", "rounded-md", "p-3", "text-sm");
    expect(box).not.toHaveClass("overflow-y-auto");
    expect(box).not.toHaveAttribute("tabindex");
  });

  it("compact scrolls and can be reached by keyboard", () => {
    render(<ReadyMessage text="ארוך" compact dir="rtl" testId="m" />);
    const box = screen.getByTestId("m");
    expect(box).toHaveClass("max-h-48", "overflow-y-auto");
    expect(box).toHaveAttribute("tabindex", "0");
    expect(box).toHaveAttribute("dir", "rtl");
  });

  it("puts the actions under the box and className around both", () => {
    const { container } = render(<ReadyMessage text="טקסט" actions={<Pressable>העתקה</Pressable>} className="mt-4" testId="m" />);
    expect(container.innerHTML).toMatch(/^<div class="[^"]*\bmt-4\b/);
    const box = screen.getByTestId("m");
    const action = screen.getByRole("button", { name: "העתקה" });
    expect(box).not.toContainElement(action);
    expect(box.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
