// @ts-check
/**
 * MEH-4354 — the vitest twin of tests/test_meh4354_badge_registry.py.
 *
 * CI runs pytest only when backend/tests/.github change, so a PR that edits
 * only CODE_TO_KEY or a hasCert(...) case would skip the Python guard. This
 * file runs on every frontend PR and checks the same thing from this side:
 * the site's kashrut and certificate codes equal the server's
 * (backend/app/services/trust_tier.py).
 *
 * The server lists and the hasCert codes are read as text: nothing in vitest
 * runs Python, and hasCert is a private helper inside lib/badges.js.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CODE_TO_KEY } from "@/components/KashrutBadgeStrip";
import { CERT_CODE_TO_KEY } from "@/lib/use-badge-code-label";
import { BADGE_CONFIG } from "@/lib/badges";
import { SUPERVISOR_REQUEST_CODES } from "@/lib/use-badge-code-label";
import en from "../messages/en.json";
import he from "../messages/he.json";

const ROOT = resolve(__dirname, "../..");
const TRUST_TIER = readFileSync(resolve(ROOT, "backend/app/services/trust_tier.py"), "utf8");
const BADGES = readFileSync(resolve(ROOT, "frontend/lib/badges.js"), "utf8");

const SUPERVISORS = readFileSync(resolve(ROOT, "backend/app/kashrut_supervisors.py"), "utf8");

/** Codes inside `NAME = frozenset({ ... })`, comments stripped. */
function pyFrozenset(src, name) {
  const m = src.match(new RegExp(`^${name} = frozenset\\(\\s*\\{([\\s\\S]*?)\\}\\s*\\)`, "m"));
  if (!m) throw new Error(`${name} not found in trust_tier.py`);
  const body = m[1].replace(/#[^\n]*/g, "");
  return new Set([...body.matchAll(/"([a-z-]+)"/g)].map((x) => x[1]));
}

function siteCertCodes(src) {
  const code = src.replace(/\/\/[^\n]*/g, "");
  return new Set([...code.matchAll(/hasCert\(\s*producer\s*,\s*"([a-z-]+)"\s*\)/g)].map((x) => x[1]));
}

const sorted = (s) => [...s].sort();

describe("badge codes: server and site agree (MEH-4354)", () => {
  const serverKashrut = pyFrozenset(TRUST_TIER, "VALID_BADGE_CODES");
  const serverCert = pyFrozenset(TRUST_TIER, "CERT_BADGE_CODES");

  it("control: the parsers read the real files", () => {
    // an empty parse would make both comparisons below pass for the wrong reason
    expect(serverKashrut.has("mehadrin")).toBe(true);
    expect(serverCert.has("olive-oil-board")).toBe(true);
    expect(siteCertCodes(BADGES).has("olive-oil-board")).toBe(true);
  });

  it("kashrut: CODE_TO_KEY keys equal VALID_BADGE_CODES", () => {
    expect(sorted(Object.keys(CODE_TO_KEY))).toEqual(sorted(serverKashrut));
  });

  it("certificates: hasCert codes in lib/badges.js equal CERT_BADGE_CODES", () => {
    expect(sorted(siteCertCodes(BADGES))).toEqual(sorted(serverCert));
  });

  // MEH-4159: the owner card, the admin queue and the admin panel all offer and
  // name certificates from this one map.
  it("certificates: CERT_CODE_TO_KEY covers CERT_BADGE_CODES, each with a real badge and label", () => {
    expect(sorted(Object.keys(CERT_CODE_TO_KEY))).toEqual(sorted(serverCert));
    for (const key of Object.values(CERT_CODE_TO_KEY)) {
      expect(BADGE_CONFIG[key]?.key).toBe(key);
      expect(he.badges[key].label).toBeTruthy();
    }
  });

  // MEH-4467: the server's own Hebrew names (the AI answers read them) are the
  // words the site shows, and English has one for each.
  it("«מי משגיח»: every body has the server's name in he.json and a name in en.json", () => {
    const names = Object.fromEntries([...SUPERVISORS.matchAll(/^\s+"(sup-[a-z-]+)": "([^"]+)",$/gm)].map((m) => [m[1], m[2]]));
    expect(Object.keys(names).length).toBeGreaterThan(5);
    expect(sorted([...Object.keys(names), "sup-other"])).toEqual(sorted(SUPERVISOR_REQUEST_CODES));
    for (const [code, name] of Object.entries(names)) expect(he.kashrut.supervisors[code], code).toBe(name);
    expect(sorted(Object.keys(en.kashrut.supervisors))).toEqual(sorted(SUPERVISOR_REQUEST_CODES));
    expect(JSON.stringify(en.kashrut.supervisors)).not.toMatch(/[\u0590-\u05FF]/);
  });
});
