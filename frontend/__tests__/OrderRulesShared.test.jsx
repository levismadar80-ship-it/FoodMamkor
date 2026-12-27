/**
 * Rules the browser and the server each compute, held to one list of cases
 * (Refs MEH-4467). The same files are read by tests/test_order_cutoffs.py,
 * tests/test_group_buy_pricing.py and tests/test_meh3592_group_buy_capacity.py, so changing one side alone turns red.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key, values) => (values ? `${key}|${values.total ?? ""}` : key) }));

import GroupBuyLineTotal from "@/components/group-buy/GroupBuyLineTotal";
import { groupBuyJoinState } from "@/lib/group-buy-join";
import { cutoffOfRow, cutoffPassed } from "@/lib/next-delivery";
import { formatPrice } from "@/lib/utils";

// Fixtures, not source text: the cases the backend tests read.
const casesOf = (name) => JSON.parse(readFileSync(resolve(__dirname, `../../tests/fixtures/${name}.json`), "utf8")).cases;

describe("the order deadline", () => {
  it.each(casesOf("order_cutoff_cases").map((c) => [c.name, c]))("%s", (_name, c) => {
    const cutoff = c.cutoff ? cutoffOfRow({ order_cutoff_day: c.cutoff[0], order_cutoff_time: c.cutoff[1] }) : null;
    expect(cutoffPassed(c.start, cutoff, new Date(c.now))).toBe(c.passed);
  });
});

describe("the price of a group buy unit", () => {
  it.each(casesOf("group_buy_unit_price_cases").map((c) => [c.name, c]))("%s", (_name, c) => {
    const reached = (c.tiers || []).filter(([units]) => c.committed >= units).pop();
    const gb = {
      price_per_unit_group: c.group,
      price_tiers: (c.tiers || []).map(([min_units, price]) => ({ min_units, price })),
      current_unit_price: reached ? reached[1] : c.group, // sent by the server
      final_price_per_unit: c.final,
      bulk_min_units: c.bulk?.[0] ?? null,
      bulk_price_per_unit: c.bulk?.[1] ?? null,
    };
    render(<GroupBuyLineTotal gb={gb} quantity={c.quantity} />);
    expect(screen.getByTestId("group-buy-line-total").textContent).toBe(`line_total|${formatPrice(c.unit * c.quantity)}`);
  });
});

describe("joining a group buy", () => {
  it.each(casesOf("group_buy_join_cases").map((c) => [c.name, c]))("%s", (_name, c) => {
    const now = new Date("2026-12-26T10:00:00Z");
    const gb = {
      status: c.status,
      deadline: new Date(now.getTime() + c.hours * 3600 * 1000).toISOString().slice(0, 19),
      joins_closed: c.closed,
      max_participants: c.max_people,
      commits_count: c.joined,
      outside_participants: c.outside[0],
      units_left: c.max_units === null ? null : Math.max(0, c.max_units - c.joined - c.outside[1]), // sent by the server
    };
    expect(groupBuyJoinState(gb, now)).toBe(c.state);
  });
});
