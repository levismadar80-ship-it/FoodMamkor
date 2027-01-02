/**
 * MEH-4821: a sum or a yes/no that both the site and the server work out has
 * one answer. tests/test_meh4821_one_calculation.py reads the same files, so a
 * change on one side fails on the other.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { matchDeliveryCity } from "@/components/DeliveryChecker";
import { choiceValid, countsOf, optionsAgorot } from "@/lib/dish-choice";
import { isDeliveryOnlyGroup } from "@/lib/group-buy-pickup";
import { toPayAgorot } from "@/lib/product-orders";

// Fixtures, not source text: the same cases the backend test reads.
/** @param {string} file */
const cases = (file) =>
  JSON.parse(readFileSync(resolve(__dirname, "../../tests/fixtures", file), "utf8")).cases.map((/** @type {any} */ c) => [c.name, c]);

describe("what the buyer pays", () => {
  it.each(cases("order_to_pay_cases.json"))("%s", (_name, c) => {
    expect(toPayAgorot(c)).toBe(c.to_pay);
  });
});

describe("a group with no pickup", () => {
  it.each(cases("group_buy_delivery_only_cases.json"))("%s", (_name, c) => {
    expect(isDeliveryOnlyGroup(c)).toBe(c.delivery_only);
  });
});

describe("does it deliver to a town, and for how much", () => {
  it.each(cases("delivery_town_cases.json"))("%s", (_name, c) => {
    const answer = matchDeliveryCity({ city: c.city, nationwide: c.nationwide, excluded: c.excluded, areas: c.areas });
    const served = answer?.status !== "no";
    expect(served).toBe(c.served);
    expect(served ? answer?.area?.delivery_fee ?? c.delivery_fee : null).toBe(c.fee);
  });
});

describe("a choice of add-ons", () => {
  it.each(cases("dish_option_cases.json"))("%s", (_name, c) => {
    const allowed = choiceValid(c.groups, c.option_ids);
    expect(allowed ? optionsAgorot(c.groups, countsOf(c.option_ids), c.size) : null).toBe(c.extra_agorot);
  });
});
