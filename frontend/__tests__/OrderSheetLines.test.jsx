// MEH-4002 — the order sheet's lines: photo, unit price and − n + per line,
// «×» at the top. The last line out closing the sheet: UseOrderSheetOpen.test.js.
// Cells: 1 line / many lines × photo / no photo / failed photo / estimate / variant / gone from the menu.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(() => new Promise(() => {})) } }));
// next/image as a plain <img> that forwards onError, so a failed load can be fired.
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element -- test double of next/image
  default: ({ src, alt, onError }) => <img src={src} alt={alt} onError={onError} />,
}));

import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { orderBody } from "@/lib/order-sheet";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const PRETZEL = "0b000000-0000-4000-8000-00000000000b";
const CHEESE = "0d000000-0000-4000-8000-00000000000d";
const JAM = "0e000000-0000-4000-8000-00000000000e";
const SMALL = "0f000000-0000-4000-8000-00000000000f";
const BIG = "1f000000-0000-4000-8000-00000000001f";
const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/pretzel.jpg";

const product = (id, over = {}) => ({
  id, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800,
  price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false, ...over,
});
const MENU = {
  producer_id: PRODUCER,
  min_order_agorot: null,
  cancel_cutoff_hours: 12,
  lead_time_hours: 0,
  business_id_number: "512345678",
  products: [
    product(BREAD),
    product(PRETZEL, { name: "קראנץ' בייגלה מלוח", image_url: PHOTO, price_min_agorot: 5000, price_max_agorot: 5000 }),
    product(CHEESE, { name: "גבינה", price_unit: "kg", price_is_estimate: true }),
    product(JAM, {
      name: "ריבה", left: 5,
      variants: [
        { id: SMALL, name: "קטנה", price_agorot: 1500, price_is_estimate: false, in_stock: true, left: 5 },
        { id: BIG, name: "גדולה", price_agorot: 2500, price_is_estimate: false, in_stock: true, left: 5 },
      ],
    }),
  ],
  slots: [{ start: "2026-11-20T08:00:00Z", end: "2026-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true }],
};

function renderSheet(picks, { onChange = vi.fn(), onClose = vi.fn(), menu = MENU } = {}) {
  const view = (nextPicks) => (
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: PRODUCER }} menu={menu} picks={nextPicks} onChange={onChange} onClose={onClose} />
    </NextIntlClientProvider>
  );
  const utils = render(view(picks));
  return { ...utils, onChange, onClose, rerenderPicks: (nextPicks) => utils.rerender(view(nextPicks)) };
}
const lines = () => screen.getAllByTestId("order-sheet-line");

const jam = (variantId) => `${JAM}~${variantId}`;

describe("OrderSheet lines (MEH-4002)", () => {
  beforeEach(() => forgetOrderDrafts());

  it("1 line, no photo: no letter square, the unit price, the stepper at its quantity", () => {
    renderSheet({ [BREAD]: 2 });
    expect(lines()).toHaveLength(1);
    const line = lines()[0];
    expect(within(line).queryByTestId("product-thumb")).toBeNull();
    expect(within(line).getByTestId("order-sheet-line-price")).toHaveTextContent("28 ₪");
    // «ליחידה» is printed on /cart only (`cartLook`); the order sheet stays as it was.
    expect(within(line).getByTestId("order-sheet-line-price")).not.toHaveTextContent(he.price_unit.unit);
    expect(within(line).getByTestId("order-qty")).toHaveTextContent("2");
  });

  it("many lines: a photo line shows the photo, decorative; a failed photo falls back to the initial", () => {
    renderSheet({ [BREAD]: 1, [PRETZEL]: 1 });
    expect(lines()).toHaveLength(2);
    const photoLine = lines()[1];
    const img = photoLine.querySelector("img");
    expect(img).not.toBeNull();
    expect(img.getAttribute("src")).toContain("pretzel.jpg");
    expect(img.getAttribute("alt")).toBe("");
    expect(within(photoLine).getByTestId("order-sheet-line-price")).toHaveTextContent("50 ₪");
    fireEvent.error(img);
    expect(photoLine.querySelector("img")).toBeNull();
    expect(within(photoLine).getByTestId("product-thumb")).toHaveTextContent("ק");
  });

  it("an estimated price is not printed as if it were exact", () => {
    renderSheet({ [CHEESE]: 1 });
    expect(within(lines()[0]).queryByTestId("order-sheet-line-price")).toBeNull();
  });

  it("a variant line: «product · variant», the variant's price, and «+» stops at the stock its siblings leave", () => {
    const { onChange } = renderSheet({ [jam(SMALL)]: 2, [jam(BIG)]: 3 });
    const [small, big] = lines();
    expect(small).toHaveTextContent("ריבה · קטנה");
    expect(within(small).getByTestId("order-sheet-line-price")).toHaveTextContent("15 ₪");
    expect(within(big).getByTestId("order-sheet-line-price")).toHaveTextContent("25 ₪");
    // The product has 5 left; 3 of them are the big jar, so the small one is at its cap.
    expect(within(small).getByTestId("order-plus")).toBeDisabled();
    fireEvent.click(within(small).getByTestId("order-minus"));
    expect(onChange).toHaveBeenLastCalledWith(jam(SMALL), 1);
  });

  it("a percent sale: each variant's line shows its own regular price", () => {
    const sizes = [{ id: SMALL, price_agorot: 1350, regular_agorot: 1500 }, { id: BIG, price_agorot: 2250, regular_agorot: 2500 }];
    const onSale = MENU.products.map((p) => p.id === JAM
      ? { ...p, sale: { ...sizes[0], percent: 10, sizes, ends_at: "2099-01-01T00:00:00Z" }, variants: p.variants.map((v, i) => ({ ...v, ...sizes[i] })) }
      : p);
    renderSheet({ [jam(SMALL)]: 1, [jam(BIG)]: 1 }, { menu: { ...MENU, products: onSale } });
    const was = lines().map((l) => within(l).getByTestId("order-sheet-line-was").textContent.replaceAll("\u00A0", " "));
    expect(was).toEqual(["במקום 15 ₪", "במקום 25 ₪"]);
    expect(within(lines()[1]).getByTestId("order-sheet-line-price")).toHaveTextContent("22.50 ₪");
  });

  describe("how many units are missing for a quantity discount", () => {
    const steps = [{ min_qty: 5, percent: 10 }, { min_qty: 10, percent: 15 }];
    const menuWith = (id, over) => ({ ...MENU, products: MENU.products.map((p) => (p.id === id ? { ...p, left: null, ...over } : p)) });
    const nudges = () => screen.queryAllByTestId("order-sheet-deal-nudge").map((el) => el.textContent.replaceAll("\u00A0", " "));

    it.each([
      [2, []], // less than half way
      [3, ["עוד שתי יחידות ותקבלו 10% הנחה על המוצר הזה"]],
      [4, ["עוד יחידה אחת ותקבלו 10% הנחה על המוצר הזה"]],
      [5, ["עוד 5 יחידות ותקבלו 15% הנחה על המוצר הזה"]], // on to the next step
      [10, []], // the last one is reached
    ])("%i units, 10%% from 5 and 15%% from 10", (qty, expected) => {
      renderSheet({ [BREAD]: qty }, { menu: menuWith(BREAD, { qty_discounts: steps }) });
      expect(nudges()).toEqual(expected);
    });

    it.each([[1, []], [2, ["עוד יחידה אחת ותקבלו 3 ב-70 ₪"]], [3, []], [5, ["עוד יחידה אחת ותקבלו 3 ב-70 ₪"]]])("%i units, 3 for 70", (qty, expected) => {
      renderSheet({ [BREAD]: qty }, { menu: menuWith(BREAD, { multi_buy: { qty: 3, price_agorot: 7000 } }) });
      expect(nudges()).toEqual(expected);
    });

    it("two options of one product count together and say it once, under the last", () => {
      const variants = MENU.products[3].variants.map((v) => ({ ...v, left: null }));
      renderSheet({ [jam(SMALL)]: 2, [jam(BIG)]: 1 }, { menu: menuWith(JAM, { qty_discounts: steps, variants }) });
      expect(nudges()).toHaveLength(1);
      expect(within(lines()[1]).getByTestId("order-sheet-deal-nudge")).toBeInTheDocument();
    });

    it("says nothing when today's stock can't reach it, or with no discount", () => {
      renderSheet({ [BREAD]: 3, [PRETZEL]: 3 }, { menu: menuWith(BREAD, { left: 4, qty_discounts: steps }) });
      expect(nudges()).toEqual([]);
    });
  });

  it("a line the menu no longer sells says so and prints no price", () => {
    renderSheet({ [BREAD]: 1, "99000000-0000-4000-8000-000000000099": 1 });
    const gone = lines()[1];
    expect(within(gone).queryByTestId("order-sheet-line-price")).toBeNull();
    expect(within(gone).getByTestId("order-sold-out")).toBeInTheDocument();
  });

  it("− and + change the quantity of that line", () => {
    const { onChange } = renderSheet({ [BREAD]: 2, [PRETZEL]: 1 });
    fireEvent.click(within(lines()[0]).getByTestId("order-minus"));
    expect(onChange).toHaveBeenLastCalledWith(BREAD, 1);
    fireEvent.click(within(lines()[1]).getByTestId("order-plus"));
    expect(onChange).toHaveBeenLastCalledWith(PRETZEL, 2);
  });

  it("− to 0 hands 0 to the cart and the line goes; the others stay", () => {
    const { onChange, rerenderPicks } = renderSheet({ [BREAD]: 1, [PRETZEL]: 1 });
    fireEvent.click(within(lines()[0]).getByTestId("order-minus"));
    expect(onChange).toHaveBeenLastCalledWith(BREAD, 0);
    rerenderPicks({ [PRETZEL]: 1 });
    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toHaveTextContent("קראנץ' בייגלה מלוח");
  });

  it("«×» at the top: named «סגירה», first in the sheet, focused on open, and closes it", () => {
    const { onClose } = renderSheet({ [BREAD]: 1 });
    const x = screen.getByTestId("order-sheet-x");
    expect(x).toHaveAccessibleName(he.producer.detail.order_sheet.close);
    expect(x.compareDocumentPosition(screen.getByTestId("order-sheet-lines")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(x).toHaveFocus();
    fireEvent.click(x);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// MEH-4073 — «+ הערה למוצר» under each line. Cells: (1 line / many) × (closed / open).
describe("a note for one dish (MEH-4073)", () => {
  beforeEach(() => forgetOrderDrafts());

  it("1 line, closed: the link, no field", () => {
    renderSheet({ [BREAD]: 1 });
    expect(within(lines()[0]).getByTestId("order-sheet-add-line-note")).toHaveTextContent("+ הערה למוצר");
    expect(screen.queryByTestId("order-sheet-line-note")).toBeNull();
  });

  it("1 line, open: the field with the example and the dish's name", () => {
    renderSheet({ [BREAD]: 1 });
    fireEvent.click(screen.getByTestId("order-sheet-add-line-note"));
    const field = screen.getByTestId("order-sheet-line-note");
    expect(field).toHaveAttribute("placeholder", "למשל: בלי כוסברה");
    expect(field).toHaveAttribute("aria-label", "הערה למוצר: חלה");
    fireEvent.change(field, { target: { value: "בלי שומשום" } });
    expect(screen.getByTestId("order-sheet-line-note")).toHaveValue("בלי שומשום");
  });

  it("many lines: opening one leaves the others closed", () => {
    renderSheet({ [BREAD]: 1, [PRETZEL]: 1 });
    expect(screen.getAllByTestId("order-sheet-add-line-note")).toHaveLength(2);
    fireEvent.click(within(lines()[1]).getByTestId("order-sheet-add-line-note"));
    expect(within(lines()[1]).getByTestId("order-sheet-line-note")).toBeInTheDocument();
    expect(within(lines()[0]).queryByTestId("order-sheet-line-note")).toBeNull();
    expect(within(lines()[0]).getByTestId("order-sheet-add-line-note")).toBeInTheDocument();
  });

  it("1 line, open: the field sits under the whole line, not in the name's column beside the stepper", () => {
    renderSheet({ [BREAD]: 1 });
    fireEvent.click(screen.getByTestId("order-sheet-add-line-note"));
    const field = screen.getByTestId("order-sheet-line-note");
    const column = within(lines()[0]).getByText("חלה").parentElement;
    expect(lines()[0]).toContainElement(field);
    expect(column).not.toContainElement(field);
  });

  it("1 line, open by her tap: the field takes focus", () => {
    renderSheet({ [BREAD]: 1 });
    fireEvent.click(screen.getByTestId("order-sheet-add-line-note"));
    expect(screen.getByTestId("order-sheet-line-note")).toHaveFocus();
  });

  it("many lines, two open: each keeps its own note", () => {
    renderSheet({ [BREAD]: 1, [PRETZEL]: 1 });
    for (const line of lines()) fireEvent.click(within(line).getByTestId("order-sheet-add-line-note"));
    const [first, second] = screen.getAllByTestId("order-sheet-line-note");
    fireEvent.change(first, { target: { value: "בלי שומשום" } });
    fireEvent.change(second, { target: { value: "פרוס" } });
    expect(within(lines()[0]).getByTestId("order-sheet-line-note")).toHaveValue("בלי שומשום");
    expect(within(lines()[1]).getByTestId("order-sheet-line-note")).toHaveValue("פרוס");
  });

  it("closing the sheet and opening it again keeps the dish note, open", () => {
    const { unmount } = renderSheet({ [BREAD]: 1 });
    fireEvent.click(screen.getByTestId("order-sheet-add-line-note"));
    fireEvent.change(screen.getByTestId("order-sheet-line-note"), { target: { value: "בלי כוסברה" } });
    unmount();
    renderSheet({ [BREAD]: 1 });
    expect(screen.getByTestId("order-sheet-line-note")).toHaveValue("בלי כוסברה");
  });

  it("the request carries a trimmed note on its own line only", () => {
    const body = orderBody({
      producerId: PRODUCER, picks: { [BREAD]: 1, [jam(SMALL)]: 2 }, fulfilment: "pickup", slotStart: "s",
      name: "דנה", phone: "050", code: "", city: "", address: "", note: "", ageDeclared: false, key: "k",
      lineNotes: { [BREAD]: "  בלי כוסברה  ", [jam(SMALL)]: "   " },
    });
    expect(body.items).toEqual([
      { product_id: BREAD, qty: 1, note: "בלי כוסברה" },
      { product_id: JAM, variant_id: SMALL, qty: 2 },
    ]);
  });
});
