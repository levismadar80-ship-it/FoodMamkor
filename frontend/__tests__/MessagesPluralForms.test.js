// @ts-check
/**
 * Sapir 15/12: «הסרת סינון היום» stayed on screen with two days chosen, and no
 * test saw it, because tests read message KEYS, never the sentence a number or
 * a list makes. Big sites keep the singular and plural in the message itself
 * (ICU `{count, plural, one {…} other {…}}`) and test the one case.
 *
 * This reads every he.json value that takes a count-like value without a
 * plural form, puts 1 in it, and fails when the result reads «1 <plural noun>»
 * («1 ימים», «1 ביקורות»). Strings that did so on 15/12 are listed in
 * fixtures/plural-forms-baseline.json; that list only shrinks. A string whose
 * caller never passes 1 (a «many» variant) is fixed or listed with a reason in
 * the PR, not left to this heuristic.
 *
 * Blind spots, said plainly: a list value ({day}, {days} as names) and a fixed
 * singular word next to it (the «היום» case) are not numbers; the day-list
 * test in HomeEmptyStateCauseAware.test.jsx covers that one.
 * Source-text test by nature (rule MEH-3531 allows it for a config shape).
 */
import { describe, it, expect } from "vitest";
import he from "../messages/he.json";
import baseline from "./fixtures/plural-forms-baseline.json";

const NUM = /\{(count|n|num|total|loaded|shown|remaining|left|days|hours|minutes|weeks|months|items|people|seats|units|qty|quantity)\}/g;
const READS_WRONG = /(^|[^\d.,])1 (?:[א-ת]+ )?[א-ת]{2,}(ים|ות)(?=$|[^א-ת])/;

function withOne(value) {
  return value.replace(NUM, "1");
}

function readsWrongWithOne(value) {
  if (/plural,/.test(value)) return false;
  if (!new RegExp(NUM.source).test(value)) return false;
  return READS_WRONG.test(withOne(value));
}

function offenders() {
  const out = [];
  const walk = (node, path) => {
    for (const [key, value] of Object.entries(node)) {
      const at = path ? `${path}.${key}` : key;
      if (value && typeof value === "object") walk(value, at);
      else if (typeof value === "string" && readsWrongWithOne(value)) out.push(at);
    }
  };
  walk(he, "");
  return out.sort();
}

describe("he.json: a count of 1 never reads «1 ימים»", () => {
  it("self-test: catches the bad shape and passes the plural form (control first)", () => {
    expect(readsWrongWithOne("אפשר לבקש עד {days} ימים קדימה")).toBe(true);
    expect(readsWrongWithOne("{count} ביקורות")).toBe(true);
    expect(readsWrongWithOne("{count, plural, one {ביקורת אחת} other {# ביקורות}}")).toBe(false);
    expect(readsWrongWithOne("מוצר {current} מתוך {total}")).toBe(false);
    // anchored to a real string: home.producers.counter has no plural noun after the number
    expect(readsWrongWithOne(he.home.producers.counter)).toBe(false);
  });

  it("no new string reads wrong with 1 (the 15/12 list only shrinks)", () => {
    const found = offenders();
    expect(found.length).toBeGreaterThan(0); // the probe ran over the real file
    const added = found.filter((key) => !baseline.includes(key));
    expect(added, "use {count, plural, one {…} other {…}} for these").toEqual([]);
  });

  it("a fixed string leaves the baseline (so the list shrinks)", () => {
    const found = new Set(offenders());
    const stale = baseline.filter((key) => !found.has(key));
    expect(stale, "remove these from fixtures/plural-forms-baseline.json").toEqual([]);
  });
});
