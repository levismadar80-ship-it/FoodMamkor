/**
 * MEH-3062: on the phone shell the category chips join the «סינון» / service
 * rail — one chip row over the map instead of two. The desktop panel keeps
 * them on a row of their own. Order: «סינון», categories, service chips
 * (Sapir 13/11, option ב — on the map people look for a kind of food first).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";

import FilterChipsBar from "@/app/[locale]/map/components/FilterChipsBar";
import CitySearch from "@/components/CitySearch";
import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";

vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));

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

  it("desktop (default): the category chips sit OUTSIDE the service rail", () => {
    render(<FilterChipsBar {...baseProps} />);
    const rail = screen.getByTestId("map-service-row");
    expect(rail).not.toContainElement(meatChip());
    expect(rail.className).toContain("mt-1");
  });

  it("phone (singleRow): ONE rail — «סינון» first, then the categories, then the service chips", () => {
    render(<FilterChipsBar {...baseProps} singleRow />);
    const rail = screen.getByTestId("map-service-row");
    expect(rail).toContainElement(meatChip());
    expect(rail.className).not.toContain("mt-1");
    // Order inside the rail, in DOM (= reading) order.
    const order = [
      screen.getByTestId("map-filters-button"),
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
        <button type="button" onClick={(event) => { event.currentTarget.focus(); toolbar.onOpen(); }}
          aria-expanded={toolbar.open}>
          {toolbar.scopeLabel}
        </button>
      );
    }
    render(
      <>
        <TestHeader />
        <FilterChipsBar {...baseProps} singleRow scopeLabel="חיפה"
          mobileCitySearch={<CitySearch id="map-city-search-mobile" label="יישוב" value="חיפה" onChange={vi.fn()} />}
        />
      </>,
    );
    const header = screen.getByRole("button", { name: "חיפה" });
    expect(screen.getByTestId("map-filters-button").parentElement).toHaveClass("hidden", "md:block");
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
    render(<FilterChipsBar {...baseProps} singleRow />);
    const group = screen.getByRole("group", { name: "map.chip_scroll.attribute_aria" });
    expect(group).toContainElement(screen.getByTestId("map-service-chip-has_delivery"));
    expect(group).not.toContainElement(meatChip());
  });

  it("phone (singleRow): a category chip still calls its handler", () => {
    const onCategoryChipClick = vi.fn();
    render(<FilterChipsBar {...baseProps} singleRow onCategoryChipClick={onCategoryChipClick} />);
    fireEvent.click(meatChip());
    expect(onCategoryChipClick).toHaveBeenCalledTimes(1);
  });
});

describe("FilterChipsBar — a lit service chip is brought into view on the phone (MEH-3062)", () => {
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

  it("משלוח on, phone: its chip is scrolled into view", () => {
    render(<FilterChipsBar {...props({ categoryKeys: [], has_delivery: true }, true)} />);
    const chip = screen.getByTestId("map-service-chip-has_delivery");
    const calls = Element.prototype.scrollIntoView.mock.contexts;
    expect(calls).toContain(chip);
  });

  it("phone: a re-render with the same lit set does not move the rail; a newly lit chip does", () => {
    const { rerender } = render(<FilterChipsBar {...props({ categoryKeys: [], has_delivery: true }, true)} />);
    Element.prototype.scrollIntoView.mockClear();
    // New chipState object, same lit set (e.g. a category toggle) → no scroll.
    rerender(<FilterChipsBar {...props({ categoryKeys: ["meat"], has_delivery: true }, true)} />);
    const delivery = screen.getByTestId("map-service-chip-has_delivery");
    expect(Element.prototype.scrollIntoView.mock.contexts).not.toContain(delivery);
    // איסוף lit on top → only that chip is brought into view.
    rerender(<FilterChipsBar {...props({ categoryKeys: ["meat"], has_delivery: true, pickup_points: true }, true)} />);
    const pickup = screen.getByTestId("map-service-chip-pickup_points");
    expect(Element.prototype.scrollIntoView.mock.contexts).toContain(pickup);
    expect(Element.prototype.scrollIntoView.mock.contexts).not.toContain(delivery);
  });

  it("משלוח on, phone: the row's mount pin to the start does not undo that scroll", () => {
    render(<FilterChipsBar {...props({ categoryKeys: [], has_delivery: true }, true)} />);
    const toolbar = screen.getByRole("toolbar");
    expect(Element.prototype.scrollTo.mock.contexts).not.toContain(toolbar);
  });

  it("phone: no service chip in the gated list → no hairline", () => {
    const { container } = render(
      <FilterChipsBar {...props({ categoryKeys: [] }, true)} visibleToggleChips={[{ key: "verified" }]} />,
    );
    expect(container.querySelector("span.w-px")).toBeNull();
  });

  it("nothing lit, phone: no service chip is scrolled into view", () => {
    render(<FilterChipsBar {...props({ categoryKeys: [] }, true)} />);
    const chip = screen.getByTestId("map-service-chip-has_delivery");
    expect(Element.prototype.scrollIntoView.mock.contexts).not.toContain(chip);
  });

  it("משלוח on, desktop: unchanged — no scroll (the chips are already in view)", () => {
    render(<FilterChipsBar {...props({ categoryKeys: [], has_delivery: true }, false)} />);
    const chip = screen.getByTestId("map-service-chip-has_delivery");
    expect(Element.prototype.scrollIntoView.mock.contexts).not.toContain(chip);
  });
});
