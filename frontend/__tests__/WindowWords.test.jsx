/**
 * Module:   WindowWords.test
 * Purpose:  The count that fails a window with too much text: what it counts,
 *           what it leaves out, and that it is on for the whole suite.
 * Related:  __tests__/helpers/window-words.js, __tests__/setup.js
 * History:  Refs MEH-4237 (creation, 27/12/2026)
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { explainingLines, OVER_BUDGET, tooManyWords, WINDOW_BUDGET } from "./helpers/window-words";

/** A window that is not in the page, so the suite-wide check does not see it. */
function windowOf(html, testid = "a-new-window") {
  const el = document.createElement("div");
  el.setAttribute("role", "dialog");
  el.setAttribute("data-testid", testid);
  el.innerHTML = html;
  return el;
}
const line = (n) => `<p>${Array.from({ length: n }, (_, i) => `מילה${i}`).join(" ")}</p>`;

describe("the words of an open window", () => {
  it("many short lines together are too much, although each one is short", () => {
    const lines = Math.floor(WINDOW_BUDGET / 9) + 1;
    expect(tooManyWords(windowOf(line(9).repeat(lines)))).toContain(`${lines * 9} explaining words`);
  });

  it("a window at the limit passes", () => {
    expect(tooManyWords(windowOf(line(WINDOW_BUDGET)))).toBeNull();
  });

  it("an empty window passes", () => {
    expect(tooManyWords(windowOf(""))).toBeNull();
  });

  it("buttons, labels, headings and errors are not counted", () => {
    const inside = "<h2>כותרת של החלון הזה כאן</h2><label>שם מלא של מי שמזמין</label><button><span>שליחת הבקשה לבית העסק עכשיו</span></button><p role='alert'>הבקשה לא נשלחה ואפשר לנסות שוב</p>";
    expect(explainingLines(windowOf(inside))).toEqual([]);
  });

  it("text behind a line she opens herself is not counted, open or closed", () => {
    const fold = (open) => `<details ${open}><summary>פרטים</summary><p>כאן כתוב כל מה שלא חייבים</p></details>`;
    const seller = '<button aria-expanded="true" aria-controls="seller">פרטי המוכר</button><div id="seller"><p>המוכר הוא המאפייה של רותי מחיפה</p></div>';
    const el = windowOf(fold("") + fold("open") + seller);
    el.setAttribute("role", "presentation"); // in the page for the id lookup, unseen by the suite-wide check
    document.body.append(el);
    expect(explainingLines(el)).toEqual([]);
    el.remove();
  });

  it("a sentence with a link inside counts once", () => {
    expect(explainingLines(windowOf('<p>הפרטים עוברים לבית העסק. <a href="/privacy">למדיניות הפרטיות</a></p>'))).toHaveLength(1);
  });

  it("is on for every test file, and the exceptions are the known two", () => {
    expect(fs.readFileSync(path.resolve("__tests__/setup.js"), "utf8")).toMatch(/^installWindowWords\(\);$/m);
    expect(Object.keys(OVER_BUDGET)).toEqual(["order-sheet", "registration-sheet"]);
  });
});
