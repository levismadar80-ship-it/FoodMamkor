/**
 * Module:   UiNamesLanguageSwitch.test
 * Purpose:  The list of button names follows the page when the language button
 *           swaps the language with no reload, and back again.
 * Related:  lib/ui-names.js, lib/ui-names-list.browser.js.
 * History:  MEH-4467 (creation).
 */
import { expect, it, vi } from "vitest";

vi.mock("#ui-names-list", () => vi.importActual("../lib/ui-names-list.browser.js"));
const { isUiName } = await import("@/lib/ui-names");

const page = (/** @type {string[] | null} */ names) => {
  document.body.innerHTML = names ? `<script id="ui-names" type="application/json">${JSON.stringify(names)}</script>` : "";
};

it("none, then one, then another language, and back", () => {
  page(null);
  expect(isUiName("שמירה")).toBe(false);
  for (const [mine, other] of [["שמירה", "Save"], ["Save", "שמירה"], ["שמירה", "Save"]]) {
    page([mine]);
    expect([isUiName(mine), isUiName(other)]).toEqual([true, false]);
  }
});
