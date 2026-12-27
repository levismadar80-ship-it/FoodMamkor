import { describe, it, expect, vi, afterEach } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import he from "../messages/he.json";
import en from "../messages/en.json";
import {
  BUSINESS_FEATURES,
  BUSINESS_FEATURE_GROUPS,
  HIGHLIGHT_FEATURE_IDS,
  visibleBusinessFeatures,
  countVisibleBusinessFeatures,
  EDITOR_FILES_WITHOUT_TOOL,
} from "@/lib/business-features";

/**
 * MEH-2791 — the registry of business-facing tools cannot go stale silently.
 *
 * GitLab's `data/features.yml` was found stale in audits in 2020 and 2025
 * because nothing connected the list to the product. `codeRef` is the
 * connection: every entry names a file that must exist on disk, so an entry
 * describing a removed tool reds CI instead of going on selling it.
 *
 * DISCRIMINATION — each case fails against a plausible wrong registry:
 *   - point one codeRef at a missing file          → "every codeRef resolves"
 *   - add an id with no he/en label                → "every id has copy"
 *   - add a `tip: true` with no tip string         → "tips exist exactly where"
 *   - leave an orphan key under business_features  → "no orphan copy"
 *   - write the count into total_line as a digit   → "total_line is derived"
 *   - drop the rescue flag                         → "flag-gated entries"
 *   - move a tile to a fifth item in a group       → "exactly 4 tiles per group"
 *   - leave a tile_title on an item with no tile   → "no orphan tile/card copy"
 * The first case is run as live mutations in their PR
 * bodies, per MEH-1619.
 *
 * REPO ROOT, not cwd: vitest runs from `frontend/`, and codeRefs are
 * repo-relative so they can name backend files too.
 */
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const IDS = BUSINESS_FEATURES.map((f) => f.id);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("shape", () => {
  it("ids are unique", () => {
    expect(new Set(IDS).size).toBe(IDS.length);
  });

  it("every entry sits in a declared group, and every group is used", () => {
    for (const feature of BUSINESS_FEATURES) {
      expect(BUSINESS_FEATURE_GROUPS, feature.id).toContain(feature.group);
    }
    const used = new Set(BUSINESS_FEATURES.map((f) => f.group));
    expect([...used].sort()).toEqual([...BUSINESS_FEATURE_GROUPS].sort());
  });

  it("entries are grouped contiguously, in tab order", () => {
    // The registry's array order IS the render order, so a stray entry
    // filed under the wrong group would render under the wrong tab.
    const seen = BUSINESS_FEATURES.map((f) => f.group);
    const firstIndex = BUSINESS_FEATURE_GROUPS.map((g) => seen.indexOf(g));
    expect(firstIndex).toEqual([...firstIndex].sort((a, b) => a - b));
    for (const group of BUSINESS_FEATURE_GROUPS) {
      const idx = seen.flatMap((g, i) => (g === group ? [i] : []));
      expect(idx[idx.length - 1] - idx[0], `${group} is not contiguous`).toBe(
        idx.length - 1,
      );
    }
  });

  it("every status is one of the three declared values", () => {
    for (const feature of BUSINESS_FEATURES) {
      expect(["live", "soon", "unverified"], feature.id).toContain(
        feature.status,
      );
    }
  });

  it("the four highlight cards are the ones the design names", () => {
    expect(HIGHLIGHT_FEATURE_IDS).toEqual([
      "group_buys",
      "events",
      "recipes",
      "rescue_bags",
    ]);
  });
});

describe("the drift guard — codeRef must resolve", () => {
  it("every codeRef resolves to a real path in the repo", () => {
    const missing = [];
    for (const feature of BUSINESS_FEATURES) {
      for (const ref of feature.codeRef ?? []) {
        if (!existsSync(path.join(REPO_ROOT, ref)))
          missing.push(`${feature.id} → ${ref}`);
      }
    }
    expect(
      missing,
      "a registry entry points at code that no longer exists",
    ).toEqual([]);
  });

  it("every live/soon entry carries at least one codeRef", () => {
    const bare = BUSINESS_FEATURES.filter(
      (f) => f.status !== "unverified" && (f.codeRef ?? []).length === 0,
    ).map((f) => f.id);
    expect(bare).toEqual([]);
  });

  it("control: the resolver really can fail", () => {
    // Without this, "0 missing" has two causes — nothing broken, or a
    // resolver that silently matches everything.
    expect(
      existsSync(path.join(REPO_ROOT, "frontend/lib/business-features.js")),
    ).toBe(true);
    expect(
      existsSync(path.join(REPO_ROOT, "frontend/lib/__no_such_file__.js")),
    ).toBe(false);
  });
});

/**
 * MEH-3416 — the drift guard above catches a tool that was REMOVED. This one
 * catches the other direction: an owner-facing editor that was ADDED and never
 * placed in the tool list. Every file under producer/dashboard/edit/ must be
 * named in some tool's codeRef, or in EDITOR_FILES_WITHOUT_TOOL with a reason.
 */
const EDIT_DIR = "frontend/app/[locale]/producer/dashboard/edit";

function editorFiles() {
  const out = [];
  const walk = (rel) => {
    for (const entry of readdirSync(path.join(REPO_ROOT, rel), {
      withFileTypes: true,
    })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (/\.(jsx?|tsx?)$/.test(entry.name)) out.push(child);
    }
  };
  walk(EDIT_DIR);
  return out;
}

function unclaimed(files, features, exempt) {
  const claimed = new Set(features.flatMap((f) => f.codeRef ?? []));
  return files.filter((file) => !claimed.has(file) && !(file in exempt));
}

describe("the reverse guard — every dashboard editor belongs to a tool (MEH-3416)", () => {
  it("every editor file is in a tool's codeRef or exempt with a reason", () => {
    expect(
      unclaimed(editorFiles(), BUSINESS_FEATURES, EDITOR_FILES_WITHOUT_TOOL),
      "a new dashboard editor needs a place in lib/business-features.js",
    ).toEqual([]);
  });

  it("every exemption names a real file, is not also claimed, and says why", () => {
    const claimed = new Set(BUSINESS_FEATURES.flatMap((f) => f.codeRef ?? []));
    const bad = Object.entries(EDITOR_FILES_WITHOUT_TOOL).filter(
      ([file, why]) =>
        !existsSync(path.join(REPO_ROOT, file)) ||
        claimed.has(file) ||
        why.trim().length < 10,
    );
    expect(bad).toEqual([]);
  });

  it("control: a new editor file with no registry entry is caught", () => {
    const files = editorFiles();
    expect(files.length).toBeGreaterThan(10);
    const ghost = `${EDIT_DIR}/cards/BrandNewToolCard.jsx`;
    expect(
      unclaimed(
        [...files, ghost],
        BUSINESS_FEATURES,
        EDITOR_FILES_WITHOUT_TOOL,
      ),
    ).toEqual([ghost]);
  });
});

describe("copy", () => {
  it.each([
    ["he", he],
    ["en", en],
  ])("%s has a label for every id and every group", (_lang, msgs) => {
    const ns = msgs.business_features;
    expect(ns, "the business_features namespace is missing").toBeTruthy();
    for (const id of IDS) {
      expect(ns.items[id]?.label, `items.${id}.label`).toBeTruthy();
    }
    for (const group of BUSINESS_FEATURE_GROUPS) {
      expect(ns.groups[group]?.label, `groups.${group}.label`).toBeTruthy();
      expect(ns.groups[group]?.lead, `groups.${group}.lead`).toBeTruthy();
    }
  });

  it.each([
    ["he", he],
    ["en", en],
  ])("%s has tips exactly where the registry declares one", (_lang, msgs) => {
    for (const feature of BUSINESS_FEATURES) {
      const hasTip = Boolean(msgs.business_features.items[feature.id]?.tip);
      expect(
        hasTip,
        `${feature.id}: tip present=${hasTip}, declared=${!!feature.tip}`,
      ).toBe(feature.tip === true);
    }
  });

  it.each([
    ["he", he],
    ["en", en],
  ])("%s has no orphan copy under business_features.items", (_lang, msgs) => {
    const orphans = Object.keys(msgs.business_features.items).filter(
      (k) => !IDS.includes(k),
    );
    expect(orphans, "copy for an id the registry does not define").toEqual([]);
  });

  it.each([
    ["he", he],
    ["en", en],
  ])("%s total_line is derived, not a written number", (_lang, msgs) => {
    const line = msgs.business_features.total_line;
    expect(line).toMatch(/\{count[,}]/);
    expect(
      line,
      "the count must come from countVisibleBusinessFeatures()",
    ).not.toMatch(/\d/);
    expect(msgs.business_features.note_line).toBeTruthy();
  });

  it("en copy holds no Hebrew", () => {
    const hebrew = /[֐-׿]/;
    const ns = en.business_features;
    const values = [
      ns.total_line,
      ns.note_line,
      ...Object.values(ns.groups).flatMap((g) => [g.label, g.lead]),
      ...Object.values(ns.items).flatMap((i) =>
        [i.label, i.tip].filter(Boolean),
      ),
    ];
    for (const value of values) expect(hebrew.test(value), value).toBe(false);
  });
});

describe("visibility", () => {
  it("never returns an unverified entry", () => {
    // MEH-3295: the registry holds no unverified entry today, so the old loop
    // ran zero times and this test passed while checking nothing (caught by
    // vitest `expect.requireAssertions`). Plant one, then remove it.
    const planted = {
      ...BUSINESS_FEATURES[0],
      id: "meh3295_planted_unverified",
      status: "unverified",
      flag: undefined,
    };
    BUSINESS_FEATURES.push(planted);
    try {
      const visible = visibleBusinessFeatures().map((f) => f.id);
      expect(visible).not.toContain(planted.id);
      expect(visible.length).toBeGreaterThan(0);
    } finally {
      BUSINESS_FEATURES.pop();
    }
  });

  it("drops rescue_bags when its flag is off, keeps it when on", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    expect(visibleBusinessFeatures().map((f) => f.id)).not.toContain(
      "rescue_bags",
    );

    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    expect(visibleBusinessFeatures().map((f) => f.id)).toContain("rescue_bags");
  });

  it("the count follows the flag", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    const on = countVisibleBusinessFeatures();
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    const off = countVisibleBusinessFeatures();
    // MEH-3703: the weekly routine sits behind the same flag as the bags.
    expect(on - off).toBe(2);
    expect(off).toBeGreaterThan(0); // control: the list is not empty either way
  });

  it("drops the weekly bag routine with the bags", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    expect(visibleBusinessFeatures().map((f) => f.id)).not.toContain(
      "rescue_schedule",
    );
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    expect(visibleBusinessFeatures().map((f) => f.id)).toContain(
      "rescue_schedule",
    );
  });
});

/**
 * MEH-2799 — the /join tiles. Each group shows exactly four tiles (a
 * short title + one line); the rest of the group renders as a ✓ list. The
 * 24 ids and their order are the approved design (handoff SPEC §4), so they
 * are pinned here as data, not derived from the registry they check.
 */
const SPEC_TILES = {
  page: ["gallery_story", "product_details", "hours", "draft_claim"],
  found: ["vanity_link", "discovery", "share_cards", "qr_code"],
  contact: ["primary_cta", "wa_prefill", "delivery_checker", "nav_buttons"],
  return: ["group_buys", "events", "recipes", "rescue_bags"],
  trust: [
    "verified_badge",
    "kashrut_verified",
    "editor_pick",
    "reviews_contacted",
  ],
  insights: ["views", "contact_clicks", "top_cities", "demand_cities"],
};
const TILED = BUSINESS_FEATURES.filter((f) => f.tile);
const visibleTilesOf = (group) =>
  visibleBusinessFeatures()
    .filter((f) => f.group === group && f.tile)
    .map((f) => f.id);

describe("tiles (MEH-2799)", () => {
  it("the tiled ids are exactly the 24 the design names, in group and registry order", () => {
    const byGroup = Object.fromEntries(
      BUSINESS_FEATURE_GROUPS.map((g) => [
        g,
        TILED.filter((f) => f.group === g).map((f) => f.id),
      ]),
    );
    expect(byGroup).toEqual(SPEC_TILES);
    expect(TILED).toHaveLength(24);
  });

  it("exactly 4 visible tiles per group with the rescue flag on", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    for (const group of BUSINESS_FEATURE_GROUPS) {
      expect(visibleTilesOf(group), group).toHaveLength(4);
    }
  });

  it("flag off: 3 tiles in return (rescue_bags drops), 4 everywhere else", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    for (const group of BUSINESS_FEATURE_GROUPS) {
      expect(visibleTilesOf(group), group).toHaveLength(
        group === "return" ? 3 : 4,
      );
    }
    expect(visibleTilesOf("return")).not.toContain("rescue_bags");
  });

  it.each([
    ["he", he],
    ["en", en],
  ])(
    "%s has tile_title + tile_line for every tile, and card copy for every group",
    (_lang, msgs) => {
      const ns = msgs.business_features;
      for (const feature of TILED) {
        expect(
          ns.items[feature.id]?.tile_title,
          `items.${feature.id}.tile_title`,
        ).toBeTruthy();
        expect(
          ns.items[feature.id]?.tile_line,
          `items.${feature.id}.tile_line`,
        ).toBeTruthy();
      }
      for (const group of BUSINESS_FEATURE_GROUPS) {
        expect(
          ns.groups[group]?.card_title,
          `groups.${group}.card_title`,
        ).toBeTruthy();
        expect(
          ns.groups[group]?.card_line,
          `groups.${group}.card_line`,
        ).toBeTruthy();
      }
      expect(
        ns.groups.return?.card_line_no_rescue,
        "groups.return.card_line_no_rescue",
      ).toBeTruthy();
    },
  );

  it.each([
    ["he", he],
    ["en", en],
  ])("%s has no orphan tile/card copy", (_lang, msgs) => {
    const ns = msgs.business_features;
    const tiledIds = new Set(TILED.map((f) => f.id));
    const orphanTiles = Object.entries(ns.items)
      .filter(([id, v]) => (v.tile_title || v.tile_line) && !tiledIds.has(id))
      .map(([id]) => id);
    expect(
      orphanTiles,
      "tile copy on an item the registry does not tile",
    ).toEqual([]);
    expect(Object.keys(ns.groups).sort()).toEqual(
      [...BUSINESS_FEATURE_GROUPS].sort(),
    );
    const allowed = { default: ["label", "lead", "card_title", "card_line"] };
    for (const [group, keys] of Object.entries(ns.groups)) {
      const extra = group === "return" ? ["card_line_no_rescue"] : [];
      expect(Object.keys(keys).sort(), group).toEqual(
        [...allowed.default, ...extra].sort(),
      );
    }
    for (const [id, v] of Object.entries(ns.items)) {
      for (const key of Object.keys(v)) {
        expect(
          ["label", "tip", "tile_title", "tile_line"],
          `items.${id}.${key}`,
        ).toContain(key);
      }
    }
  });

  it("en tile and card copy holds no Hebrew", () => {
    const hebrew = /[֐-׿]/;
    const ns = en.business_features;
    const values = [
      ...TILED.flatMap((f) => [
        ns.items[f.id].tile_title,
        ns.items[f.id].tile_line,
      ]),
      ...Object.values(ns.groups).flatMap((g) =>
        [g.card_title, g.card_line, g.card_line_no_rescue].filter(Boolean),
      ),
    ];
    expect(values.length).toBeGreaterThan(48); // control: the walk found the strings
    for (const value of values) expect(hebrew.test(value), value).toBe(false);
  });

  it("the contact copy stays channel-neutral (product_wa no longer says WhatsApp-only)", () => {
    expect(he.business_features.items.product_wa.label).not.toMatch(/וואטסאפ/);
    expect(en.business_features.items.product_wa.label).not.toMatch(/WhatsApp/);
  });
});

/**
 * MEH-4896 — the editor guard reads one folder, so orders, customers, the month
 * summary and product discounts all shipped without a place in the tool list.
 * This one starts from what a business can DO: every /producers/me route
 * and every other write outside admin and sign-in has a row in
 * fixtures/owner-surface-tools.tsv with a tool id or a reason. Dashboard pages
 * have their own guard (DashboardPlacementGuard.test.js).
 * openapi.json is kept equal to the routers by openapi-codegen-drift-guard.sh.
 */
const SURFACE_FILE = path.join(
  __dirname,
  "fixtures",
  "owner-surface-tools.tsv",
);
const OTHER_AUDIENCES = [
  "/admin",
  "/auth",
  "/users",
  "/oauth",
  "/webhook",
  "/mcp",
];
const METHODS = ["get", "post", "put", "patch", "delete"];

function ownerRoutes(openapi) {
  return Object.entries(openapi.paths).flatMap(([route, operations]) =>
    METHODS.filter((method) => method in operations)
      .filter(
        (method) =>
          route.startsWith("/producers/me") ||
          (method !== "get" &&
            !OTHER_AUDIENCES.some((prefix) => route.startsWith(prefix))),
      )
      .map((method) => `${method.toUpperCase()} ${route}`),
  );
}

function surfaceRows() {
  return readFileSync(SURFACE_FILE, "utf8")
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => line.split("\t"));
}

describe("the surface guard — every owner action belongs to a tool (MEH-4896)", () => {
  const openapi = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "backend/openapi.json"), "utf8"),
  );
  const surface = ownerRoutes(openapi);
  const rows = surfaceRows();
  const listed = rows.map(([entry]) => entry);
  const missing = (entries) =>
    entries.filter((entry) => !listed.includes(entry));

  it("every route has a row", () => {
    expect(
      missing(surface),
      "add a row to __tests__/fixtures/owner-surface-tools.tsv; a new tool also needs a place in lib/business-features.js",
    ).toEqual([]);
  });

  it("no row names a route that is gone, and none is listed twice", () => {
    expect(listed.filter((entry) => !surface.includes(entry))).toEqual([]);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("every row names a real tool or says why it is not one", () => {
    const bad = rows.filter(
      ([, tool = ""]) => !IDS.includes(tool) && !/^none: .{10,}/.test(tool),
    );
    expect(bad).toEqual([]);
  });

  it("control: a new owner route is caught, a new admin route is not", () => {
    expect(surface.length).toBeGreaterThan(200);
    const ghosts = ownerRoutes({
      paths: {
        "/producers/me/brand-new": { post: {} },
        "/admin/brand-new": { post: {} },
      },
    });
    expect(ghosts).toEqual(["POST /producers/me/brand-new"]);
    expect(missing([...surface, ...ghosts])).toEqual(ghosts);
  });
});
