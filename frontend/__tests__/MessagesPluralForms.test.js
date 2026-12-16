// @ts-check
/**
 * Sapir 15/12: «הסרת סינון היום» stayed on screen with two days chosen, and no
 * test saw it, because tests read message KEYS, never the sentence a number or
 * a list makes. Big sites keep the singular and plural in the message itself
 * (ICU `{count, plural, one {…} other {…}}`) and test the one case.
 *
 * This reads every he.json value that takes a count-like value without a
 * plural form, puts 1 in it, and fails when the result reads «1 <plural noun>»
 * («1 ימים», «1 ביקורות»). The 63 that did so on 15/12 were rewritten as
 * ICU plurals (skill hebrew-i18n: one «יום אחד», two «יומיים», other); a
 * «many» variant whose caller never passes 1 gets the plural form too, since
 * the caller can change and the form costs nothing.
 *
 * Blind spots, said plainly: a list value ({day}, {days} as names) and a fixed
 * singular word next to it (the «היום» case) are not numbers; the day-list
 * test in HomeEmptyStateCauseAware.test.jsx covers that one.
 * Source-text test by nature (rule MEH-3531 allows it for a config shape).
 */
import { describe, it, expect } from "vitest";
import he from "../messages/he.json";

const NUM = /\{(count|n|num|total|loaded|shown|remaining|left|days|hours|minutes|weeks|months|items|people|seats|units|qty|quantity)\}/g;
const READS_WRONG = [/(?<![\d.,])1 [א-ת]{2,}(?:ים|ות)(?![א-ת])/u, /(?<![\d.,])1 [א-ת]+ [א-ת]{2,}(?:ים|ות)(?![א-ת])/u];

function withOne(value) {
  return value.replace(NUM, "1");
}

function readsWrongWithOne(value) {
  if (/plural,/.test(value)) return false;
  if (!new RegExp(NUM.source).test(value)) return false;
  const one = withOne(value);
  return READS_WRONG.some((re) => re.test(one));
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

  it("no string reads wrong with 1", () => {
    // The probe ran over the real file: count the strings it looked at.
    let scanned = 0;
    const walk = (node) => Object.values(node).forEach((v) => {
      if (v && typeof v === "object") walk(v);
      else if (typeof v === "string" && new RegExp(NUM.source).test(v)) scanned += 1;
    });
    walk(he);
    expect(scanned).toBeGreaterThan(50);
    expect(offenders(), "use {count, plural, one {…} two {…} other {…}} for these").toEqual([]);
  });
});
