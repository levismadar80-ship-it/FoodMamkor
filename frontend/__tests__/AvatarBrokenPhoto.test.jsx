/**
 * MEH-4821 — a profile photo that does not load becomes the person's initial.
 * It used to stay the browser's broken-image mark in the header, the bottom
 * bar, the account menu and settings.
 */
import { describe, it, expect } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import Avatar from "@/components/ui/Avatar";

const img = (c) => c.querySelector("img");

describe("Avatar with a photo that fails", () => {
  it("shows the photo while it is fine", () => {
    const { container } = render(<Avatar src="https://x.test/a.jpg" name="נועה" />);
    expect(img(container)).not.toBeNull();
    expect(container.textContent).toBe("");
  });

  it("gives way to the initial, on the tone's colour", () => {
    const { container } = render(<Avatar src="https://x.test/a.jpg" name="נועה" />);
    fireEvent.error(img(container));
    expect(img(container)).toBeNull();
    expect(container.textContent).toBe("נ");
    expect(container.querySelector(".bg-primary")).not.toBeNull();
  });

  it("decorative: the letter stays out of the text", () => {
    const { container } = render(<Avatar src="https://x.test/a.jpg" name="נועה" decorative />);
    fireEvent.error(img(container));
    expect(container.textContent).toBe("");
    expect(container.querySelector("[data-initial='נ']")).not.toBeNull();
  });

  it("a logo with no name leaves an empty circle, not «?»", () => {
    const { container } = render(<Avatar src="https://x.test/logo.jpg" fit="contain" />);
    fireEvent.error(img(container));
    expect(img(container)).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("a new photo gets its own try", () => {
    const { container, rerender } = render(<Avatar src="https://x.test/a.jpg" name="נועה" />);
    fireEvent.error(img(container));
    rerender(<Avatar src="https://x.test/b.jpg" name="נועה" />);
    expect(img(container)?.getAttribute("src")).toContain("b.jpg");
  });
});
