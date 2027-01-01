// The cases the server's tests read too, built as the API sends them.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (name) => JSON.parse(readFileSync(resolve(__dirname, "../../../tests/fixtures", name), "utf8")).cases;
const agorot = (shekels) => (shekels === null ? null : Math.round(shekels * 100));
const ENDS_AT = "2027-01-02T00:00:00Z";

export const priceCases = read("product_compare_price_cases.json");
export const businessCases = read("business_now_cases.json");
export const wholeOrderCases = read("whole_order_cases.json");

/** The sale as services/product_sale.py public_sale sends it. */
function saleOf({ price_min, sizes, sale, sale_percent: percent }) {
  if (sale !== undefined) return { price_agorot: agorot(sale), regular_agorot: agorot(price_min), ends_at: ENDS_AT };
  if (percent === undefined) return null;
  const rows = sizes.map((size, i) => ({
    id: String(i),
    price_agorot: Math.floor((agorot(size.price) * (100 - percent)) / 1000) * 10,
    regular_agorot: agorot(size.price),
  }));
  const inStock = rows.filter((_row, i) => sizes[i].in_stock);
  const [lowest] = (inStock.length ? inStock : rows).toSorted((a, b) => a.price_agorot - b.price_agorot);
  return { ...lowest, percent, ends_at: ENDS_AT, sizes: rows };
}

export const productOfCase = (row) => ({
  name: "מוצר",
  price_min: row.price_min,
  price_max: row.price_max ?? null,
  price_unit: row.price_unit ?? null,
  variants: (row.sizes ?? []).map((size, i) => ({ id: String(i), name: `גודל ${i}`, price_agorot: agorot(size.price), in_stock: size.in_stock })),
  sale: saleOf(row),
});
