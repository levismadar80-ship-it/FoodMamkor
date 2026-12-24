// @ts-check
/**
 * Module:   rolling-digits
 * Purpose:  Which digits of a sum changed, and through which digits each one
 *           passes on the way («45» → «52»: 4,5 and 5,4,3,2).
 * Does NOT: draw anything (components/ui/RollingAmount.jsx).
 * History:  23/12/2026 (creation, with RollingAmount)
 */

const DIGIT = /^\d$/;

/** Places counted from the units: 0 the units, 1 the tens, -1 the tenths. @param {string} text */
function byPlace(text) {
  const point = text.indexOf(".");
  const whole = [...(point === -1 ? text : text.slice(0, point))].filter((c) => DIGIT.test(c)).length;
  /** @type {Map<number, string>} */
  const digits = new Map();
  /** @type {{ index: number, place: number }[]} */
  const places = [];
  let seen = 0;
  [...text].forEach((c, index) => {
    if (!DIGIT.test(c)) return;
    const place = whole - 1 - seen;
    seen += 1;
    digits.set(place, c);
    places.push({ index, place });
  });
  return { digits, places };
}

/**
 * The columns that move, by their index in `next`. A place the old sum did not
 * have starts from 0, so «95» → «105» grows its hundreds from nothing.
 * @param {string} prev
 * @param {string} next
 * @returns {{ index: number, steps: string[] }[]}
 */
export function rollingColumns(prev, next) {
  const before = byPlace(prev).digits;
  const after = byPlace(next);
  return after.places.flatMap(({ index, place }) => {
    const from = Number(before.get(place) ?? "0");
    const to = Number(after.digits.get(place));
    if (from === to) return [];
    const step = to > from ? 1 : -1;
    const steps = [];
    for (let d = from; d !== to + step; d += step) steps.push(String(d));
    return [{ index, steps }];
  });
}
