// @vitest-environment jsdom
/**
 * Refs MEH-2827 — ui/DisclosureRow: a native <details>, closed at first, its
 * text in the HTML in both looks (0 / 1 / many children × closed / open).
 */
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import DisclosureRow from "@/components/ui/DisclosureRow";

describe("DisclosureRow", () => {
  for (const look of ["list", "card", "inline", "row"]) {
    for (const count of [0, 1, 3]) {
      it(`${look}, ${count} paragraphs: closed first, a tap opens it`, () => {
        const texts = Array.from({ length: count }, (_, i) => `פסקה ${i}`);
        render(
          <DisclosureRow look={look} testId="box" label="הכותרת">
            {texts.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </DisclosureRow>,
        );
        const box = screen.getByTestId("box");
        expect(box.tagName).toBe("DETAILS");
        expect(box.open).toBe(false);
        expect(box.querySelectorAll("p")).toHaveLength(count);
        expect(box.querySelector("summary svg").getAttribute("aria-hidden")).toBe("true");
        fireEvent.click(screen.getByText("הכותרת"));
        expect(box.open).toBe(true);
      });
    }
  }
});
