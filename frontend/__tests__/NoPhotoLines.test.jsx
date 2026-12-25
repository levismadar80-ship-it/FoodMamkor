/**
 * MEH-4467 — an order list with no photo at all is text rows: no letter squares.
 * One photo keeps a cell on every line, so the names start at one edge.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import OrderSheetLines from "@/components/public/OrderSheetLines";

const product = (id, image_url) => ({ id, name: `מוצר ${id}`, price_min: 20, price_max: 20, image_url });
const show = (products) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheetLines
        picks={Object.fromEntries(products.map((p) => [p.id, 1]))}
        byId={new Map(products.map((p) => [p.id, p]))}
        onChange={() => {}}
      />
    </NextIntlClientProvider>,
  );

describe("order lines without photos", () => {
  it("draws no cell when nothing has a photo", () => {
    show([product("a", null), product("b", null)]);
    expect(screen.queryAllByTestId("product-thumb")).toHaveLength(0);
  });

  it("keeps a cell on every line when one has a photo", () => {
    show([product("a", "https://res.cloudinary.com/demo/image/upload/a.jpg"), product("b", null)]);
    expect(screen.getAllByTestId("product-thumb")).toHaveLength(2);
  });
});
