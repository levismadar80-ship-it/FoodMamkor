// MEH-3128: every chip row in the app is gated — a chip that would open on an
// empty result is not drawn. Sapir, 14/11: «למה להציג סינונים שלא מביאים לשום
// מקום … תקבע מנגנון שיימנע מזה לקרות».
//
// How it works (the DashboardPlacementGuard / MEH-2885 shape): every place
// the code hands a `chips={…}` prop to a component is listed below, with the
// gate that removes its empty chips — or, for a row that is not a filter, the
// reason it needs none. A NEW chip row that is not listed fails this test,
// so it cannot ship without someone writing down how its zero case is
// handled. A listed site that disappears fails too (no stale rows).
//
// The three gates: visibleAxisChips (lib/producer-filters.js, MEH-2767) ·
// visibleCategoryChips (lib/event-category-gate.js, MEH-3124) · dropZeroChips
// (lib/chip-gate.js, MEH-3128). `gate` must appear in the file, so a
// listed gate that is deleted goes red as well.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const SCAN = ["app", "components", "lib"];

// key: "<file relative to frontend/>::<chips expression's first token>"
const REGISTRY = {
  "app/[locale]/group-buys/GroupBuysClient.jsx::dropZeroChips": { gate: "dropZeroChips" },
  "app/[locale]/group-buys/GroupBuysClient.jsx::NO_BUSINESS_FACETS": {
    exempt: "The shared sheet renders no business facet chips; group status is gated separately.",
  },
  // MEH-3080: the desktop row is split into «מתי» and «קטגוריה», both cut from gatedChips.
  "app/[locale]/events/EventsClient.jsx::gatedWhenChips": { gate: "dropZeroChips" }, // dates: dropZeroChips
  "app/[locale]/events/EventsClient.jsx::gatedCategoryChips": { gate: "visibleCategoryChips" }, // categories
  // The one sheet's chips, written inline: deliveryChips / generalChips are
  // sheetChips (withChipGroups(gatedChips)) split by key (15/12 preview merge).
  "app/[locale]/home/HomeProducersGrid.jsx::<inline>": { gate: "visibleAxisChips" },
  "app/[locale]/map/components/FilterChipsBar.jsx::serviceRailChips": { gate: "visibleToggleChips" }, // visibleToggleChips minus the chips already on
  "app/[locale]/events/EventsClient.jsx::<inline>": {
    exempt: "chips={[]}: the phone sheet on /events carries dates and «ניקוי הכל» only, no chips",
  },
  // Applied-filter pills: each one is a filter the visitor already chose, and
  // its only action is removing it, which cannot lead to 0 results.
  "app/[locale]/home/HomeProducersGrid.jsx::tagChips": { exempt: "applied filters (DiscoveryAppliedFilters), remove-only" },
  "app/[locale]/map/components/FilterChipsBar.jsx::activeTags": { exempt: "applied filters (DiscoveryAppliedFilters), remove-only" },
  "components/ProducersClient.jsx::activeChipDefs": { exempt: "applied filters (DiscoveryAppliedFilters), remove-only" },
  // MEH-3080: the /producers rail moved to ProducersServiceRail; ProducersClient
  // still gates the list (visibleAxisChips) and passes it down.
  "components/ProducersServiceRail.jsx::visibleChipDefs": {
    exempt: "pass-through: ProducersClient gates it (visibleChipDefs = visibleAxisChips)",
  },
  "components/ProducersClient.jsx::chips": {
    exempt: "the rail's chip ON/OFF state object (chipState), not a row of chips",
  },
  "components/ProducersClient.jsx::sheetChips": { gate: "visibleAxisChips" },
  // categories with no live business are dropped (visibleCategories, MEH-2131)
  "components/ProducersClient.jsx::categoryChips": { gate: "visibleCategories" },
  // MEH-3080: home's sticky category row, from the same builder, gated on the
  // unfiltered catalog snapshot (visibleCategories in HomeProducersGrid)
  "app/[locale]/home/HomeProducersGrid.jsx::categoryChips": { gate: "visibleCategories" },
  "app/[locale]/map/components/FilterChipsBar.jsx::categoryChipsWithIcons": { gate: "visibleCategoryChips" },
  "app/[locale]/map/components/FilterChipsBar.jsx::visibleToggleChips": { gate: "visibleToggleChips" },
  // the reader's own saved items: a type with 0 saved has no chip; «הכל»,
  // «בתי עסק» and the open chip stay (MEH-3174 — was exempt under MEH-3128)
  "app/[locale]/favorites/FavoritesClient.jsx::shownFilters": { gate: "dropZeroChips" },
  // Not filters, or a pass-through of a row already gated upstream:
  "components/ProducersServiceRail.jsx::cityRowChips": {
    exempt: "the chosen city as one chip that opens the city picker — not a filter value",
  },
  "app/[locale]/home/HomeClient.jsx::chips": {
    exempt: "pass-through: HomeProducersGrid gates it (gatedChips, visibleAxisChips)",
  },
  "app/[locale]/map/components/ServiceChipRow.jsx::chips": {
    exempt: "pass-through: FilterChipsBar hands it visibleToggleChips (gated in useMapFilters)",
  },
};

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(jsx?|tsx?)$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Every `chips={X…}` site in the app, as REGISTRY keys. */
function findChipSites(root = ROOT) {
  const sites = [];
  for (const top of SCAN) {
    for (const file of walk(path.join(root, top))) {
      const src = fs.readFileSync(file, "utf8");
      // Any `chips={…}` / `chips = { … }` (an empty `= {}` default is a
      // destructured parameter, not a row). A value that is not a plain name,
      // a call `gate(…)` or `NAME.map(…)` (an inline array, a ternary, a
      // spread) is recorded as `<inline>` — never listed, so it always fails:
      // give the gated chips a name and list that.
      for (const m of src.matchAll(/\bchips\s*=\s*\{(?!\s*\})\s*/g)) {
        const rest = src.slice(m.index + m[0].length);
        const head = rest.match(/^([A-Za-z_$][\w$]*)(\.map)?\s*(\(|\})?/);
        // `cond ? a : b` starts with a name too: only a call or a closing
        // brace right after the name counts as plain.
        const plain = head && (head[3] === "(" || (head[3] === "}" && !head[2]));
        const id = plain ? head[1] : "<inline>";
        sites.push(`${path.relative(root, file).split(path.sep).join("/")}::${id}`);
      }
    }
  }
  return sites;
}

describe("every chip row hides chips with no results (MEH-3128)", () => {
  const sites = findChipSites();

  it("the scan sees the rows it must see (control: a dead scan would pass everything)", () => {
    // Anchored to real files: if the regex or the walk broke, these vanish.
    expect(sites).toContain("app/[locale]/events/EventsClient.jsx::gatedCategoryChips");
    expect(sites).toContain("components/ProducersClient.jsx::sheetChips");
  });

  it("a new chip row must be listed with its gate (or a reason it needs none)", () => {
    const unlisted = [...new Set(sites)].filter((s) => !(s in REGISTRY));
    expect(
      unlisted,
      "New chip row(s). Pass the chips through visibleAxisChips / visibleCategoryChips / " +
        "dropZeroChips so a chip with 0 results is not drawn, then list the site in " +
        "__tests__/ChipRowGateGuard.test.js — or list it with `exempt: <reason>` if it is not a filter.",
    ).toEqual([]);
  });

  // File-level: the gate's name must still appear in the row's file. It cannot
  // tell two rows in one file apart — reviewers check that (rule 5a).
  it("no listed row is stale, and each gated row's file still names its gate", () => {
    const seen = new Set(sites);
    for (const [key, entry] of Object.entries(REGISTRY)) {
      expect(seen.has(key), `${key} is listed but no longer in the code`).toBe(true);
      if (entry.exempt) {
        expect(entry.exempt.length, `${key}: an exemption needs a reason`).toBeGreaterThan(10);
        continue;
      }
      const file = key.split("::")[0];
      const src = fs.readFileSync(path.join(ROOT, file), "utf8");
      expect(src.includes(entry.gate), `${file} no longer uses ${entry.gate}`).toBe(true);
    }
  });
});

import { dropZeroChips } from "@/lib/chip-gate";

describe("dropZeroChips (MEH-3128)", () => {
  const chips = [{ key: "all" }, { key: "open" }, { key: "funded" }, { key: "fulfilled" }];
  const keys = (out) => out.map((c) => c.key);

  it("unknown counts → every chip (fail open)", () => {
    expect(keys(dropZeroChips({ chips, counts: null }))).toEqual(["all", "open", "funded", "fulfilled"]);
  });
  it("0 → dropped; many → kept", () => {
    expect(keys(dropZeroChips({ chips, counts: { open: 2, funded: 0, fulfilled: 5 }, keep: ["all"] })))
      .toEqual(["all", "open", "fulfilled"]);
  });
  it("the active chip stays even at 0 (the way back)", () => {
    expect(keys(dropZeroChips({ chips, counts: { all: 0, open: 0, funded: 0, fulfilled: 0 }, active: ["open"] })))
      .toEqual(["open"]);
  });
  it("a chip with no number in counts stays (partial knowledge fails open)", () => {
    expect(keys(dropZeroChips({ chips, counts: { open: 0 }, keep: ["all"] })))
      .toEqual(["all", "funded", "fulfilled"]);
  });
});
