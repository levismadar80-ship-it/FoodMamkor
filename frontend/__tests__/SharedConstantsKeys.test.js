// MEH-4467: the server's limits live in two generated files, one small (every
// page) and one for the forms. A screen that reads a key from the wrong file
// gets `undefined` and breaks when it opens; six did after a join (31/12/2026).
// Reads `NAME.a.b` where NAME is the file's default import. Does NOT see a
// computed key (`NAME[key]`) or a destructured one.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import small from "../lib/server-constants.json";
import forms from "../lib/server-form-constants.json";

const ROOT = path.resolve(__dirname, "..");
const IMPORT = /import (\w+) from "[^"\n]*\/server-(form-)?constants\.json"/g;

/** @param {any} node @param {string[]} keys */
function missing(node, keys) {
  for (const key of keys) {
    if (node === null || typeof node !== "object" || Array.isArray(node)) return false;
    if (!(key in node)) return true;
    node = node[key];
  }
  return false;
}

/** The reads in `code` that its own file does not hold. @param {string} code */
const wrong = (code) =>
  [...code.matchAll(IMPORT)].flatMap(([, name, isForms]) =>
    [...code.matchAll(new RegExp(`\\b${name}((?:\\.\\w+)+)`, "g"))]
      .filter(([, keys]) => missing(isForms ? forms : small, keys.slice(1).split(".")))
      .map(([read]) => read));

describe("a limit is read from the file that holds it", () => {
  it("finds a key of the other file, and lets the right one pass", () => {
    const read = (/** @type {string} */ file) => `import S from "@/lib/${file}.json";\nS.field_max.StepAnswerIn.text;`;
    expect(wrong(read("server-constants"))).toHaveLength(1);
    expect(wrong(read("server-form-constants"))).toEqual([]);
  });

  it("app/, components/, lib/ and hooks/", () => {
    const sources = ["app", "components", "lib", "hooks"].flatMap((dir) =>
      fs.readdirSync(path.join(ROOT, dir), { recursive: true })
        .map((file) => path.join(dir, String(file)))
        .filter((file) => /\.(?:jsx?|tsx?)$/.test(file)));
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.flatMap((file) => wrong(fs.readFileSync(path.join(ROOT, file), "utf8")).map((read) => `${file}: ${read}`))).toEqual([]);
  });
});
