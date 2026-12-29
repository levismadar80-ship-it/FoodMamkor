import { NextIntlClientProvider } from "next-intl";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import ProductSheet from "@/components/public/ProductSheet";
import he from "@/messages/he.json";

vi.mock("@/components/LazyLightbox", () => ({
  default: ({ images, onClose }) => (
    // eslint-disable-next-line design-system/no-html-button -- a test double, not a control on the site
    <button type="button" data-testid="viewer" data-src={images[0]} onClick={onClose}>x</button>
  ),
}));

const photo = "https://res.cloudinary.com/dfzpscjks/image/upload/v1/a.jpg";
const show = (product) => {
  const calls = { onClose: vi.fn(), onNext: vi.fn(), onPrev: vi.fn() };
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <ProductSheet product={{ id: "p", name: "חלה", ...product }} producer={{ id: "b", name: "מאפייה" }} index={0} total={2} {...calls} />
    </NextIntlClientProvider>,
  );
  return calls;
};

describe("a product's photo opens whole (MEH-4467)", () => {
  it("while it is open Escape and the arrows are the viewer's, then the sheet's again", () => {
    const { onClose, onNext } = show({ image_url: photo });
    const enlarge = screen.getByRole("button", { name: "הגדלת התמונה" });
    fireEvent.click(enlarge);
    expect(screen.getByTestId("viewer")).toHaveAttribute("data-src", photo);
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(onClose).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("viewer"));
    expect(screen.queryByTestId("viewer")).not.toBeInTheDocument();
    expect(enlarge).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("no photo: nothing to enlarge", () => {
    show({ image_url: null });
    expect(screen.queryByTestId("product-sheet-photo-enlarge")).not.toBeInTheDocument();
  });
});
