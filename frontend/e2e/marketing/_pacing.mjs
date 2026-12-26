/**
 * Module:   _pacing
 * Purpose:  The timing helpers of join-screenshots.mjs (MEH-4707): a clip's
 *           pacing, the frame a still should take, a readable scroll. Split
 *           out so the capture script stays under the file-size ratchet.
 */

/**
 * Hold the frame for `ms`. Only for time that IS the subject: how long a clip
 * shows a frame to the viewer, or the gap between two samples of a recording.
 * Never for "until it is ready" — that waits on the condition (MEH-4707).
 */
export async function dwell(page, ms) {
  // eslint-disable-next-line playwright/no-wait-for-timeout -- the one place a fixed duration is the deliverable (clip pacing, sample interval); see the doc comment.
  await page.waitForTimeout(ms);
}

/** Fonts loaded and two frames painted: the frame a screenshot should take. */
export async function settled(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

export async function slowScroll(page, distance) {
  // Readable, not instant: a jump-cut scroll looks like a glitch in a loop.
  const steps = 24;
  for (let i = 0; i < steps; i += 1) {
    // eslint-disable-next-line e2e-sticky/no-bare-wheel -- marketing recordings run in Chromium only
    await page.mouse.wheel(0, distance / steps);
    await dwell(page, 90);
  }
}
