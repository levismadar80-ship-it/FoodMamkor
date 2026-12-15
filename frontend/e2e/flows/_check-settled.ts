import type { Locator } from "@playwright/test";
import { layoutSettled } from "./_layout-settled";

/**
 * Module:   _check-settled
 * Purpose:  Tick a checkbox only once it has stopped moving, so the tick
 *           cannot be lost to a layout shift in the middle of the click.
 * Does NOT: assert anything beyond what `check()` asserts (the box ends ticked).
 * History:  MEH-4467 (creation), after a WebKit core flake on 15/12.
 *
 * WHY. The register wizard's DETAILS frame ticks «register-fulfilment-onsite»
 * right after `pickCity`. On the WebKit core run of 15/12 (job 152513997783,
 * 28-register-success-state.spec.ts:225, iPhone 13) `check()` failed with
 * «Clicking the checkbox did not change its state»: Playwright scrolled the
 * box into view, reported «click action done», and the box stayed empty; the
 * retry passed. Most likely the MEH-3449 shape (see `_layout-settled.ts`;
 * inferred, not reproduced: the sandbox has no WebKit):
 * Playwright checks the hit target on the first pointer event only, so a box
 * that is still moving (the city list just closed, the page is still settling
 * from the scroll) takes the mousedown and loses the mouseup, and the browser
 * fires `click` on a common ancestor. So: bring the box into view first, wait
 * for quiet, then tick it.
 */
export async function checkSettled(box: Locator): Promise<void> {
  await box.scrollIntoViewIfNeeded();
  await layoutSettled(box);
  await box.check();
}
