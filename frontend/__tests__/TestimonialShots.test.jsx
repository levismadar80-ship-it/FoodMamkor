/**
 * MEH-4271 chunk 5 — «מה לקוחות כתבו לנו» on the business page.
 *
 * 0 screenshots renders nothing; 1 and many render one card each, with the
 * «not checked» label; a tap opens the Lightbox at that screenshot (open),
 * closing it returns to the row (closed). The producer schema keeps the field.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { ProducerDetailSchema } from "@/lib/schemas";
import TestimonialShots from "@/app/[locale]/producer/[id]/components/TestimonialShots";

vi.mock("@/components/Lightbox", () => ({
  default: ({ images, startIndex, onClose }) => (
    <div role="dialog" data-testid="lightbox" data-src={images[startIndex]}>
      <button type="button" onClick={onClose}>close</button>
    </div>
  ),
}));

const copy = he.producer.detail.testimonials;
const url = (n) => `https://res.cloudinary.com/x/image/upload/s${n}.png`;

function renderShots(images) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <TestimonialShots images={images} />
    </NextIntlClientProvider>,
  );
}

describe("TestimonialShots", () => {
  it("0 screenshots: nothing at all", () => {
    const { container } = renderShots([]);
    expect(container.innerHTML).toBe("");
  });

  it("1 screenshot: heading, the not-checked label, one card, closed", () => {
    renderShots([url(1)]);
    expect(screen.getByText(copy.heading)).toBeTruthy();
    // The disclosure is behind the «!»: named for screen readers, shown on tap.
    const note = screen.getByTestId("testimonial-shots-note");
    expect(note.getAttribute("aria-label")).toBe(copy.label);
    expect(screen.queryByTestId("testimonial-shots-note-text")).toBeNull();
    fireEvent.click(note);
    expect(screen.getByTestId("testimonial-shots-note-text").textContent).toBe(copy.label);
    expect(screen.getAllByTestId("testimonial-shot")).toHaveLength(1);
    expect(screen.queryByTestId("lightbox")).toBeNull();
  });

  it("many: one card each; a tap opens that screenshot, close returns", async () => {
    renderShots([url(1), url(2), url(3)]);
    const cards = screen.getAllByTestId("testimonial-shot");
    expect(cards).toHaveLength(3);
    expect(cards[2].getAttribute("aria-label")).toBe(copy.open.replace("{n}", "3").replace("{count}", "3"));
    fireEvent.click(cards[1]);
    expect((await screen.findByTestId("lightbox")).getAttribute("data-src")).toBe(url(2));
    fireEvent.click(screen.getByText("close"));
    expect(screen.queryByTestId("lightbox")).toBeNull();
  });

  it("the producer schema keeps the field (an undeclared key would be stripped)", () => {
    const parsed = ProducerDetailSchema.safeParse({ id: "x", name: "y", testimonial_images: [url(1)] });
    expect(parsed.success && parsed.data.testimonial_images).toEqual([url(1)]);
  });
});
