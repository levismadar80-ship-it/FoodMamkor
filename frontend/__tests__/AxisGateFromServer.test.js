/**
 * MEH-4063 — the count-gated filter chips are decided from the server's counts
 * while the browser's catalog snapshot is still in flight, so the chips are in
 * the first HTML and do not arrive after the paint (the row "jumping").
 *
 * What is held here: `gatedAxisCounts` counts the same fields the snapshot
 * gate reads, and `visibleAxisChips` gives the same answer from those counts
 * as from the snapshot itself. The snapshot keeps the last word once it is
 * "ready", and the open-now chip (needs the clock) still waits.
 */
import { describe, it, expect } from "vitest";
import {
  PRODUCERS_CHIPS_CONFIG,
  PRODUCERS_CHIPS_DEFAULT,
  DIET_CHIP_MIN,
  gatedAxisCounts,
  visibleAxisChips,
} from "@/lib/producer-filters";
import { SERVICE_CHIP_KEYS, visibleMapToggleChips } from "@/lib/map-chips";

const vegan = (n) => Array.from({ length: n }, (_, i) => ({ id: `v${i}`, has_vegan_products: true }));
const plain = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}` }));
const keysOf = (chips) => chips.map((c) => c.key);

function pendingChips(pendingCounts, chipState = PRODUCERS_CHIPS_DEFAULT) {
  return keysOf(
    visibleAxisChips({
      chips: PRODUCERS_CHIPS_CONFIG,
      chipState,
      status: "pending",
      catalog: null,
      now: null,
      pendingCounts,
    }),
  );
}

describe("gatedAxisCounts (MEH-4063)", () => {
  it("no catalog → null, so the chips wait for the snapshot as before", () => {
    expect(gatedAxisCounts(null)).toBeNull();
    expect(gatedAxisCounts({ detail: "boom" })).toBeNull();
  });

  it("counts each gated axis off the field its snapshot gate reads", () => {
    const got = gatedAxisCounts([...vegan(3), { id: "s", takes_site_orders: true }, null, ...plain(2)]);
    expect(got.counts.vegan).toBe(3);
    expect(got.counts.site_orders).toBe(1);
    expect(got.counts.gluten_free).toBe(0);
  });

  it("complete comes from the total when given, else from the page size", () => {
    expect(gatedAxisCounts(plain(4), 4).complete).toBe(true);
    expect(gatedAxisCounts(plain(4), 9).complete).toBe(false);
    expect(gatedAxisCounts(plain(4)).complete).toBe(true);
    expect(gatedAxisCounts(plain(100)).complete).toBe(false);
  });

  it("a missing header (0 or NaN from Number()) is no total: exactly one full page stays partial", () => {
    expect(gatedAxisCounts(plain(100), 0).complete).toBe(false);
    expect(gatedAxisCounts(plain(100), Number.NaN).complete).toBe(false);
    // The snapshot's own rule at the same boundary: 100 of 100 is the whole catalog.
    expect(gatedAxisCounts(plain(100), 100).complete).toBe(true);
  });
});

describe("visibleAxisChips while the snapshot is pending (MEH-4063)", () => {
  it("without server counts every gated chip is hidden (the old first frame)", () => {
    expect(pendingChips(null)).not.toContain("vegan");
    expect(pendingChips(null)).not.toContain("site_orders");
  });

  it("one below the minimum hides the chip, the minimum shows it", () => {
    const below = gatedAxisCounts(vegan(DIET_CHIP_MIN - 1), DIET_CHIP_MIN - 1);
    const at = gatedAxisCounts(vegan(DIET_CHIP_MIN), DIET_CHIP_MIN);
    expect(pendingChips(below)).not.toContain("vegan");
    expect(pendingChips(at)).toContain("vegan");
  });

  it("an axis with its own minimum of 1 shows from a single business", () => {
    const one = gatedAxisCounts([{ id: "s", takes_site_orders: true }], 1);
    expect(pendingChips(one)).toContain("site_orders");
    expect(pendingChips(gatedAxisCounts(plain(3), 3))).not.toContain("site_orders");
  });

  it("a partial catalog cannot prove 'too few', so the chip shows", () => {
    expect(pendingChips(gatedAxisCounts(vegan(1), 250))).toContain("vegan");
  });

  it("gives the same chips as the ready snapshot of the same catalog", () => {
    for (const catalog of [vegan(DIET_CHIP_MIN - 1), vegan(DIET_CHIP_MIN), [...vegan(7), ...plain(3)]]) {
      const ready = keysOf(
        visibleAxisChips({
          chips: PRODUCERS_CHIPS_CONFIG,
          chipState: PRODUCERS_CHIPS_DEFAULT,
          status: "ready",
          catalog,
          now: null,
          complete: true,
        }),
      ).filter((k) => k !== "open_for_orders_now");
      expect(pendingChips(gatedAxisCounts(catalog, catalog.length))).toEqual(ready);
    }
  });

  it("the open-now chip still waits: it needs the clock, not a count", () => {
    const counts = gatedAxisCounts(vegan(20), 20);
    expect(pendingChips(counts)).not.toContain("open_for_orders_now");
  });

  it("an active chip stays even when the counts say too few", () => {
    const counts = gatedAxisCounts(plain(3), 3);
    expect(pendingChips(counts, { ...PRODUCERS_CHIPS_DEFAULT, vegan: true })).toContain("vegan");
  });

  it("an axis the counts do not carry fails open, like the ready path", () => {
    expect(pendingChips({ counts: {}, complete: true })).toContain("vegan");
  });

  it("a ready snapshot overrides the server counts", () => {
    const got = keysOf(
      visibleAxisChips({
        chips: PRODUCERS_CHIPS_CONFIG,
        chipState: PRODUCERS_CHIPS_DEFAULT,
        status: "ready",
        catalog: plain(3),
        now: null,
        complete: true,
        pendingCounts: gatedAxisCounts(vegan(20), 20),
      }),
    );
    expect(got).not.toContain("vegan");
  });
});

// MEH-4109: /map hands the same server counts to its own adapter.
describe("visibleMapToggleChips while the mount fetch is in flight (MEH-4109)", () => {
  const mapKeys = (pendingCounts) =>
    keysOf(visibleMapToggleChips({ catalogSnapshot: null, snapshotPending: true, pendingCounts }));

  it("without server counts the count-gated chips wait, as before", () => {
    expect(mapKeys(null)).not.toContain("site_orders");
  });

  it("with server counts a chip that passes its count is offered at once, and one that does not is not", () => {
    const counts = gatedAxisCounts([...vegan(DIET_CHIP_MIN), { id: "s", takes_site_orders: true }]);
    const zero = gatedAxisCounts(plain(3));
    expect(mapKeys(counts)).toContain("site_orders");
    expect(mapKeys(zero)).not.toContain("site_orders");
  });

  it("once the snapshot is ready it has the last word over the server counts", () => {
    const counts = gatedAxisCounts([{ id: "s", takes_site_orders: true }]);
    const got = keysOf(visibleMapToggleChips({ catalogSnapshot: plain(3), snapshotPending: false, pendingCounts: counts }));
    expect(got).not.toContain("site_orders");
  });

  // The KNOWN row of e2e/flows/57-first-frame-controls.spec.ts (MEH-4821). Once
  // no service chip moves here, delete that row and this test.
  it("of the service chips only site_orders can move between the first frame and the browser's answer", () => {
    const pendingCounts = gatedAxisCounts([{ id: "s", takes_site_orders: true }]);
    const first = mapKeys(pendingCounts);
    const settled = keysOf(visibleMapToggleChips({ catalogSnapshot: plain(3), snapshotPending: false, pendingCounts }));
    expect(SERVICE_CHIP_KEYS.filter((key) => first.includes(key) !== settled.includes(key))).toEqual(["site_orders"]);
  });
});
