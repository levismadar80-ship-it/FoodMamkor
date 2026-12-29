/**
 * MEH-2975, MEH-4467 — where «הזדמנויות» in the bottom bar lands.
 */
import { describe, expect, it } from "vitest";

import { HUB_TABS } from "@/components/ListingHubTabs";
import { HUB_GROUPS, HUB_LANDING_ORDER, hubGroupOf, isHubPath, opportunitiesHref } from "@/lib/hub-landing";

describe("opportunitiesHref", () => {
  // Group buys and surprise bags first, events and experiences after them.
  it.each([
    [{ events: true }, "/events"],
    [{ experiences: true }, "/experiences"],
    [{ groupBuys: true }, "/group-buys"],
    [{ rescue: true }, "/rescue"],
    [{ events: true, experiences: true, groupBuys: true, rescue: true }, "/group-buys"],
    [{ events: true, experiences: true, rescue: true }, "/rescue"],
    [{ events: true, experiences: true }, "/events"],
    // Loading, the backend unreachable, or nothing open today: the tab stays.
    [{}, "/experiences"],
    [{ events: false, experiences: false, groupBuys: false, rescue: false }, "/experiences"],
  ])("%j → %s", (supply, href) => {
    expect(opportunitiesHref(supply)).toBe(href);
  });

  // The landing order is a second copy of the tab row's order. If a tab is
  // added, removed or moved there, this goes red instead of the link quietly
  // skipping it.
  it("follows the tab row: same routes, same order", () => {
    expect(HUB_LANDING_ORDER.map((entry) => entry.href)).toEqual(HUB_TABS.map((tab) => tab.href));
    expect(HUB_LANDING_ORDER.map((entry) => entry.gate)).toEqual(HUB_TABS.map((tab) => tab.value));
    expect(HUB_LANDING_ORDER.map((entry) => entry.group)).toEqual(HUB_TABS.map((tab) => tab.group));
  });

  it.each(["/events", "/events/12", "/experiences", "/group-buys/7", "/rescue"])("%s is a hub path", (path) => {
    expect(isHubPath(path)).toBe(true);
  });

  // A shared prefix is not the hub: these are business slugs or other pages.
  it.each(["/eventsx", "/rescued", "/about", "/", "", null, undefined])("%j is not a hub path", (path) => {
    expect(isHubPath(path)).toBe(false);
  });

  it("maps each tab value to its group", () => {
    const { whatsOn, opportunities } = HUB_GROUPS;
    expect(["events", "experiences", "groupBuys", "rescue", "nope"].map(hubGroupOf)).toEqual([
      whatsOn,
      whatsOn,
      opportunities,
      opportunities,
      null,
    ]);
  });
});
