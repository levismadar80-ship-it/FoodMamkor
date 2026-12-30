/**
 * Module:   RepeatedLines.test
 * Purpose:  The count that fails a sentence shown on every row: what it counts,
 *           what it leaves out, and that it is on for the whole suite.
 * Related:  __tests__/helpers/repeated-lines.js, __tests__/setup.js
 * History:  Refs MEH-4237 (creation, 30/12/2026)
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import he from "../messages/he.json";
import { KNOWN, MAX_TIMES, repeatedLines } from "./helpers/repeated-lines";

/** A list that is not in the page, so the suite-wide check does not see it. */
function listOf(rows) {
  const el = document.createElement("ul");
  el.innerHTML = rows.map((row) => `<li>${row}</li>`).join("");
  return el;
}
const times = (n, html) => Array.from({ length: n }, () => html);
/** One of ours with a value inside, the kind spec 68 skips. */
const OURS = he.directory.not_a_party.named.replace("{name}", "משק הגליל");
const SAID = `<p>${OURS}</p>`;

describe("a sentence said on every row", () => {
  it("is reported with how many times it shows", () => {
    expect(repeatedLines(listOf(times(MAX_TIMES, SAID)))).toEqual([{ text: OURS, times: MAX_TIMES }]);
  });

  it("twice, or not at all, passes", () => {
    expect(repeatedLines(listOf(times(MAX_TIMES - 1, SAID)))).toEqual([]);
    expect(repeatedLines(listOf([]))).toEqual([]);
  });

  it.each([
    ["a row's own button", `<button><span>${OURS}</span></button>`],
    ["a field's label", `<label>${OURS}</label>`],
    ["a short fact", `<p>${he.settings.products.diet_offers.not_right}</p>`],
    ["what a business wrote", "<p>לחם מחמצת שאנחנו אופים כל בוקר</p>"],
    ["a switch's name", `<span id="s">${OURS}</span><button aria-labelledby="s"></button>`],
    ["a row's own number", `<p>${OURS} 60 ₪</p>`],
  ])("%s on each row is not a repeat", (_what, html) => {
    expect(repeatedLines(listOf(times(MAX_TIMES, html)))).toEqual([]);
  });

  it("a field's own line is not a repeat", () => {
    const field = (_, i) => `<input aria-describedby="e${i}"><p id="e${i}">${OURS}</p>`;
    expect(repeatedLines(listOf(Array.from({ length: MAX_TIMES }, field)))).toEqual([]);
  });

  it("a sentence with a bold word inside counts once for each row", () => {
    expect(repeatedLines(listOf(times(MAX_TIMES, `<p>${OURS.replace("משק הגליל", "<b>משק הגליל</b>")}</p>`)))).toHaveLength(1);
  });

  it("is on for every test file, and the known repeats are four", () => {
    expect(KNOWN).toHaveLength(4);
    expect(fs.readFileSync(path.resolve("__tests__/setup.js"), "utf8")).toMatch(/^installRepeatedLines\(\);$/m);
  });
});
