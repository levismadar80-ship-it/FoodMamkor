import { describe, it, expect } from "vitest";
import { resolveCategoryParams } from "@/lib/category-param";

const CATS = [{ id: "7", slug: "bakery" }, { id: "9", slug: "honey" }];

describe("resolveCategoryParams (review 15/12: ?category=bakery showed 0 under «כל הקטגוריות»)", () => {
  it("a known slug becomes its id", () => {
    expect(resolveCategoryParams(["bakery"], CATS)).toEqual({ ids: ["7"], changed: true });
  });
  it("an unknown value is dropped", () => {
    expect(resolveCategoryParams(["nope", "9"], CATS)).toEqual({ ids: ["9"], changed: true });
  });
  it("real ids stay as they are", () => {
    expect(resolveCategoryParams(["7", "9"], CATS)).toEqual({ ids: ["7", "9"], changed: false });
  });
  it("without a category list nothing is touched (fail-open)", () => {
    expect(resolveCategoryParams(["bakery"], null)).toEqual({ ids: ["bakery"], changed: false });
  });
});
