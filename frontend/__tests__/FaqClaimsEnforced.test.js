import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import he from "@/messages/he.json";
import { FAQ_CLAIMS } from "./faq-claims/ledger";

/**
 * MEH-4406 (Sapir 14/12): every FAQ answer that says what the site does is
 * backed by code, without her having to ask. Each answer in he.json is either
 * in the ledger (its claims run, its text is pinned by sha) or in
 * faq-claims/unbacked.txt (a ratchet of older answers that only shrinks).
 * A new answer, or a changed one, cannot land without its claims.
 *
 * Reads source text in one place only: a "vitest:" / "pytest:" reference is
 * checked to name a test that exists, because CI runs that test itself.
 */

const FRONTEND = path.resolve(__dirname, "..");
const REPO = path.resolve(FRONTEND, "..");

/** An FAQ answer: a key under a path segment containing «faq», named `a` or `a_…`. */
function faqAnswerKeys(messages) {
  const out = [];
  const walk = (node, trail) => {
    if (typeof node === "string") {
      const leaf = trail.at(-1);
      if (trail.some((t) => t.includes("faq")) && /^a(_|$)/.test(leaf)) out.push(trail.join("."));
      return;
    }
    if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) walk(v, [...trail, k]);
  };
  walk(messages, []);
  return out.sort();
}

const valueAt = (key) => key.split(".").reduce((o, k) => o?.[k], he);
const sha12 = (text) => createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);

function readUnbacked() {
  const file = path.join(__dirname, "faq-claims", "unbacked.txt");
  return new Map(
    readFileSync(file, "utf8")
      .split("\n")
      .filter((l) => l.trim() && !l.startsWith("#"))
      .map((l) => l.trim().split(/\s+/)),
  );
}

function refExists(ref) {
  const [kind, rest] = ref.split(/:(.*)/s);
  const [file, name] = rest.split("::");
  const full = path.join(kind === "pytest" ? REPO : FRONTEND, file);
  if (!existsSync(full)) return `${ref}: file not found`;
  const src = readFileSync(full, "utf8");
  const found =
    kind === "pytest"
      ? new RegExp(`^def ${name}\\(`, "m").test(src)
      : src.includes(`it(${JSON.stringify(name)}`) || src.includes(`test(${JSON.stringify(name)}`);
  return found ? null : `${ref}: no test with that name`;
}

describe("MEH-4406 · FAQ answers are backed by code", () => {
  const keys = faqAnswerKeys(he);
  const unbacked = readUnbacked();

  it("finds the FAQ answers (control: the shopper FAQ is among them)", () => {
    expect(keys).toContain("shopper_faq.items.pay.a");
    expect(keys.length).toBeGreaterThan(30);
  });

  it("every FAQ answer is in the ledger or in unbacked.txt, never both, never neither", () => {
    const problems = keys.flatMap((k) => {
      const inLedger = k in FAQ_CLAIMS;
      const inBaseline = unbacked.has(k);
      if (inLedger && inBaseline) return [`${k}: in both — delete its unbacked.txt line`];
      if (!inLedger && !inBaseline) return [`${k}: new answer with no claims — add it to faq-claims/ledger.js`];
      return [];
    });
    const gone = [...unbacked.keys(), ...Object.keys(FAQ_CLAIMS)].filter((k) => !keys.includes(k));
    expect([...problems, ...gone.map((k) => `${k}: no such answer — delete its entry`)]).toEqual([]);
  });

  it("an unbacked answer that changes must move to the ledger", () => {
    const changed = [...unbacked].filter(([k, sha]) => valueAt(k) !== undefined && sha12(valueAt(k)) !== sha);
    expect(changed.map(([k]) => `${k}: text changed — back its claims in faq-claims/ledger.js`)).toEqual([]);
  });

  it("a backed answer's text is the one its claims were checked against", () => {
    const stale = Object.entries(FAQ_CLAIMS)
      .filter(([k, { sha }]) => valueAt(k) !== undefined && sha12(valueAt(k)) !== sha)
      .map(([k]) => `${k}: text changed to sha ${sha12(valueAt(k))} — re-check its claims, then update sha`);
    expect(stale).toEqual([]);
  });

  for (const [key, { claims }] of Object.entries(FAQ_CLAIMS)) {
    it(`${key}: every claim holds in code`, async () => {
      expect(claims.length).toBeGreaterThan(0);
      for (const { says, check } of claims) {
        if (typeof check === "function") {
          expect(await check(), says).toBe(true);
        } else {
          expect(refExists(check), says).toBeNull();
        }
      }
    });
  }
});
