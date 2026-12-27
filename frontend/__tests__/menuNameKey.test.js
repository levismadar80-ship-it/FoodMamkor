// The browser's duplicate key for a product name follows the server's
// (services/product_import.py _name_key): both read one case file.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { menuNameKey } from "@/lib/menu-batches";

const CASES = JSON.parse(readFileSync(resolve(__dirname, "../../tests/fixtures/product_name_key_cases.json"), "utf-8"));

describe("menuNameKey", () => {
  it.each(CASES.same)("one product: %s / %s", (a, b) => {
    expect(menuNameKey(a)).toBe(menuNameKey(b));
  });
  it.each(CASES.different)("two products: %s / %s", (a, b) => {
    expect(menuNameKey(a)).not.toBe(menuNameKey(b));
  });
});
