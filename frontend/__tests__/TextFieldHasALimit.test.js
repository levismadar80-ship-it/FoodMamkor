/**
 * MEH-4467 — a free-text field stops where the server stops. Without it a long
 * recipe was sent whole, the server kept the first 5,000 letters and answered
 * «saved» (services/sanitization.sanitize_text cuts without a word), or refused
 * the form after everything was typed.
 *
 * The limit comes from the server: {...serverTextLimit(SHARED.…)}, see
 * scripts/shared_constants.py. A field with no limit fails here unless it is
 * in the baseline, which only shrinks: search boxes, one-time codes, a name
 * typed to confirm a delete, sign-in emails (checked by form, not by length)
 * and fields whose component counts the letters itself.
 * Lowered a file's number? Lower it in the fixture too.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";
import BASELINE from "./fixtures/text-fields-without-limit.json";

const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(__dirname, "..");
const FIELDS = new Set(["Input", "EmailField", "Textarea", "TextInput", "FieldAction", "input", "textarea"]);
const FREE_TEXT = new Set(["text", "email"]);
/** Only a file that draws a field is parsed: all of them took 6 s on a busy machine. */
const DRAWS_A_FIELD = new RegExp(`<\\s*(${[...FIELDS].join("|")})\\b`);
const NUMBERS = new Set(["numeric", "decimal", "tel"]);

/** @param {string} code */
export function unlimited(code) {
  let count = 0;
  if (!DRAWS_A_FIELD.test(code)) return count;
  traverse(parse(code, { sourceType: "module", plugins: ["jsx"] }), {
    noScope: true, // names are read as written, so no table of variables is built
    JSXOpeningElement({ node }) {
      if (!FIELDS.has(node.name.name)) return;
      const props = {};
      let limited = false;
      for (const attr of node.attributes) {
        if (attr.type === "JSXSpreadAttribute") limited ||= attr.argument.callee?.name === "serverTextLimit";
        else props[attr.name.name] = attr.value?.type === "StringLiteral" ? attr.value.value : "code";
      }
      if (limited || "maxLength" in props || NUMBERS.has(props.inputMode)) return;
      if (FREE_TEXT.has(props.type ?? "text")) count += 1;
    },
  });
  return count;
}

const files = execFileSync("git", ["ls-files", "app", "components"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  // The shared inputs pass on what they get; the gallery is not on the site.
  .filter((file) => /\.jsx?$/.test(file) && !/^components\/ui\/|\/dev\/components\//.test(file));

describe("free-text fields", () => {
  it("counts a bare field and not a limited one", () => {
    expect(unlimited('<Input value={a} />')).toBe(1);
    expect(unlimited('<textarea value={a} {...serverTextLimit(SHARED.x)} />')).toBe(0);
    expect(unlimited('<Input value={a} maxLength={MAX} />')).toBe(0);
    expect(unlimited('<Input type="date" />')).toBe(0);
    expect(unlimited('<FieldAction id="q" label={l} action={a} value={v} />')).toBe(1);
    expect(unlimited('<FieldAction id="q" label={l} action={a} value={v} maxLength={120} />')).toBe(0);
  });

  it("each has the server's limit, except the ones listed", () => {
    const now = {};
    for (const file of files) {
      const count = unlimited(fs.readFileSync(path.join(ROOT, file), "utf8"));
      if (count) now[file] = count;
    }
    expect(now).toEqual(BASELINE);
  });
});
