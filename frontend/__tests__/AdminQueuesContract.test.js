import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { QUEUES } from "@/app/[locale]/admin/queues";

/**
 * MEH-2359 — every per-queue stat key the admin nav + home read must be a key the
 * backend's /admin/dashboard `stats` dict actually ships. A missing key reads as
 * `null` → "nothing to show" on the home (a false all-clear), so key drift
 * between admin/queues.js and admin_dashboard.py has to go red here, not in
 * production. The check is textual on purpose: the backend builds `stats` as a
 * literal dict in `_stats`, so `"<key>":` is the contract line itself. The
 * queues' own counts come from the one list in services/admin_waiting.py, which
 * `_stats` spreads into that dict: there the line is `Queue(` + `"<key>",`.
 */
// MEH-3538: the stats dict moved from routers/admin_extra.py to this service.
const ADMIN_EXTRA = readFileSync(
  resolve(__dirname, "../../backend/app/services/admin_dashboard.py"),
  "utf8",
);
// From the dict `_stats` returns to its closing brace (4-space indent), so a key
// that only appears in a LATER dict in the file cannot satisfy the check.
const statsFn = ADMIN_EXTRA.indexOf("def _stats(");
const statsStart = statsFn < 0 ? -1 : ADMIN_EXTRA.indexOf("return {", statsFn);
const statsEnd = ADMIN_EXTRA.indexOf("\n    }\n", statsStart);
const statsBlock = ADMIN_EXTRA.slice(statsStart, statsEnd);
const WAITING = readFileSync(
  resolve(__dirname, "../../backend/app/services/admin_waiting.py"),
  "utf8",
);
const waitingKeys = [...WAITING.matchAll(/\bQueue\(\s*"([a-z0-9_]+)",/g)].map((m) => m[1]);

describe("admin queues ↔ /admin/dashboard stats contract (MEH-2359)", () => {
  it("control: the backend stats dict is where we think it is, and the slice stops at its end", () => {
    expect(statsStart).toBeGreaterThan(0);
    expect(statsEnd).toBeGreaterThan(statsStart);
    expect(statsBlock).toContain('"pending_producers":');
    // A key the endpoint returns OUTSIDE `stats` (top-level) must not be inside the slice.
    expect(ADMIN_EXTRA).toContain('"recent_activity":');
    expect(statsBlock).not.toContain('"recent_activity":');
  });

  it("control: the stats dict spreads the counts of the waiting list, one per queue", () => {
    expect(ADMIN_EXTRA).toContain("waiting = queue_counts(db)");
    expect(statsBlock).toContain("**waiting,");
    expect(waitingKeys).toContain("open_reports");
    expect(new Set(waitingKeys).size).toBe(waitingKeys.length);
  });

  it.each(QUEUES.flatMap((q) => [q.stat, q.alsoStat].filter(Boolean).map((stat) => [q.key, stat])))(
    "queue %s reads a stat key the backend ships (%s)",
    (_key, stat) => {
      expect(waitingKeys.includes(stat) || statsBlock.includes(`"${stat}":`), stat).toBe(true);
    },
  );
});
