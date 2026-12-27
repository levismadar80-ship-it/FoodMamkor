// The products of a business page as photos (Sapir 23/12): when it is used,
// what a card says, and the «+» on the photo.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";
import { lineKey } from "@/lib/product-variants";
import ProductPhotoGrid, { photoGridFits } from "@/app/[locale]/producer/[id]/components/ProductPhotoGrid";

const PHOTO = "https://res.cloudinary.com/mehamakor/image/upload/v1/a.jpg";
const product = (id, over = {}) => ({ id, name: `מוצר ${id}`, image_url: PHOTO, price_min: 25, price_max: 25, ...over });
const orderable = (id, over = {}) => ({ id, name: `מוצר ${id}`, in_stock: true, price_min_agorot: 2500, price_max_agorot: 2500, ...over });

function show(props) {
  const onOpen = vi.fn();
  const change = vi.fn();
  const menu = props.menu ?? [];
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <ProductPhotoGrid
        onOpen={onOpen}
        producerId="biz"
        inPreview={false}
        mostOrdered={new Set()}
        orderCart={menu.length > 0 ? { byId: new Map(menu.map((m) => [m.id, m])), picks: props.picks ?? {}, change } : null}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  return { onOpen, change };
}

describe("when products are shown as photos", () => {
  it("only when every product has a photo", () => {
    expect(photoGridFits([product("a"), product("b")])).toBe(true);
    expect(photoGridFits([product("a"), product("b", { image_url: null })])).toBe(false);
  });

  it("never for a business with no products", () => {
    expect(photoGridFits([])).toBe(false);
    expect(photoGridFits(undefined)).toBe(false);
  });
});

describe("ProductPhotoGrid", () => {
  it("a card opens the product, and says its name, price and diet", () => {
    const { onOpen } = show({ products: [product("a", { is_vegan: true })] });
    const card = screen.getByRole("button", { name: /מוצר a/ });
    expect(card).toHaveTextContent("25");
    expect(within(card).getByTestId("product-row-diet")).toHaveTextContent("טבעוני");
    fireEvent.click(card);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
  });

  it("a product with no price says so", () => {
    show({ products: [product("a", { price_min: null, price_max: null })] });
    expect(screen.getByTestId("product-row")).toHaveTextContent(he.product_price.varies);
  });

  it("the leading product has its label and description; the others do not", () => {
    show({ lead: product("a", { description: "תיאור ארוך" }), eyebrow: "המוצר המוביל", products: [product("b", { description: "תיאור אחר" })] });
    expect(screen.getByTestId("signature-product-trigger")).toHaveTextContent("המוצר המוביל");
    expect(screen.getByTestId("signature-product-trigger")).toHaveTextContent("תיאור ארוך");
    expect(screen.getByTestId("product-row")).not.toHaveTextContent("תיאור אחר");
  });

  it("products past the phone's count wait for «הצגת כל המוצרים» there", () => {
    show({ products: [product("a"), product("b")], collapsed: true, phoneCount: 1 });
    const [first, second] = screen.getAllByRole("listitem");
    expect(first).not.toHaveClass("hidden");
    expect(second).toHaveClass("max-md:!hidden");
  });

  // MEH-4863
  const size = (id, over = {}) => ({ id, label: id, in_stock: true, price_min_agorot: 2500, price_max_agorot: 2500, ...over });
  it.each([
    ["can be ordered", {}, true],
    ["a few left today", { left: 2 }, true],
    ["marked out", { in_stock: false }, false],
    ["daily stock used up", { left: 0 }, false],
    ["its only size used up", { variants: [size("s", { left: 0 })] }, false],
    ["one size out, one left", { variants: [size("s", { in_stock: false }), size("l")] }, true],
    ["every size out", { variants: [size("s", { in_stock: false }), size("l", { left: 0 })] }, false],
  ])("«הכי מוזמן» on a product in the set: %s", (_name, over, marked) => {
    show({ products: [product("a"), product("b")], menu: [orderable("a", over), orderable("b")], mostOrdered: new Set(["a"]) });
    const [a, b] = screen.getAllByTestId("product-row");
    expect(within(a).queryAllByTestId("product-most-ordered")).toHaveLength(marked ? 1 : 0);
    expect(within(b).queryByTestId("product-most-ordered")).not.toBeInTheDocument();
  });

  it("the leading product keeps its one label", () => {
    show({ lead: product("a"), eyebrow: "המוצר המוביל", products: [product("b")], mostOrdered: new Set(["a"]) });
    expect(screen.queryByTestId("product-most-ordered")).not.toBeInTheDocument();
  });

  // MEH-4863
  const size = (id, over = {}) => ({ id, label: id, in_stock: true, price_min_agorot: 2500, price_max_agorot: 2500, ...over });
  it.each([
    ["can be ordered", {}, true],
    ["a few left today", { left: 2 }, true],
    ["marked out", { in_stock: false }, false],
    ["daily stock used up", { left: 0 }, false],
    ["its only size used up", { variants: [size("s", { left: 0 })] }, false],
    ["one size out, one left", { variants: [size("s", { in_stock: false }), size("l")] }, true],
    ["every size out", { variants: [size("s", { in_stock: false }), size("l", { left: 0 })] }, false],
  ])("«הכי מוזמן» on a product in the set: %s", (_name, over, marked) => {
    show({ products: [product("a"), product("b")], menu: [orderable("a", over), orderable("b")], mostOrdered: new Set(["a"]) });
    const [a, b] = screen.getAllByTestId("product-row");
    expect(within(a).queryAllByTestId("product-most-ordered")).toHaveLength(marked ? 1 : 0);
    expect(within(b).queryByTestId("product-most-ordered")).not.toBeInTheDocument();
  });

  it("the leading product keeps its one label", () => {
    show({ lead: product("a"), eyebrow: "המוצר המוביל", products: [product("b")], mostOrdered: new Set(["a"]) });
    expect(screen.queryByTestId("product-most-ordered")).not.toBeInTheDocument();
  });

  it("no «+» for a business that takes no orders", () => {
    show({ products: [product("a")] });
    expect(screen.queryByTestId("order-add")).not.toBeInTheDocument();
  });

  it("«+» adds one, by name, and is not inside the card's own button", () => {
    const { change, onOpen } = show({ products: [product("a")], menu: [orderable("a")] });
    const add = screen.getByRole("button", { name: "הוספה מוצר a" });
    expect(screen.getByTestId("product-row")).not.toContainElement(add);
    fireEvent.click(add);
    expect(change).toHaveBeenCalledWith("a", 1);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("with some in the cart the stepper takes the place of «+»", () => {
    show({ products: [product("a")], menu: [orderable("a")], picks: { a: 2 } });
    expect(screen.getByTestId("order-qty")).toHaveTextContent("2");
    expect(screen.queryByTestId("order-add")).not.toBeInTheDocument();
  });

  it("the buttons on the photo do not grow with the text, so they stay on it at 200%", () => {
    show({ products: [product("a")], menu: [orderable("a")], picks: { a: 2 } });
    for (const id of ["order-minus", "order-plus"]) {
      expect(screen.getByTestId(id)).toHaveClass("size-touch");
      expect(screen.getByTestId(id)).not.toHaveClass("w-11");
    }
  });

  it("sizes already chosen are counted beside «+»", () => {
    const variants = [{ id: "s", name: "קטן", in_stock: true }, { id: "l", name: "גדול", in_stock: true }];
    show({ products: [product("a")], menu: [orderable("a", { variants })], picks: { [lineKey("a", "s")]: 2 } });
    expect(screen.getByTestId("order-chosen")).toHaveTextContent("2");
  });

  it("a product with sizes opens its sheet from «+»", () => {
    const variants = [{ id: "s", name: "קטן", in_stock: true }, { id: "l", name: "גדול", in_stock: true }];
    const { onOpen, change } = show({ products: [product("a")], menu: [orderable("a", { variants })] });
    fireEvent.click(screen.getByRole("button", { name: "בחירה מוצר a" }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
    expect(change).not.toHaveBeenCalled();
  });

  it("a sold-out product says so on its photo", () => {
    show({ products: [product("a")], menu: [orderable("a", { in_stock: false })] });
    expect(screen.getByTestId("order-sold-out")).toBeInTheDocument();
    expect(screen.queryByTestId("order-add")).not.toBeInTheDocument();
  });
});
