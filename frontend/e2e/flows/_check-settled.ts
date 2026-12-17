import { test, type Locator } from "@playwright/test";
import { layoutSettled } from "./_layout-settled";

/**
 * Module:   _check-settled
 * Purpose:  Tick a checkbox only once it has stopped moving, so the tick
 *           cannot be lost to a layout shift in the middle of the click; and
 *           when the tick is lost anyway, say what the click hit.
 * Does NOT: assert anything beyond what `check()` asserts (the box ends
 *           ticked). The record below adds what happened to the error of a
 *           failed tick and keeps that error; a passing tick ignores it. Its
 *           listeners read the box's rect, which forces a layout mid-click,
 *           so a green run with it is slightly weaker evidence than without.
 * History:  MEH-4467 (creation), after a WebKit core flake on 15/12.
 *           17/12: the same flake again on staging (run 49971833459,
 *           «Playwright E2E (WebKit core — blocking)»,
 *           28-register-success-state.spec.ts:226, iPhone 13), with the wait
 *           for quiet in place. So the cause below is not the whole story.
 *           That one was not the helper's: the spec's fake session let the
 *           identity check reach the backend, whose 401 sent the page to
 *           /login during the tick (spec 28 answers it now). The record stays,
 *           so the next lost tick names its cause from the first red run.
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
 *
 * THE RECORD (17/12). Between the wait and the end of `check()`, every
 * pointer, mouse, click and change event on the page is written down with
 * its target, the pointer position, where the box was at that moment and
 * whether it was ticked, plus every layout shift. On a failed tick the record
 * is attached to the test («check-settled-events») and printed in the error,
 * so one red run tells which of these it was: the mouseup on another element
 * (a shift; the rect moves between mousedown and mouseup), a click that never
 * reached the box, two changes (the box ticked and unticked by one click), or
 * one change that the page undid (the wizard state wrote it back).
 */
export async function checkSettled(box: Locator): Promise<void> {
  await box.scrollIntoViewIfNeeded();
  await layoutSettled(box);
  await box.evaluate((el) => {
    const w = window as unknown as { __checkSettled?: { log: string[]; final: () => string; stop: () => void } };
    w.__checkSettled?.stop();
    const log: string[] = [];
    const t0 = performance.now();
    const name = (n: EventTarget | null) => {
      if (!(n instanceof Element)) return String(n);
      const id = n.getAttribute("data-testid") || n.id;
      return `${n.tagName.toLowerCase()}${id ? `#${id}` : ""}`;
    };
    const rect = () => {
      const r = el.getBoundingClientRect();
      return `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
    };
    const types = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "input", "change"];
    const onEvent = (e: Event) => {
      const at = e instanceof MouseEvent ? ` at ${Math.round(e.clientX)},${Math.round(e.clientY)}` : "";
      log.push(
        `${(performance.now() - t0).toFixed(0)}ms ${e.type} → ${name(e.target)}${at}; box ${rect()} checked=${(el as HTMLInputElement).checked} scrollY=${Math.round(window.scrollY)}`,
      );
    };
    for (const type of types) document.addEventListener(type, onEvent, true);
    let shifts: PerformanceObserver | null = null;
    // WebKit ignores an unknown entry type without throwing, so ask first.
    if (!PerformanceObserver.supportedEntryTypes?.includes("layout-shift")) {
      log.push("layout-shift: not observable in this browser");
    } else try {
      shifts = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as { value: number; sources?: { node?: Node }[] }[]) {
          const nodes = (entry.sources || []).map((s) => name(s.node as EventTarget)).join(", ");
          log.push(`${(performance.now() - t0).toFixed(0)}ms layout-shift ${entry.value.toFixed(4)} [${nodes}]`);
        }
      });
      shifts.observe({ type: "layout-shift", buffered: false });
    } catch {
      log.push("layout-shift: observer refused");
    }
    w.__checkSettled = {
      log,
      final: () =>
        `${(performance.now() - t0).toFixed(0)}ms end; box ${rect()} checked=${(el as HTMLInputElement).checked} connected=${el.isConnected} scrollY=${Math.round(window.scrollY)}`,
      stop: () => {
        for (const type of types) document.removeEventListener(type, onEvent, true);
        shifts?.disconnect();
      },
    };
  });

  const record = () =>
    box.page().evaluate(() => {
      const w = window as unknown as { __checkSettled?: { log: string[]; final: () => string; stop: () => void } };
      const rec = w.__checkSettled;
      if (!rec) return "(no record: the page navigated or the probe did not install)";
      rec.stop();
      delete w.__checkSettled;
      return [...rec.log, rec.final()].join("\n");
    });
  // A frozen page must not turn the click's own error into a test timeout.
  const recordWithin = (ms: number) =>
    Promise.race([
      record(),
      new Promise<string>((resolve) => setTimeout(() => resolve(`(record not read within ${ms} ms)`), ms)),
    ]);

  try {
    await box.check();
  } catch (error) {
    const events = await recordWithin(2000).catch((e) => `(record unreadable: ${e})`);
    try {
      await test.info().attach("check-settled-events", { body: events, contentType: "text/plain" });
    } catch {
      // The record is extra; the click's own error is what the run must show.
    }
    if (error instanceof Error) error.message += `\n\ncheckSettled: events during the click\n${events}`;
    throw error;
  }
  await recordWithin(2000).catch(() => "");
}
