import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import { Activity, StrictMode } from "react";
import FilterSheet from "@/components/FilterSheet";
import { TOGGLE_CHIPS } from "@/lib/map-chips";

// MEH-1075 / MEH-1423 / MEH-1478 / MEH-1507 / MEH-2169: FilterSheet — the grouped
// filter surface mounted by /map and /producers.
// Covers: closed/open render (3 group headers), shared-state toggle (aria-checked),
// the live apply label (incl. zero state with clear link + apply still enabled),
// and the close paths (Escape / backdrop) + focus-into-sheet on open.
// MEH-1468: the sheet-only badge-count helper (countActiveSheetOnlyFilters) test
// was removed here — the helper was deleted (MEH-1368 replaced it with the inline
// "· N" count from useMapFilters.activeAttributeCount).
//
// MEH-2169 changed WHERE the MEH-1507 disclosure is painted, so the assertions
// below moved with it rather than being dropped — that distinction is the point
// of the "disclosure did not disappear" block:
//   · the 5 diet subtexts   → ONE group-level scope line, and the diet axes render
//                             as a 2-col pill grid (still role="switch")
//   · every other subtext   → an ⓘ beside the row (MEH-2169), then printed
//                             under the label again (MEH-4237)
//   · has_delivery          → still nothing, still asserted absent

// Namespace-less t() that returns the key; interpolated values are appended
// as `key#value` so the apply-count assertions can target them.
vi.mock("@/lib/use-chip-copy", async () => (await import("./helpers/he-chip-copy")).chipCopyMock);
vi.mock("@/lib/use-badge-copy", async () => (await import("./helpers/he-badge-copy")).badgeCopyMock);
vi.mock("next-intl", () => ({
  useTranslations: () => (key, values) =>
    values?.label ? `${key} ${values.label}`
      : values && values.count !== undefined ? `${key}#${values.count}` : key,
}));

const ALL_OFF = {
  categoryKeys: [], // MEH-1465: /map category state is a multi-select array now.
  // MEH-1259: organic removed from the /map FilterSheet toggle set.
  has_delivery: false,
  pickup_points: false, // MEH-2046
  verified: false,
  open_for_orders_now: false, // MEH-2131
  kosher: false,
  grass_fed: false,
  vegan: false,
  vegetarian: false,
  gluten_free: false,
  lactose_free: false,
  no_added_sugar: false,
};

function renderSheet(overrides = {}) {
  const props = {
    open: true,
    onClose: vi.fn(),
    chipState: ALL_OFF,
    onToggleChip: vi.fn(),
    resultCount: 12,
    onClearAll: vi.fn(),
    ...overrides,
  };
  const utils = render(<FilterSheet {...props} />);
  return { props, ...utils };
}

describe("FilterSheet (MEH-1075)", () => {
  it("renders nothing when closed", () => {
    const { container } = renderSheet({ open: false });
    expect(container).toBeEmptyDOMElement();
  });

  // Sapir 28/12: the long lists that matter to a few stand closed behind their
  // heading. 0 on × many on, closed × open, and one that came with a link.
  describe("the closed topics (MEH-4467)", () => {
    const fold = () => screen.getByTestId("filter-fold-supervisor");
    const landa = () => screen.getByTestId("chip-supervisor_landa");

    it("closed with nothing on; a tap opens every choice, and the line waits behind its ⓘ", () => {
      renderSheet();
      expect(fold()).toHaveAttribute("aria-expanded", "false");
      expect(fold()).toHaveTextContent(/^filters\.sheet\.group_supervisor$/);
      expect(landa()).not.toBeVisible();
      expect(screen.queryByTestId("filter-supervisor-note-info")).toBeNull();
      fireEvent.click(fold());
      expect(fold()).toHaveAttribute("aria-expanded", "true");
      const all = TOGGLE_CHIPS.filter((c) => c.group === "supervisor").length;
      expect(within(screen.getByTestId("filter-group-supervisor")).getAllByRole("switch")).toHaveLength(all);
      const note = screen.getByTestId("filter-supervisor-note");
      expect(landa().getAttribute("aria-describedby").split(" ")).toContain("filter-supervisor-note");
      expect(note).not.toBeVisible();
      fireEvent.click(screen.getByTestId("filter-supervisor-note-info"));
      expect(note).toBeVisible();
      fireEvent.click(fold());
      expect(landa()).not.toBeVisible();
      expect(note).not.toBeVisible();
    });

    it("a choice that is on opens it, with the line; closed by hand, the heading says how many are on", () => {
      renderSheet({ chipState: { ...ALL_OFF, supervisor_landa: true, supervisor_tzohar: true } });
      expect(landa()).toBeVisible();
      expect(screen.getByTestId("filter-supervisor-note")).toBeVisible();
      fireEvent.click(fold());
      expect(landa()).not.toBeVisible();
      expect(screen.getByTestId("filter-supervisor-note")).not.toBeVisible();
      expect(fold()).toHaveTextContent(/\(2\)$/);
    });

    it("the last choice turned off leaves it open, so the row the focus is on stays", () => {
      const { props, rerender } = renderSheet({ chipState: { ...ALL_OFF, supervisor_landa: true } });
      fireEvent.click(landa());
      rerender(<FilterSheet {...props} chipState={ALL_OFF} />);
      expect(landa()).toBeVisible();
      expect(landa()).toHaveAttribute("aria-checked", "false");
    });
  });

  // MEH-4467: the list rows do not say which allergens or prices a business
  // has, so these choices are offered by the server's numbers alone.
  it("with the page's sort inside, the phone title names it; without one it stays the filters' own", () => {
    const { unmount } = renderSheet({ leading: <div>sort</div> });
    expect(screen.getByText("filters.sheet.title_with_sort")).toHaveClass("lg:hidden");
    expect(screen.getByText("filters.sheet.title")).toHaveClass("hidden", "lg:inline");
    unmount();
    renderSheet();
    expect(screen.queryByText("filters.sheet.title_with_sort")).toBeNull();
  });

  describe("choices only the server's numbers bring in", () => {
    const counts = { "allergen_free:sesame": 3, "allergen_free:milk": 0, "price_up_to:30": 9 };

    it("no numbers: neither the allergens nor a price is there", () => {
      renderSheet();
      expect(screen.queryByText("filters.sheet.group_allergens")).toBeNull();
      expect(screen.queryByTestId("chip-price_30")).toBeNull();
    });

    it("only a choice that leaves a business is offered; the allergens open with the line that says to check", () => {
      renderSheet({ optionCounts: counts });
      fireEvent.click(screen.getByTestId("filter-fold-quality"));
      expect(screen.getByRole("switch", { name: "מוצר עד 30\u00a0₪" })).toBeVisible();
      expect(screen.queryByTestId("chip-price_50")).toBeNull();
      expect(screen.queryByTestId("chip-no_milk")).toBeNull();
      expect(screen.getByTestId("allergen-note")).not.toBeVisible();
      fireEvent.click(screen.getByTestId("filter-fold-allergens"));
      expect(screen.getByRole("switch", { name: "ללא שומשום" })).toBeVisible();
      expect(screen.getByTestId("allergen-note")).toBeVisible();
      expect(screen.getByTestId("chip-no_sesame").getAttribute("aria-describedby").split(" ")).toContain("filter-allergens-note");
    });

    it("the less common allergens wait behind «עוד אלרגיות»; alone, they are simply there", () => {
      const { unmount } = renderSheet({ optionCounts: { ...counts, "allergen_free:lupin": 2 } });
      fireEvent.click(screen.getByTestId("filter-fold-allergens"));
      expect(screen.getByTestId("chip-no_sesame")).toBeVisible();
      expect(screen.getByTestId("chip-no_lupin")).not.toBeVisible();
      fireEvent.click(screen.getByTestId("filter-more-allergens"));
      expect(screen.getByTestId("chip-no_lupin")).toBeVisible();
      unmount();
      const { unmount: unmountSecond } = renderSheet({ optionCounts: counts });
      fireEvent.click(screen.getByTestId("filter-fold-allergens"));
      expect(screen.queryByTestId("filter-more-allergens")).toBeNull();
      unmountSecond();
      renderSheet({ optionCounts: { "allergen_free:lupin": 2 } });
      fireEvent.click(screen.getByTestId("filter-fold-allergens"));
      expect(screen.getByTestId("chip-no_lupin")).toBeVisible();
      expect(screen.queryByTestId("filter-more-allergens")).toBeNull();
    });

    it("one of them that came on with a link is in sight and can be switched off", () => {
      renderSheet({ optionCounts: counts, chipState: { ...ALL_OFF, no_lupin: true } });
      expect(screen.getByTestId("chip-no_lupin")).toBeVisible();
    });

    it("once offered, they stay when the numbers go, and so does one just switched off", () => {
      const { props, rerender } = renderSheet({ optionCounts: counts });
      rerender(<FilterSheet {...props} optionCounts={null} />);
      expect(screen.getByTestId("chip-price_30")).toBeInTheDocument();
      expect(screen.queryByTestId("chip-price_50")).toBeNull();
      rerender(<FilterSheet {...props} optionCounts={null} chipState={{ ...ALL_OFF, price_50: true }} />);
      rerender(<FilterSheet {...props} optionCounts={null} chipState={ALL_OFF} />);
      expect(screen.getByTestId("chip-price_50")).toBeInTheDocument();
    });

    it("numbers that come after the panel gave up waiting bring nothing in until it opens again", () => {
      vi.useFakeTimers();
      try {
        const { props, rerender } = renderSheet({ optionCounts: null, optionCountsSettled: false });
        act(() => vi.advanceTimersByTime(10_000));
        rerender(<FilterSheet {...props} optionCounts={counts} optionCountsSettled />);
        expect(screen.queryByTestId("chip-price_30")).toBeNull();
        rerender(<FilterSheet {...props} optionCounts={counts} optionCountsSettled open={false} />);
        rerender(<FilterSheet {...props} optionCounts={counts} optionCountsSettled />);
        expect(screen.getByTestId("chip-price_30")).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it("one that came on with a link stays without numbers, so it can be switched off", () => {
      renderSheet({ chipState: { ...ALL_OFF, no_milk: true } });
      expect(screen.getByRole("switch", { name: "ללא חלב" })).toHaveAttribute("aria-checked", "true");
    });
  });

  it("what rules a business out stands open; what only narrows waits closed", () => {
    renderSheet({ optionCounts: null });
    for (const key of ["has_delivery", "kosher", "vegan"]) expect(screen.getByTestId(`chip-${key}`), key).toBeVisible();
    for (const [group, key] of [["cuisine", "cuisine_italian"], ["quality", "verified"]]) {
      expect(screen.getByTestId(`chip-${key}`), key).not.toBeVisible();
      fireEvent.click(screen.getByTestId(`filter-fold-${group}`));
      expect(screen.getByTestId(`chip-${key}`), key).toBeVisible();
    }
  });

  it("no supervising body: no heading and no line", () => {
    renderSheet({ chips: TOGGLE_CHIPS.filter((c) => c.group !== "supervisor") });
    expect(screen.queryByText("filters.sheet.group_supervisor")).toBeNull();
    expect(screen.queryByTestId("filter-supervisor-note")).toBeNull();
  });

  it("renders title, the 3 group headers, and every toggle as role=switch when open", () => {
    // MEH-1259: "אורגני" toggle removed. MEH-2169: the diet axes are a 2-col pill
    // GRID again, but they keep role="switch" + aria-checked — the visual form
    // changed, the ARIA vocabulary did not. That is asserted here rather than
    // assumed because __tests__/ProducersFilterSheet.test.jsx:203 reads
    // aria-checked off chip-gluten_free on the /producers mount of this same
    // component; had MEH-2169 copied MEH-1478's aria-pressed, that file would
    // have gone red from a change in a file it does not import.
    renderSheet();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("filters.sheet.title")).toBeInTheDocument();
    // MEH-4237: headings in this exact order — the two fulfilment questions
    // first, the map-only offers last — and events share the offers heading.
    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([
      "filters.sheet.group_when", // MEH-3080 (22/12): «מתי?» opens the panel
      "filters.sheet.group_service", // …and ordering shares its heading
      "filters.sheet.group_kashrut", // MEH-4467
      "filters.sheet.group_diet",
      "filters.sheet.group_supervisor", // a topic of its own, never under kashrut
      "filters.sheet.group_cuisine", // MEH-4368
      "filters.sheet.group_quality",
      "filters.sheet.group_offers",
    ]);
    // Labels stay literal (a copy lock — MEH-1418 renamed one of these and this
    // roster is what would catch the next such rename).
    const LABELS = [
      // MEH-3824: the map's offer switches (Sapir approved the words 25/11).
      "סלי הפתעה",
      "קבוצות רכישה",
      "אירועים",
      "חוויות",
      // diet — pills (MEH-2169). MEH-1508 chunk 3ב-2: the §6.6 rename. The two
      // 100% axes it added beside them left the sheet in MEH-2677.
      "מתאים לטבעונים",
      "מתאים לצמחונים",
      "ללא גלוטן",
      "ללא לקטוז",
      "ללא סוכר מוסף",
      // cuisine — pills (MEH-4368, Sapir 06/12).
      "מזרחי",
      "ים תיכוני",
      "ישראלי עכשווי",
      "תימני",
      "אשכנזי",
      "אסייתי",
      "איטלקי",
      "מטבח עולם",
      // quality
      "כשרות מאומתת",
      "בלי תעודת כשרות", // MEH-4476
      "גראס פד",
      // supervisor (MEH-4467): who supervises, not a kosher claim.
      "בד״ץ העדה החרדית",
      "בד״ץ בית יוסף",
      "הרב לנדא",
      "הרב רובין",
      "יורה דעה (הרב מחפוד)",
      "בד״ץ שארית ישראל",
      "בד״ץ חתם סופר",
      "בד״ץ קהילות",
      "בד״ץ בעלז",
      "צהר",
      // service. MEH-1418: "מאומתים" → "רישוי מאומת"; MEH-2214: → "מאומת".
      "מאומת",
      "משלוח",
      "איסוף עצמי",
      "משלוח לכל הארץ", // MEH-4467
      "כניסה נגישה", // MEH-4467
      "דירוג 4 ומעלה", // MEH-4467
      "משלוח חינם", // MEH-4074
      "הזמנה במהמקור", // MEH-4000
      "פתוח בשבת", // MEH-4475
      "פתוחים להזמנות עכשיו",
    ];
    for (const heading of screen.getAllByTestId(/^filter-fold-/)) fireEvent.click(heading);
    for (const label of LABELS) {
      expect(screen.getByRole("switch", { name: label })).toHaveAttribute(
        "aria-checked",
        "false",
      );
    }
    // Exactly this many, not "at least" — the loop above proves each listed axis
    // is present and says nothing about a TWELFTH one. With this line, adding a
    // /map axis without adding it to the roster reds the test instead of passing
    // through a check that reads like full coverage (.claude/rules/testing.md).
    expect(screen.getAllByRole("switch")).toHaveLength(LABELS.length);
    expect(screen.queryByRole("switch", { name: "אורגני" })).not.toBeInTheDocument();
  });

  // MEH-2169 — the MEH-1507 disclosure survived the compaction. This is the block
  // that proves it, because "we shrank the sheet" and "we deleted the scope
  // disclosure" produce the same height number and only this tells them apart.
  //
  // What changed: the five diet subtexts became ONE group line; every other
  // subtext became an ⓘ tap-Popover. What did NOT change: the resolution order in
  // chipSubtext() (contract subtext → BADGE_CONFIG tooltip → nothing), so
  // has_delivery still discloses nothing and still has no ⓘ.
  describe("MEH-1507 disclosure, relocated by MEH-2169", () => {
    it("says the diet scope ONCE at group level, and not per pill", () => {
      renderSheet();
      expect(screen.getByText("filters.sheet.diet_scope")).toBeInTheDocument();
      // The five per-pill paragraphs are gone. Asserted by their LOCKED strings,
      // not by counting <p> elements: a count would pass if the copy silently
      // changed, and these exact sentences are what MEH-1507 locked.
      for (const gone of [
        "בתי עסק עם מוצרים טבעוניים בקטלוג",
        "בתי עסק עם מוצרים צמחוניים בקטלוג",
        "בתי עסק עם מוצרים ללא גלוטן בקטלוג",
        "בתי עסק עם מוצרים ללא לקטוז בקטלוג",
        "בתי עסק עם מוצרים ללא סוכר מוסף בקטלוג",
      ]) {
        expect(screen.queryByText(gone)).not.toBeInTheDocument();
      }
      // ...and no diet pill grew an ⓘ of its own (the group line is the disclosure).
      for (const key of ["vegan", "vegetarian", "gluten_free", "lactose_free", "no_added_sugar"]) {
        expect(screen.queryByTestId(`chip-${key}-info`)).not.toBeInTheDocument();
      }
    });

    // Sapir 23/12: each explanation is behind an ⓘ, closed by default. The
    // switch is described by it either way, and the ⓘ never filters.
    it("keeps each explanation behind an ⓘ that opens in place and never filters", () => {
      const { props } = renderSheet();
      fireEvent.click(screen.getByTestId("filter-fold-quality"));
      const DISCLOSURES = [
        ["free_delivery", "חינם תמיד, או החל מסכום שמופיע בעמוד בית העסק"],
        ["site_orders", "בתי עסק שאפשר לשלוח להם הזמנה ישירות מעמוד בית העסק"],
        ["grass_fed", "לפי הצהרת בית העסק"],
        ["open_for_orders_now", "בתי עסק שחלון ההזמנות שהגדירו פתוח ברגע זה"],
        // MEH-4237: the badge tooltips' closing period is dropped in a line.
        ["kosher", "בית העסק הציג תעודת כשרות"],
        ["verified", "בית העסק הציג מסמך רישוי או אישור פטור רשמי"],
      ];
      for (const [key, text] of DISCLOSURES) {
        const line = screen.getByTestId(`chip-subtext-${key}`);
        const info = screen.getByTestId(`chip-${key}-info`);
        const row = screen.getByTestId(`chip-${key}`);
        expect(line.textContent, key).toBe(text);
        expect(line, key).not.toBeVisible();
        expect(row, key).toHaveAccessibleDescription(text);
        expect(row.contains(info), key).toBe(false);
        // The ⓘ names what it explains, so a list of them can be told apart.
        expect(info, key).toHaveAccessibleName(`filters.sheet.info_aria ${row.textContent}`);
        fireEvent.click(info);
        expect(line, key).toBeVisible();
        expect(info, key).toHaveAttribute("aria-expanded", "true");
        fireEvent.click(info);
        expect(line, key).not.toBeVisible();
      }
      expect(props.onToggleChip).not.toHaveBeenCalled();
    });

    it("gives no ⓘ to a choice whose label says it all", () => {
      renderSheet();
      for (const key of ["pickup_points", "has_delivery", "open_saturday", "vegan"]) {
        expect(screen.getByTestId(`chip-${key}`), key).toBeInTheDocument();
        expect(screen.queryByTestId(`chip-${key}-info`), key).not.toBeInTheDocument();
        expect(screen.queryByTestId(`chip-subtext-${key}`), key).not.toBeInTheDocument();
      }
    });

    // MEH-2677 (Sapir 05/11): the whole-business pair («טבעוני» / «צמחוני»)
    // read as a duplicate of «מתאים ל…» and left the sheet — one chip per diet.
    // The card badge still carries the declaration.
    it("offers no whole-business diet pill — one chip per diet", () => {
      renderSheet();
      for (const key of ["vegan_all", "vegetarian_all"]) {
        expect(screen.queryByTestId(`chip-${key}`), key).not.toBeInTheDocument();
        expect(screen.queryByTestId(`chip-${key}-info`), key).not.toBeInTheDocument();
      }
      for (const key of ["vegan", "vegetarian"]) {
        expect(screen.getByTestId(`chip-${key}`), key).toBeInTheDocument();
      }
      expect(screen.queryByRole("button", { name: "לפי הצהרת בית העסק" })).not.toBeInTheDocument();
    });

    // MEH-4237: a business-scope diet pill (none ships today, MEH-2677) carries
    // its evidence behind its ⓘ and is described by it.
    it("describes a business-scope diet pill by the line behind its ⓘ", () => {
      renderSheet({
        chips: [{ key: "vegan_all", group: "diet", scope: "business", label: "טבעוני", subtext: "לפי הצהרת בית העסק" }],
      });
      const pill = screen.getByRole("switch", { name: "טבעוני" });
      expect(pill).toHaveAccessibleDescription("לפי הצהרת בית העסק");
      expect(screen.getByTestId("chip-subtext-vegan_all")).toHaveTextContent("לפי הצהרת בית העסק");
    });

    it("gives has_delivery no explanation line — it has nothing to disclose", () => {
      renderSheet();
      expect(screen.getByRole("switch", { name: "משלוח" })).toBeInTheDocument();
      expect(screen.queryByTestId("chip-subtext-has_delivery")).not.toBeInTheDocument();
    });

    it("keeps the explanation OUT of the switch's accessible name", () => {
      renderSheet();
      fireEvent.click(screen.getByTestId("filter-fold-quality"));
      // The name is the label alone (exact match); the line below is the
      // description. No button is nested inside the switch.
      const row = screen.getByRole("switch", { name: "מאומת" });
      expect(row.querySelector("button")).toBeNull();
      expect(screen.getByRole("switch", { name: "כשרות מאומתת" })).toBeInTheDocument();
    });
  });

  // MEH-4237 (5-state rule): the merged offers group, by what it holds.
  describe("offers heading (events share it)", () => {
    const row = (key, group) => ({ key, group, scope: "business", label: key });
    it("renders the offers heading over events alone", () => {
      renderSheet({ chips: [row("event", "happenings"), row("experience", "happenings")] });
      // It only narrows, so it waits closed like the others (FOLDED_GROUPS).
      expect(screen.queryAllByRole("switch")).toHaveLength(0);
      fireEvent.click(screen.getByTestId("filter-fold-offers"));
      expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
        "filters.sheet.group_offers",
      ]);
      expect(screen.getAllByRole("switch")).toHaveLength(2);
    });
    it("renders one heading for offers and events together", () => {
      renderSheet({ chips: [row("rescue_today", "offers"), row("event", "happenings")] });
      fireEvent.click(screen.getByTestId("filter-fold-offers"));
      expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(1);
      expect(screen.getAllByRole("switch")).toHaveLength(2);
    });
    it("renders no offers heading when neither is offered (/producers)", () => {
      renderSheet({ chips: [row("has_delivery", "service")] });
      expect(screen.queryByText("filters.sheet.group_offers")).not.toBeInTheDocument();
      expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(1);
    });
  });

  it("toggling a diet / trust row calls onToggleChip; aria-checked mirrors chipState", () => {
    const { props } = renderSheet({
      chipState: { ...ALL_OFF, vegan: true },
    });
    // MEH-2169: diet toggles are role="switch" PILLS writing shared state.
    fireEvent.click(screen.getByTestId("filter-fold-quality"));
    const veganRow = screen.getByRole("switch", { name: "מתאים לטבעונים" });
    expect(veganRow).toHaveAttribute("aria-checked", "true");
    // MEH-1259: was the organic chip (removed) — grass_fed is the other quality toggle.
    expect(screen.getByRole("switch", { name: "גראס פד" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    fireEvent.click(screen.getByRole("switch", { name: "ללא גלוטן" }));
    expect(props.onToggleChip).toHaveBeenCalledWith("gluten_free");
  });

  it("apply button shows the live result count and closes the sheet", () => {
    const { props } = renderSheet({ resultCount: 7 });
    const apply = screen.getByRole("button", { name: "filters.sheet.apply#7" });
    fireEvent.click(apply);
    expect(props.onClose).toHaveBeenCalled();
  });

  // MEH-2169: filters apply LIVE, so the count is the only thing on this surface
  // that moves when a toggle flips. Without a live region that feedback is
  // sighted-only.
  it("announces the apply count as a polite live region that updates in place", () => {
    const { props, rerender } = renderSheet({ resultCount: 7 });
    const live = screen.getByText("filters.sheet.apply#7");
    expect(live).toHaveAttribute("aria-live", "polite");

    // The region must be UPDATED, not replaced. A live region only announces if
    // the same node's contents change — remount it and assistive tech says
    // nothing, while every static assertion above still passes. Identity is
    // therefore the assertion, and it is what distinguishes this from a
    // decorative attribute.
    rerender(<FilterSheet {...props} resultCount={4} />);
    expect(screen.getByText("filters.sheet.apply#4")).toBe(live);
  });

  it("zero state: apply shows count 0 and stays enabled; clear link resets sheet filters", () => {
    const { props } = renderSheet({ resultCount: 0 });
    const apply = screen.getByRole("button", { name: "filters.sheet.apply#0" });
    expect(apply).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "filters.sheet.clear" }));
    expect(props.onClearAll).toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("Escape and backdrop click both close the sheet", () => {
    const { props } = renderSheet();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    // MEH-3271: the visible ✕ shares the label; the backdrop is first in DOM.
    fireEvent.click(screen.getAllByLabelText("filters.sheet.close_aria")[0]);
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  it("moves focus into the sheet on open", () => {
    renderSheet();
    const dialog = screen.getByRole("dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  // PR #1565 review regression: FilterChipsBar re-renders on every chipState
  // change; a new onClose ref + a single [open, onClose] effect used to tear
  // down the focus capture and yank focus back to the first chip mid-
  // interaction. Focus capture now keys on [open] only.
  it("keeps focus in place when the caller re-renders with a new onClose ref", () => {
    const { rerender, props } = renderSheet();
    // MEH-2169: gluten_free is a diet role="switch" pill in the 2-col grid.
    const glutenFree = screen.getByRole("switch", { name: "ללא גלוטן" });
    glutenFree.focus();
    rerender(
      <FilterSheet
        {...props}
        chipState={{ ...ALL_OFF, gluten_free: true }}
        onClose={vi.fn()}
        resultCount={3}
      />,
    );
    expect(glutenFree).toHaveFocus();
  });
});

// MEH-1945: the apply button is on screen at every width, however long the list
// of choices. Since 26/12 (Sapir: the scrollbar ran past the buttons) that holds
// by structure: the choices scroll in a body of their own and the title and the
// buttons are outside it. jsdom has no layout; the real panel is measured in
// e2e/flows/99-controls-stay-while-scrolling.spec.ts.
describe("FilterSheet: only the choices scroll", () => {
  it("keeps the title and the buttons outside the scrolling body, and every group inside", () => {
    renderSheet();
    const panel = document.getElementById("filter-sheet-panel");
    const body = screen.getByTestId("filter-sheet-body");
    const footer = screen.getByTestId("filter-sheet-apply-footer");
    expect(panel).toContainElement(body);
    expect(panel).toContainElement(footer);
    expect(body).not.toContainElement(footer);
    expect(body).not.toContainElement(document.getElementById("filter-sheet-title"));
    const groups = panel.querySelectorAll("section");
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) expect(body).toContainElement(group);
  });

  it("pays the safe-area inset on the footer, the lowest thing painted", () => {
    renderSheet();
    expect(screen.getByTestId("filter-sheet-apply-footer").className).toMatch(/safe-area-inset-bottom/);
  });
});

// MEH-3271: the Tab loop holds when focus has left the panel (a tap on the
// scrim, an element that was removed).
describe("FilterSheet — Tab from outside the panel (MEH-3271)", () => {
  it("is pulled back to the first / last control", () => {
    renderSheet();
    const panel = document.getElementById("filter-sheet-panel");
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    try {
      outside.focus();
      expect(panel.contains(document.activeElement)).toBe(false); // control

      fireEvent.keyDown(document, { key: "Tab" });
      expect(panel.contains(document.activeElement)).toBe(true);

      outside.focus();
      fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
      expect(panel.contains(document.activeElement)).toBe(true);
    } finally {
      outside.remove();
    }
  });
});

// MEH-3271 (Sapir 18/11): the phone sheet has a visible ✕, not only the drag
// handle and the scrim (WCAG 2.2 2.5.7). It sits at the reading end and the
// title reserves its footprint.
describe("FilterSheet visible close (MEH-3271)", () => {
  it("a labelled ✕ closes the sheet", () => {
    const { props } = renderSheet();
    const close = screen.getByTestId("filter-sheet-close");
    expect(close).toHaveAttribute("aria-label", "filters.sheet.close_aria");
    expect(close.className).toContain("end-1"); // the drawn X on the edge of the boxes (WindowHead)
    expect(close.className).toContain("size-touch");
    fireEvent.click(close);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("the title reserves the ✕ footprint on the phone only", () => {
    renderSheet();
    const title = document.getElementById("filter-sheet-title");
    expect(title.className).toContain("pe-11");
    expect(title.className).toContain("lg:pe-0");
  });
});

describe("FilterSheet desktop focus skips the phone-only ✕ (MEH-3271)", () => {
  it("on desktop the first focus lands on a chip, not the hidden ✕", () => {
    const prev = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: query.includes("min-width: 1024px"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    try {
      renderSheet();
      expect(document.activeElement).not.toBe(screen.getByTestId("filter-sheet-close"));
      expect(document.getElementById("filter-sheet-panel").contains(document.activeElement)).toBe(true);
    } finally {
      window.matchMedia = prev;
    }
  });

  it("on the phone the ✕ is part of the trap", () => {
    renderSheet();
    expect(screen.getByTestId("filter-sheet-close")).toHaveFocus();
  });
});

// MEH-4379: the kosher refinements live under «כשרות מאומתת», never as rows.
// Matrix: kosher off (closed) → 0 refinements; kosher on (open) → all 4, with
// none on / one on.
describe("MEH-4379 — refinements under «כשרות מאומתת»", () => {
  const REFINEMENTS = ["kosher_mehadrin", "kashrut_dairy", "kashrut_meat", "kashrut_parve"];

  it("closed: with kosher off, no refinement renders", () => {
    renderSheet();
    expect(screen.getByTestId("chip-kosher")).toBeTruthy();
    expect(screen.queryByTestId("chip-children-kosher")).toBeNull();
    for (const key of REFINEMENTS) expect(screen.queryByTestId(`chip-${key}`)).toBeNull();
  });

  // Sapir 28/12: a pair or many, with refinements («כשרות מאומתת») or without, every
  // option is the same full row of one list.
  it.each([
    ["kashrut", ["kosher", "no_kashrut_certificate"]],
    ["quality", ["verified", "well_rated", "grass_fed"]],
  ])("%s: %j are like rows of one list", (group, keys) => {
    renderSheet({ chips: keys.map((key) => TOGGLE_CHIPS.find((c) => c.key === key)) });
    if (screen.queryByTestId(`filter-fold-${group}`)) fireEvent.click(screen.getByTestId(`filter-fold-${group}`));
    const rows = within(screen.getByTestId(`filter-group-${group}`)).getAllByRole("switch");
    expect(rows).toHaveLength(keys.length);
    expect(new Set(rows.map((row) => row.className)).size).toBe(1);
  });

  it("open: with kosher on, the four render inside one group under it, none checked", () => {
    renderSheet({ chipState: { ...ALL_OFF, kosher: true } });
    const group = screen.getByTestId("chip-children-kosher");
    const keys = [...group.querySelectorAll("[data-testid^='chip-']")].map((el) =>
      el.getAttribute("data-testid").replace("chip-", ""),
    );
    expect(keys).toEqual(REFINEMENTS);
    for (const key of REFINEMENTS) {
      expect(screen.getByTestId(`chip-${key}`).getAttribute("aria-checked")).toBe("false");
    }
    expect(screen.getByTestId("chip-kashrut_meat").textContent).toContain("בשרי");
  });

  it("open with one picked: that one is checked and a tap reports its key", () => {
    const { props } = renderSheet({
      chipState: { ...ALL_OFF, kosher: true, kashrut_dairy: true },
    });
    expect(screen.getByTestId("chip-kashrut_dairy").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("chip-kosher_mehadrin"));
    expect(props.onToggleChip).toHaveBeenCalledWith("kosher_mehadrin");
  });
});

describe("diet filters with gated options", () => {
  const gated = (...keys) => TOGGLE_CHIPS.filter((chip) => keys.includes(chip.key));

  it("omits the section when there are no options", () => {
    renderSheet({ chips: [] });
    expect(screen.queryByText("filters.sheet.group_diet")).not.toBeInTheDocument();
  });

  it("one option alone is the same row, ticked when on", () => {
    const { props } = renderSheet({ chips: gated("vegan"), chipState: { vegan: true } });
    const vegan = screen.getByRole("switch", { name: "מתאים לטבעונים" });
    expect(vegan.innerHTML).toContain("<svg");
    expect(vegan).toHaveAccessibleDescription("filters.sheet.diet_scope");
    expect(vegan).toHaveAttribute("aria-checked", "true");
    fireEvent.click(vegan);
    expect(props.onToggleChip).toHaveBeenCalledWith("vegan");
  });

  it("several options stand in one list, unticked", () => {
    renderSheet({ chips: gated("vegan", "gluten_free") });
    const vegan = screen.getByRole("switch", { name: "מתאים לטבעונים" });
    expect(within(screen.getByTestId("filter-diet-any-list")).getAllByRole("switch")).toHaveLength(2);
    expect(vegan.innerHTML).not.toContain("<svg");
    expect(vegan).toHaveAttribute("aria-checked", "false");
  });
});

// MEH-3080: a sheet left open on a page that the router hides (React
// Activity, Back/Forward between cached routes) closes itself. The popstate
// listener alone missed it: hiding removed the listener mid-dispatch, and the
// sheet came back open on Forward.
describe("FilterSheet — page hidden while open", () => {
  const props = () => ({
    open: true, onClose: vi.fn(), chipState: ALL_OFF, onToggleChip: vi.fn(), resultCount: 12, onClearAll: vi.fn(),
  });
  const frame = () => act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));

  it("closes when its Activity is hidden", async () => {
    const p = props();
    const { rerender } = render(<Activity mode="visible"><FilterSheet {...p} /></Activity>);
    await frame();
    expect(p.onClose).not.toHaveBeenCalled();
    rerender(<Activity mode="hidden"><FilterSheet {...p} /></Activity>);
    expect(p.onClose).toHaveBeenCalledTimes(1);
  });

  it("StrictMode's re-run on open does not close a sheet that just opened", async () => {
    const p = props();
    render(<StrictMode><FilterSheet {...p} /></StrictMode>);
    await frame();
    expect(p.onClose).not.toHaveBeenCalled();
  });

  it("a new onClose each render does not close the sheet", async () => {
    const p = props();
    const { rerender } = render(<FilterSheet {...p} />);
    await frame();
    rerender(<FilterSheet {...p} onClose={vi.fn()} />);
    rerender(<FilterSheet {...p} onClose={vi.fn()} />);
    expect(p.onClose).not.toHaveBeenCalled();
  });
});

describe("MEH-3080 — no choice twice: the phone row's chips leave the sheet", () => {
  const atWidth = (width, fn) => {
    const prev = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query) => {
      const max = /max-width: ([\d.]+)px/.exec(query);
      const min = /min-width: (\d+)px/.exec(query);
      return {
        matches: max ? width <= Number(max[1]) : min ? width >= Number(min[1]) : false,
        media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
        addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
      };
    });
    try { fn(); } finally { window.matchMedia = prev; }
  };
  const rail = { separatePhoneFulfillment: true, railKeys: ["has_delivery", "pickup_points", "site_orders"] };

  it("on the phone «הזמנה במהמקור» is on the row only", () => {
    atWidth(390, () => {
      renderSheet(rail);
      expect(screen.queryByTestId("chip-site_orders")).toBeNull();
      expect(screen.getByTestId("chip-verified")).toBeInTheDocument();
    });
  });

  it("/map keeps its phone row up to lg (phoneBelow 1024): at 768 the sheet still leaves it out", () => {
    atWidth(768, () => {
      renderSheet({ ...rail, phoneBelow: 1024 });
      expect(screen.queryByTestId("chip-site_orders")).toBeNull();
    });
  });

  it("from md up on a page whose row ends at md, the sheet offers it", () => {
    atWidth(768, () => {
      renderSheet(rail);
      expect(screen.getByTestId("chip-site_orders")).toBeInTheDocument();
    });
  });
});
