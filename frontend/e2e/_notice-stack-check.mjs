// One check of _screen-checks.mjs, in its own file so that one stays under the size limit.

/**
 * Message boxes that stand together (Sapir 30/12, MEH-4467).
 *
 * The joining form showed two green notices, one right under the other, with
 * black words in one and green words in the next. Each was fine alone, so no
 * check of one component could see it.
 *
 * Reads every tinted box with an edge and at most 300 characters that holds no
 * field and no picture, and reports two that are neighbours in one parent with
 * less than 40px between them and the same ground.
 * Not seen: two boxes in different parents, and a list of alike cards (three
 * or more).
 * @param {import("@playwright/test").Page} page
 */
export async function noticeStackChecks(page) {
  return page.evaluate(() => {
    const NEAR = 40;
    const LONGEST = 300;
    const PALE = 200;
    const TINT = 8;
    const words = (el) => (el.innerText || "").trim().replace(/\s+/g, " ");
    const isNotice = (el) => {
      const s = getComputedStyle(el);
      const [r, g, b, a = 1] = (s.backgroundColor.match(/[\d.]+/g) || []).map(Number);
      const tinted = a > 0 && Math.min(r, g, b) > PALE && Math.max(r, g, b) - Math.min(r, g, b) > TINT;
      return tinted && parseFloat(s.borderTopWidth) > 0 && s.visibility === "visible" && el.getClientRects().length > 0
        && words(el).length > 0 && words(el).length <= LONGEST && !el.matches("a,button,label,input,li") && !el.querySelector("input,select,textarea,img");
    };
    const main = document.querySelector("main") || document.body;
    const boxes = [...main.querySelectorAll("div,p,section,aside")].filter(isNotice);
    const out = [];
    for (const el of boxes) {
      const next = el.nextElementSibling;
      if (!next || !boxes.includes(next)) continue;
      const ground = (x) => getComputedStyle(x).backgroundColor;
      const row = [...el.parentElement.children].filter((x) => boxes.includes(x) && ground(x) === ground(el));
      const gap = next.getBoundingClientRect().top - el.getBoundingClientRect().bottom;
      if (row.length !== 2 || ground(next) !== ground(el) || gap < 0 || gap > NEAR) continue;
      out.push({
        severity: "WARN",
        checkName: "Two message boxes one under the other",
        detail: `"${words(el).slice(0, 40)}" and "${words(next).slice(0, 40)}", ${Math.round(gap)}px apart: one box with two lines (ui/Notice, NoticeLine)`,
      });
    }
    return { out, metrics: { boxes: boxes.length } };
  });
}
