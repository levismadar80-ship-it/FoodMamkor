/**
 * The listing pages' filters are one list, backend/app/listing_filters.py,
 * which the assistants' tools are held to
 * (tests/test_meh2109_mcp_activity_parity.py). This holds the site's side of
 * it: a chip, a sort, a date shortcut or a new searchable page that is not on
 * the list fails here, and adding it there fails the assistants' test until
 * they can ask for it too.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { WHEN_KEYS } from "@/lib/event-date-filter";
import { SEARCH_SCOPES } from "@/lib/offer-search";
import { RESCUE_FILTERS, bagType } from "@/lib/rescue-filters";
import { RESCUE_SORT_KEYS } from "@/lib/rescue-sort";
import SHARED from "@/lib/server-constants.json";

const PAGES = SHARED.listing_filters;
const chips = (...groups) => RESCUE_FILTERS.filter((f) => groups.includes(f.group)).map((f) => f.key);
const sorted = (list) => [...list].sort();
const source = (page) => readFileSync(resolve(__dirname, "../app/[locale]", page), "utf8");
const found = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1]);
/** A URL parameter a page reads -> the filter it is. */
const URL_FILTERS = { city: "city", category: "category", q: "search" };

describe("listing filters", () => {
  it("the bags page draws only chips the list names", () => {
    expect(sorted(new Set(RESCUE_FILTERS.map((f) => f.group)))).toEqual(["day", "hours", "kosher", "type", "vegan"]);
    expect(sorted(chips("day"))).toEqual(sorted(PAGES.rescue.day));
    expect(sorted(chips("hours"))).toEqual(sorted(PAGES.rescue.pickup_hours));
    expect(sorted(chips("kosher", "vegan"))).toEqual(sorted(PAGES.rescue.diet));
    expect(sorted(chips("type"))).toEqual(sorted(PAGES.rescue.bag_type));
  });

  it("the bags page sorts only by orders the list names", () => {
    expect(sorted(RESCUE_SORT_KEYS)).toEqual(sorted(PAGES.rescue.sort));
  });

  it("the group-buys page's status chips are the list's", () => {
    const keys = found(source("group-buys/GroupBuysClient.jsx"), /\{ key: "(\w+)", label: t\("status_/g);
    expect(sorted(keys)).toEqual(sorted(PAGES["group-buys"].status));
  });

  it("a filter group added to the events panel is on the list", () => {
    const groups = found(source("events/EventsClient.jsx"), /_GROUP = \["(\w+)"/g);
    expect(groups.length).toBeGreaterThan(0);
    expect(groups.filter((group) => !(group in PAGES.events))).toEqual([]);
  });

  it("a filter read from the page's address is on the list", () => {
    const text = source("events/EventsClient.jsx") + source("group-buys/GroupBuysClient.jsx");
    const params = found(text, /\bp\.get(?:All)?\("(\w+)"\)/g);
    expect(params.length).toBeGreaterThan(0);
    expect(params.filter((param) => !(URL_FILTERS[param] in PAGES.events))).toEqual([]);
  });

  it("the date shortcuts are the list's", () => {
    expect(sorted(WHEN_KEYS)).toEqual(sorted(PAGES.events.when));
    expect(sorted(WHEN_KEYS)).toEqual(sorted(PAGES.experiences.when));
  });

  it("every page the header searches is on the list", () => {
    expect(sorted(Object.keys(SEARCH_SCOPES))).toEqual(sorted(Object.keys(PAGES).map((page) => `/${page}`)));
  });

  it("a bag's type comes from the shared category map", () => {
    expect(bagType({ producer: { category_slug: "bread" } })).toBe("bakery");
    expect(bagType({ producer: { category_slug: "care" } })).toBeNull();
    expect(bagType({})).toBeNull();
  });
});
