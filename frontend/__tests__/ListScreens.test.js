/**
 * Every page of e2e/axe-routes.ts is said to hold a list, or not to (MEH-4467),
 * so a new screen with a list can't go out without anyone seeing it empty and
 * full. The list of screens that are not opened yet only gets shorter.
 *
 * Does NOT see: a list added to a page that is in NO_LIST.
 */
import { describe, expect, it } from "vitest";
import { EXAMPLE_PAGES, OWN_TEST, SCANNED } from "../e2e/axe-routes";
import { contractRow } from "../e2e/contract-row";
import { LIST_SCREENS, LISTS_NOT_YET, NO_LIST, SAME_SCREEN, SERVER_LISTS } from "../e2e/list-screens";

/** Exactly how many are left: lower it with the row you take off, never raise it. */
const LEFT = 0;

const pages = new Set([...OWN_TEST, ...[SCANNED, EXAMPLE_PAGES].flatMap((by) => Object.values(by).flat().map((e) => e.route))]);
const opened = new Set(LIST_SCREENS.map((s) => s.route.split("?")[0]));
const groups = [[...opened], SERVER_LISTS, Object.keys(SAME_SCREEN), Object.keys(LISTS_NOT_YET), NO_LIST];

describe("the screens that show a list", () => {
  it("each page is in one group", () => {
    const missing = [...pages].filter((page) => !groups.some((g) => g.includes(page)));
    expect(missing, "add it to e2e/list-screens.ts").toEqual([]);
    const twice = groups.flat().filter((page, i, all) => all.indexOf(page) !== i);
    expect(twice).toEqual([]);
  });

  it("no group holds a page that is gone", () => {
    expect(groups.flat().filter((page) => !pages.has(page))).toEqual([]);
  });

  it("a page shown by another one's check is shown by a page that is opened", () => {
    expect(Object.values(SAME_SCREEN).filter((route) => !opened.has(route))).toEqual([]);
  });

  // On a clean database the list is empty, and the row is then made up.
  it("each list has a row to copy when the server has none", () => {
    const without = LIST_SCREENS.filter((s) => !s.row).flatMap((s) => {
      try {
        contractRow(s.feed, s.key);
        return [];
      } catch (error) {
        return [error.message];
      }
    });
    expect(without, "the contract does not describe this list: give the screen a `row`").toEqual([]);
  });

  it("the ones not opened yet only get fewer", () => {
    expect(Object.keys(LISTS_NOT_YET)).toHaveLength(LEFT);
  });
});
