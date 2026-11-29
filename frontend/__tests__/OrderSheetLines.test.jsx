// MEH-4002 — the order sheet's lines: photo, unit price and − n + per line,
// «×» at the top, and the last line taken out closes the sheet.
// Cells: 1 line / many lines × photo / no photo / failed photo / estimate price.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(() => new Promise(() => {})) } }));
// next/image as a plain <img> that forwards onError, so a failed load can be fired.
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- test double of next/image
  default: ({ src, alt, onError }) => <img src={src} alt={alt} onError={onError} />,
}));

import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const PRETZEL = "0b000000-0000-4000-8000-00000000000b";
const CHEESE = "0d000000-0000-4000-8000-00000000000d";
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
  ],
  slots: [{ start: "2026-11-20T08:00:00Z", end: "2026-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true }],
};

function renderSheet(picks, { onChange = vi.fn(), onClose = vi.fn() } = {}) {
  const view = (p) => (
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: PRODUCER }} menu={MENU} picks={p} onChange={onChange} onClose={onClose} />
    </NextIntlClientProvider>
  );
  const utils = render(view(picks));
  return { ...utils, onChange, onClose, rerenderPicks: (p) => utils.rerender(view(p)) };
}
const lines = () => screen.getAllByTestId("order-sheet-line");
const missing = (name) => he.producer.card.aria.image_missing.replace("{name}", name);

describe("OrderSheet lines (MEH-4002)", () => {
  beforeEach(() => forgetOrderDrafts());

  it("1 line, no photo: the initial cell, the unit price and the stepper at its quantity", () => {
    renderSheet({ [BREAD]: 2 });
    expect(lines()).toHaveLength(1);
    const line = lines()[0];
    expect(within(line).getByRole("img", { name: missing("חלה") })).toHaveTextContent("ח");
    expect(within(line).getByTestId("order-sheet-line-price")).toHaveTextContent("28 ₪");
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
    expect(within(photoLine).getByRole("img", { name: missing("קראנץ' בייגלה מלוח") })).toBeInTheDocument();
  });

  it("an estimated price is not printed as if it were exact", () => {
    renderSheet({ [CHEESE]: 1 });
    expect(within(lines()[0]).queryByTestId("order-sheet-line-price")).toBeNull();
  });

  it("− and + change the quantity of that line", () => {
    const { onChange } = renderSheet({ [BREAD]: 2, [PRETZEL]: 1 });
    fireEvent.click(within(lines()[0]).getByTestId("order-minus"));
    expect(onChange).toHaveBeenLastCalledWith(BREAD, 1);
    fireEvent.click(within(lines()[1]).getByTestId("order-plus"));
    expect(onChange).toHaveBeenLastCalledWith(PRETZEL, 2);
  });

  it("− on the last line takes it out and closes the sheet; with another line left it stays open", () => {
    const { onChange, onClose, rerenderPicks } = renderSheet({ [BREAD]: 1, [PRETZEL]: 1 });
    fireEvent.click(within(lines()[0]).getByTestId("order-minus"));
    expect(onChange).toHaveBeenLastCalledWith(BREAD, 0);
    rerenderPicks({ [PRETZEL]: 1 });
    expect(onClose).not.toHaveBeenCalled();
    expect(lines()).toHaveLength(1);
    fireEvent.click(within(lines()[0]).getByTestId("order-minus"));
    rerenderPicks({});
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("«×» at the top closes the sheet, and it comes before the lines", () => {
    const { onClose } = renderSheet({ [BREAD]: 1 });
    const x = screen.getByTestId("order-sheet-x");
    expect(x).toHaveAccessibleName(he.producer.detail.order_sheet.close);
    expect(x.compareDocumentPosition(screen.getByTestId("order-sheet-lines")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(x);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("the send row sits in the sticky footer at the bottom", () => {
    renderSheet({ [BREAD]: 1 });
    const footer = screen.getByTestId("order-sheet-footer");
    expect(footer.className).toMatch(/\bsticky\b/);
    expect(footer.className).toMatch(/\bbottom-0\b/);
    expect(within(footer).getByTestId("order-sheet-send")).toBeInTheDocument();
  });
});
