/**
 * MEH-3062: on the phone shell the category chips join the «סינון» / service
 * rail — one chip row over the map instead of two. The desktop panel keeps
 * them on a row of their own. Order: «סינון», categories, service chips
 * (Sapir 13/11, the /producers rail's order).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, within, fireEvent } from "@testing-library/react";
import { asDesktop, withTopBar } from "./helpers/top-bar";

import FilterChipsBar from "@/app/[locale]/map/components/FilterChipsBar";
import CitySearch from "@/components/CitySearch";
import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import Pressable from "@/components/ui/Pressable";

const show = withTopBar("/map");

vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));
// The «סינון» panel is loaded on first open (next/dynamic); here it is the real panel, at once.
vi.mock("next/dynamic", async () => {
  const { default: FilterSheet } = await import("@/components/FilterSheet");
  return { default: () => FilterSheet };
});

afterEach(() => vi.unstubAllGlobals());

describe("FilterChipsBar — one chip row on the phone (MEH-3062)", () => {
  // REUSES: __tests__/FilterChipsBarOriginTag.test.jsx:16-19 — jsdom lacks the
  // scroll methods ChipScrollRow calls on mount.
  beforeEach(() => {
    Element.prototype.scrollTo = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
  });

  const CATS = [
    { key: "all", label: "כל" },
    { key: "meat", label: "בשר ודגים" },
  ];
  const TOGGLES = [{ key: "has_delivery" }, { key: "pickup_points" }];
  const baseProps = {
    visibleCategoryChips: CATS,
    chipState: { categoryKeys: [] },
    visibleToggleChips: TOGGLES,
    onCategoryChipClick: () => {},
    onToggleChipClick: () => {},
    onSheetToggleChip: () => {},
    clearSheetFilters: () => {},
    resultCount: 0,
    activeFilterTags: [],
    resetAllFilters: () => {},
    cityFilter: "",
  };
  const meatChip = () => screen.getByRole("button", { name: /בשר ודגים/ });

  // The city and «סינון» are in the header's bar on a computer too (Sapir 26/12);
  // delivery and pickup are picked in the city dialog.
  it("computer (default): the row holds the categories alone; «סינון» in the header opens the panel", () => {
    asDesktop();
    show(<FilterChipsBar {...baseProps} />);
    const row = screen.getByTestId("map-desktop-row");
    expect(within(row).getAllByRole("button")).toHaveLength(CATS.length);
    expect(row).toContainElement(meatChip());
    expect(screen.queryByTestId("map-service-row")).toBeNull();
    expect(screen.queryByTestId("map-service-chip-has_delivery")).toBeNull();
    fireEvent.click(screen.getByTestId("header-filters-button"));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("both layouts are mounted, and only the one on screen answers the header", () => {
    asDesktop();
    show(<><FilterChipsBar {...baseProps} /><FilterChipsBar {...baseProps} singleRow /></>);
    fireEvent.click(screen.getByTestId("header-filters-button"));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("phone (singleRow): ONE rail — the categories, then the service chips, as on /producers", () => {
    show(<FilterChipsBar {...baseProps} singleRow />);
    const rail = screen.getByTestId("map-service-row");
    expect(rail).toContainElement(meatChip());
    expect(rail.className).not.toContain("mt-1");
    // Order inside the rail, in DOM (= reading) order.
    const order = [
      screen.getByTestId("header-filters-button"),
      meatChip(),
      within(rail).getByTestId("map-service-chip-has_delivery"),
    ];
    for (let i = 1; i < order.length; i += 1) {
      // DOCUMENT_POSITION_FOLLOWING = 4: order[i] comes after order[i - 1].
      expect(order[i - 1].compareDocumentPosition(order[i]) & 4, `item ${i} after item ${i - 1}`).toBe(4);
    }
    // Exactly one copy of each category chip — not both placements at once.
    expect(screen.getAllByRole("button", { name: /בשר ודגים/ })).toHaveLength(1);
  });

  it("registered header owns the open action; city search leads the sheet, not the rail", () => {
    function TestHeader() {
      const toolbar = useHeaderDiscoveryToolbar("/map");
      return toolbar && (
        <Pressable type="button" onClick={(event) => { event.currentTarget.focus(); toolbar.onOpen(); }}
          aria-expanded={toolbar.open}>
          {toolbar.scopeLabel}
        </Pressable>
      );
    }
    show(
      <>
        <TestHeader />
        <FilterChipsBar {...baseProps} singleRow scopeLabel="חיפה"
          mobileCitySearch={<CitySearch id="map-city-search-mobile" label="יישוב" value="חיפה" onChange={vi.fn()} />}
        />
      </>,
    );
    const header = screen.getByRole("button", { name: "חיפה" });
    expect(screen.queryByRole("combobox", { name: "יישוב" })).not.toBeInTheDocument();
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    const sheet = screen.getByRole("dialog");
    const city = within(sheet).getByRole("combobox", { name: "יישוב" });
    expect(city).toHaveValue("חיפה");
    expect(screen.getByTestId("map-service-row")).not.toContainElement(city);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(header).toHaveFocus();
  });

  it("phone (singleRow): the service chips are their own named group, not part of the category list", () => {
    show(<FilterChipsBar {...baseProps} singleRow />);
    const group = screen.getByRole("group", { name: "map.chip_scroll.attribute_aria" });
    expect(group).toContainElement(screen.getByTestId("map-service-chip-has_delivery"));
    expect(group).not.toContainElement(meatChip());
  });

  it("phone (singleRow): the sort is the first control inside «סינון», not on the page (MEH-3080)", () => {
    show(<FilterChipsBar {...baseProps} singleRow sortControl={<span data-testid="the-sort" />} />);
    expect(screen.queryByTestId("the-sort")).toBeNull();
    fireEvent.click(screen.getByTestId("header-filters-button"));
    const sheet = screen.getByRole("dialog");
    const sort = within(sheet).getByTestId("the-sort");
    expect(sort.compareDocumentPosition(within(sheet).getByText("filters.sheet.clear")) & 4).toBe(4);
  });

  it("phone (singleRow): a category chip still calls its handler", () => {
    const onCategoryChipClick = vi.fn();
    show(<FilterChipsBar {...baseProps} singleRow onCategoryChipClick={onCategoryChipClick} />);
    fireEvent.click(meatChip());
    expect(onCategoryChipClick).toHaveBeenCalledTimes(1);
  });
});

describe("FilterChipsBar — active services are visible above the mobile category rail", () => {
  beforeEach(() => {
    Element.prototype.scrollTo = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
  });
  const props = (chipState, singleRow) => ({
    visibleCategoryChips: [{ key: "all", label: "כל" }],
    chipState,
    visibleToggleChips: [{ key: "has_delivery" }, { key: "pickup_points" }],
    onCategoryChipClick: () => {},
    onToggleChipClick: () => {},
    onSheetToggleChip: () => {},
    clearSheetFilters: () => {},
    resultCount: 0,
    activeFilterTags: [],
    resetAllFilters: () => {},
    cityFilter: "",
    singleRow,
  });

  it("shows a selected service once, above the category rail", () => {
    show(<FilterChipsBar {...props({ categoryKeys: [], has_delivery: true }, true)} />);
    const pill = screen.getByTestId("map-active-filter-tag");
    expect(pill).toHaveAttribute("data-filter-key", "has_delivery");
    expect(screen.queryByTestId("map-service-chip-has_delivery")).toBeNull();
    expect(pill.compareDocumentPosition(screen.getByTestId("map-service-row")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("adds newly applied services to the header summary without scrolling the category rail", () => {
    const { rerender } = show(<FilterChipsBar {...props({ categoryKeys: [], has_delivery: true }, true)} />);
    Element.prototype.scrollIntoView.mockClear();
    rerender(<FilterChipsBar {...props({ categoryKeys: ["meat"], has_delivery: true, pickup_points: true }, true)} />);
    expect(screen.getAllByTestId("map-active-filter-tag").map((tag) => tag.dataset.filterKey)).toEqual(["has_delivery", "pickup_points"]);
    expect(screen.queryByTestId("map-service-chip-pickup_points")).toBeNull();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it("phone: no service chip in the gated list → no hairline", () => {
    const { container } = show(
      <FilterChipsBar {...props({ categoryKeys: [] }, true)} visibleToggleChips={[{ key: "verified" }]} />,
    );
    expect(container.querySelector("span.w-px")).toBeNull();
  });

  it("nothing lit, phone: no service chip is scrolled into view", () => {
    show(<FilterChipsBar {...props({ categoryKeys: [] }, true)} />);
    const chip = screen.getByTestId("map-service-chip-has_delivery");
    expect(Element.prototype.scrollIntoView.mock.contexts).not.toContain(chip);
  });

  it("משלוח on, desktop: no service chip on the row (it is picked in the city dialog), nothing scrolls", () => {
    show(<FilterChipsBar {...props({ categoryKeys: [], has_delivery: true }, false)} />);
    expect(screen.queryByTestId("map-service-chip-has_delivery")).toBeNull();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});
