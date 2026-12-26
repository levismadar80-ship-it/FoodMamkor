// MEH-2992: the shared entity masthead. Cells: photo / no photo × actions /
// no actions. 24/12/2026: no photo is no masthead, not a coloured block.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import EntityCover from "@/components/EntityCover";

const PHOTO = "https://res.cloudinary.com/x/image/upload/a.jpg";

describe("EntityCover", () => {
  it("photo: renders the cover with the title as its name", () => {
    render(<EntityCover imageUrl={PHOTO} alt="שוק" testIdPrefix="event" />);
    const cover = screen.getByTestId("event-cover");
    expect(cover.getAttribute("aria-label")).toBe("שוק");
    expect(cover.style.backgroundImage).toContain("a.jpg");
  });

  it("no photo and no actions: nothing at all", () => {
    const { container } = render(<EntityCover alt="סדנה" testIdPrefix="experience" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("no photo: the save button stays, in a corner that takes no height", () => {
    render(<EntityCover alt="סדנה" actions={<button type="button">save</button>} testIdPrefix="experience" />);
    expect(screen.queryByTestId("experience-cover")).toBeNull();
    expect(screen.getByTestId("experience-no-cover").className).toMatch(/\bh-0\b/);
    expect(screen.getByTestId("experience-cover-actions")).toContainElement(screen.getByRole("button", { name: "save" }));
  });

  it("actions sit in the inline-END corner; absent → no empty corner", () => {
    const { rerender } = render(<EntityCover imageUrl={PHOTO} alt="x" actions={<button type="button">save</button>} testIdPrefix="event" />);
    expect(screen.getByTestId("event-cover-actions").className).toMatch(/\bend-/);
    rerender(<EntityCover imageUrl={PHOTO} alt="x" testIdPrefix="event" />);
    expect(screen.queryByTestId("event-cover-actions")).toBeNull();
  });
});
