/**
 * MEH-4400 — the server's chip gate and the browser's snapshot count the same
 * rows, so a count-gated chip drawn in the server HTML is not removed once the
 * snapshot is ready.
 *
 * Staging, 07/12 (run 47799731322): «הזמנה במהמקור» was in the first frame of
 * the home page and gone after it (spec 57). The server counted the raw
 * GET /producers; the browser counts what ProducersFeedSchema keeps, and that
 * schema drops a row that fails ProducerDetailSchema (MEH-3198). The chip's minimum
 * is one (FILTER_AXES.site_orders.gateMin), so where every site-ordering row is
 * dropped the server drew a chip the browser then removed. Which staging row
 * failed is not known: staging is out of the sandbox's reach.
 *
 * The cases feed the real schema and the real gate: a row is "malformed" by
 * a field the contract types (name is a string), not by a stand-in.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { CHIPS_CONFIG, DIET_CHIP_MIN, visibleAxisChips } from "@/lib/producer-filters";
import { FILTER_AXES } from "@/lib/filter-taxonomy";
import { ProducersFeedSchema, ProducerDetailSchema } from "@/lib/schemas";
import { catalogChipGate } from "@/lib/catalog-chip-gate";
import { contractRow, uuidFor } from "./helpers/contract-row";

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));
const serverFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-fetch", () => ({ serverFetch }));

const row = (name, extra = {}) => contractRow(ProducerDetailSchema, { id: uuidFor(name), name, ...extra });
const siteOrders = (n) => Array.from({ length: n }, (_, i) => row(`s${i}`, { takes_site_orders: true }));
const plain = (n) => Array.from({ length: n }, (_, i) => row(`p${i}`));
/** A site-ordering business whose row the browser's schema drops. */
const malformed = () => ({ ...row("bad", { takes_site_orders: true }), name: 42 });
const keys = (chips) => chips.map((c) => c.key);
/** The chip's own minimum (1 since 29/11), read, not copied. */
const MIN = FILTER_AXES.site_orders.gateMin ?? DIET_CHIP_MIN;

/** What the server HTML draws: the gate from the server's counts, snapshot pending. */
const serverChips = (raw) =>
  keys(visibleAxisChips({ chips: CHIPS_CONFIG, status: "pending", pendingCounts: catalogChipGate(raw, raw.length) }));

/** What the browser keeps once its snapshot (the parsed seed) is ready. */
const browserChips = (raw) =>
  keys(
    visibleAxisChips({
      chips: CHIPS_CONFIG,
      status: "ready",
      catalog: ProducersFeedSchema.parse(raw),
      // Independent of the function under test: the fixture sends every row.
      complete: true,
    }),
  );

describe("MEH-4400 server and browser count the same rows", () => {
  it("control: the fixture's malformed row is one the browser's schema drops", () => {
    const raw = [...siteOrders(MIN - 1), malformed(), ...plain(3)];
    expect(ProducersFeedSchema.parse(raw)).toHaveLength(raw.length - 1);
  });

  it("a dropped site-ordering row at the minimum: the server does not draw the chip the browser removes", () => {
    const raw = [...siteOrders(MIN - 1), malformed(), ...plain(3)];
    expect(browserChips(raw)).not.toContain("site_orders");
    expect(serverChips(raw)).toEqual(browserChips(raw));
  });

  it("all rows valid at the minimum: both draw the chip", () => {
    const raw = [...siteOrders(MIN), ...plain(3)];
    expect(serverChips(raw)).toContain("site_orders");
    expect(serverChips(raw)).toEqual(browserChips(raw));
  });

  it("a dropped row does not make a whole catalog partial (that would keep a chip open on the server only)", () => {
    const raw = [...siteOrders(1), malformed(), ...plain(3)];
    expect(catalogChipGate(raw, raw.length)?.complete).toBe(true);
    expect(catalogChipGate(raw, raw.length + 1)?.complete).toBe(false);
  });

  it("no catalog, or no row that parses: null, so the chips wait for the browser", () => {
    expect(catalogChipGate(null, 0)).toBeNull();
    expect(catalogChipGate([malformed()], 1)).toBeNull();
  });
});

describe("MEH-4400 the server pages use the parsed count", () => {
  it("fetchChipGate (/producers, /map) does not count a row the browser drops", async () => {
    const raw = [...siteOrders(MIN - 1), malformed(), ...plain(2)];
    serverFetch.mockResolvedValue(new Response(JSON.stringify(raw), { headers: { "x-total-count": String(raw.length) } }));
    const { fetchChipGate } = await import("@/lib/chip-gate-ssr");
    const gate = await fetchChipGate(60);
    expect(gate?.counts.site_orders).toBe(MIN - 1);
    expect(gate?.complete).toBe(true);
  });
});

describe("MEH-4400 the browser's own fetch: completeness from the rows sent", () => {
  beforeEach(async () => {
    vi.resetModules();
    api.get.mockReset();
  });

  it("a response with one dropped row and X-Total-Count equal to the rows sent is complete", async () => {
    const raw = [...siteOrders(2), malformed(), ...plain(2)];
    api.get.mockResolvedValue({ data: raw, headers: { "x-total-count": String(raw.length) } });
    const { fetchCatalogSnapshot } = await import("@/lib/use-catalog-snapshot");
    const got = await fetchCatalogSnapshot();
    expect(got.catalog).toHaveLength(raw.length - 1);
    expect(got.complete).toBe(true);
  });
});
