import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import he from "../messages/he.json";
import en from "../messages/en.json";
import { CROSS_STEP_REQUIRED } from "@/app/[locale]/register/producer/registerProducerShared";

/**
 * MEH-2795 — a raw i18n key reached the screen.
 *
 * On /register/producer step 3, `auth.register.producer.fields.license_what_is_it`
 * rendered as the literal key under the licence-number field, because the
 * caller (RegisterProducerClient.jsx:1422, added by MEH-951) read a key that
 * neither locale defined. next-intl returns the KEY PATH for a missing
 * message rather than throwing or returning undefined, so nothing anywhere
 * failed — the string simply appeared to a business owner mid-signup.
 *
 * This walks the component for the keys it actually reads and asserts each
 * one exists, which is the general form of the bug rather than a patch for
 * this one key.
 *
 * DISCRIMINATION: delete `license_what_is_it` from he.json → red, naming it.
 * The pre-fix tree reds here and nowhere else in the suite.
 */
const ROOT = path.resolve(__dirname, "..");
// MEH-3294: the wizard's frames live in ./steps/*, so the form is the main
// file plus every step file.
const SOURCE_DIR = "app/[locale]/register/producer";
const SOURCES = [
  `${SOURCE_DIR}/RegisterProducerClient.jsx`,
  ...readdirSync(path.join(ROOT, SOURCE_DIR, "steps")).map((f) => `${SOURCE_DIR}/steps/${f}`),
  "components/producer/MarketStandsField.jsx", // a step's field, shared with the dashboard
];

/** Translators a file declares → their namespace. `t` is the root one when it
 * arrives as a prop (the wizard's older steps). */
function translatorsIn(src, file) {
  const found = new Map([["t", ""]]);
  const declared = new Set();
  for (const [, name, arg] of src.matchAll(/\bconst (\w+) = useTranslations\(([^)]*)\)/g)) {
    const ns = arg.replaceAll('"', "");
    if (declared.has(name) && found.get(name) !== ns) throw new Error(`${file}: two namespaces under the name ${name}`);
    declared.add(name);
    found.set(name, ns);
  }
  return found;
}

/** The full path of every `t("…")` literal the form reads, deduped: a
 * namespaced translator's key counts under its namespace. */
function keysReadBy(relPaths) {
  const keys = new Set();
  for (const file of relPaths) {
    const src = readFileSync(path.join(ROOT, file), "utf8");
    for (const [name, ns] of translatorsIn(src, file)) {
      for (const [, key] of src.matchAll(new RegExp(`\\b${name}\\(\\s*"([a-zA-Z0-9_.]+)"`, "g"))) {
        keys.add(ns ? `${ns}.${key}` : key);
      }
    }
  }
  return [...keys];
}

const lookup = (messages, dotted) =>
  dotted.split(".").reduce((node, part) => (node == null ? undefined : node[part]), messages);

describe("MEH-2795 — the signup form never renders a raw key", () => {
  const keys = keysReadBy(SOURCES);

  it("control: the scan actually found keys to check", () => {
    // Without this, "0 missing" would also be the answer if the regex broke.
    expect(keys.length).toBeGreaterThan(20);
    // A key the last step reads (the licence field that anchored this left signup, Sapir 22/11).
    expect(keys).toContain("auth.register.producer.terms.declaration");
    // A key read through a namespaced translator (the import steps, MEH-297).
    expect(keys).toContain("auth.register.producer.import.scan_failed");
  });

  it.each([
    ["he", he],
    ["en", en],
  ])("%s defines every key the form reads", (_locale, messages) => {
    const missing = keys.filter((k) => typeof lookup(messages, k) !== "string");
    expect(missing, "next-intl renders the key path itself for these").toEqual([]);
  });

  it("the licence hint is its own line, not a duplicate of the required hint", () => {
    const fields = he.auth.register.producer.fields;
    expect(fields.license_what_is_it).not.toBe(fields.license_required_hint);
    expect(fields.license_what_is_it).not.toBe(fields.license_pending_optin_hint);
  });

  it("does not leak into the admin form namespace", () => {
    // admin.producers.form.fields carries its own copy of the licence labels
    // and is a different surface; the signup form re-provides it (MEH-2233).
    expect(he.admin.producers.form.fields.license_what_is_it).toBeUndefined();
    expect(en.admin.producers.form.fields.license_what_is_it).toBeUndefined();
  });

  // The required-field list names its messages in data, so the scan above
  // does not see them (MEH-4821: one pointed at a deleted key).
  it.each([["he", he], ["en", en]])("%s has every message CROSS_STEP_REQUIRED can name", (_lang, messages) => {
    const named = CROSS_STEP_REQUIRED.flatMap(({ messageKey }) =>
      typeof messageKey === "function" ? [messageKey({}), messageKey({ city: "x" })] : [messageKey]);
    expect(named.length).toBeGreaterThan(2);
    const full = named.map((key) => (key.startsWith("forms.") ? key : `auth.register.producer.validation.${key}`));
    expect(full.filter((key) => typeof lookup(messages, key) !== "string")).toEqual([]);
  });
});
