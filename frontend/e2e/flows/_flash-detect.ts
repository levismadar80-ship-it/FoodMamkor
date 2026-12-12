/**
 * Module:   _flash-detect
 * Purpose:  Find short flashes on screen during an E2E step: a horizontal
 *           strip changes and comes back within a few frames (a band not
 *           painted, a white frame). The same rule as
 *           scripts/ios-sim/flash_detect.py, which reads the iPhone Simulator
 *           recording; the two are held equal by the same real-data fixture
 *           (__tests__/E2eFlashDetect.test.js).
 * Touches:  page.screencast (Playwright's documented frame API, JPEG frames
 *           with a timestamp), decoded by the same browser in a fresh, empty
 *           context (createImageBitmap + canvas), so no package is added. No
 *           video file and no ffmpeg: Playwright's bundled ffmpeg has no VP8
 *           decoder. The rule equals the Python one; the decode does not
 *           (canvas downscale vs ffmpeg scale), so only findFlashes is held
 *           by the fixture.
 * Does NOT: judge animations that do not come back (a scroll, a page change),
 *           see a band painted in the very frame the page swaps (it never
 *           returns to the frame before it; MEH-4161 showed after the swap),
 *           read the DOM, or reproduce iPhone-only paint bugs: Chromium on
 *           Linux paints what it is told (MEH-4161 stays the simulator's).
 * Related:  e2e/flows/58-back-keeps-the-list.spec.ts (the caller).
 * History:  MEH-4167 (creation, item 1 of the iPhone checks). MEH-4363:
 *           `newestFrameVs`, so a step can wait until the recorder holds the
 *           screen it starts from.
 */
import type { Page } from "@playwright/test";

const WIDTH = 96; // frames are scaled to this width before comparing
const BAND = 16; // rows per horizontal strip, after scaling
const STRIPS = 12; // fixed, whatever the viewport's aspect
export const CHANGED = 10; // mean luma change (0-255) that counts as a change
const SAME = 3; // max luma distance that counts as "back to before"

export type Flash = { t: number; ms: number; top: number; bottom: number };
type Frame = { data: Buffer; timestamp: number };

/**
 * Mean luma of each strip, per JPEG frame. Decoded in a new context of the
 * page's own browser: nothing of the page under test is touched, and no
 * image package is needed in Node.
 */
async function stripsOfFrames(page: Page, jpegs: Buffer[]): Promise<number[][]> {
  const browser = page.context().browser();
  if (!browser) throw new Error("flash-detect: the page has no browser to decode frames with");
  const ctx = await browser.newContext();
  try {
    const decoder = await ctx.newPage();
    const out: number[][] = [];
    // A few frames per call, so one message never carries a long recording.
    for (let i = 0; i < jpegs.length; i += DECODE_BATCH)
      out.push(...(await decodeBatch(decoder, jpegs.slice(i, i + DECODE_BATCH))));
    return out;
  } finally {
    await ctx.close();
  }
}

const DECODE_BATCH = 20;

async function decodeBatch(decoder: Page, jpegs: Buffer[]): Promise<number[][]> {
    return decoder.evaluate(
      async ({ b64s, width, band, strips }) => {
        const height = band * strips;
        const canvas = new OffscreenCanvas(width, height);
        const g = canvas.getContext("2d", { willReadFrequently: true })!;
        // A 1440 px frame into 96 px: high quality averages, the default samples.
        g.imageSmoothingQuality = "high";
        const out: number[][] = [];
        for (const b64 of b64s) {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
          g.drawImage(bitmap, 0, 0, width, height);
          bitmap.close();
          const px = g.getImageData(0, 0, width, height).data;
          const row: number[] = [];
          for (let s = 0; s < strips; s += 1) {
            let sum = 0;
            for (let i = s * band * width; i < (s + 1) * band * width; i += 1)
              sum += 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
            row.push(sum / (band * width));
          }
          out.push(row);
        }
        return out;
      },
      { b64s: jpegs.map((j) => j.toString("base64")), width: WIDTH, band: BAND, strips: STRIPS },
    );
}

/** The longest the last frame is held past itself when no stop time is usable. */
const HOLD_MAX_MS = 2_000;

/**
 * Strips per frame, resampled to a constant fps: each tick holds the newest
 * frame at or before it (the screencast sends a frame only when the screen
 * changes, so a gap means "unchanged"). Ticks run to `until` (the stop time),
 * not to the last frame: a flash that ends on the last frame is only seen
 * from the ticks after it.
 */
async function stripsFromFrames(page: Page, frames: Frame[], fps: number, until?: number): Promise<number[][]> {
  if (!frames.length) return [];
  const decoded = await stripsOfFrames(
    page,
    frames.map((f) => f.data),
  );
  const rows = frames.map((f, i) => ({ t: f.timestamp, s: decoded[i] }));
  rows.sort((a, b) => a.t - b.t);
  const last = rows[rows.length - 1].t;
  const end = Math.min(Math.max(until ?? last, last), last + HOLD_MAX_MS);
  const out: number[][] = [];
  let j = 0;
  for (let t = rows[0].t; t <= end; t += 1000 / fps) {
    while (j + 1 < rows.length && rows[j + 1].t <= t) j += 1;
    out.push(rows[j].s);
  }
  return out;
}

export type StripRecording = (() => Promise<{ strips: number[][]; frames: number; start: number }>) & {
  /**
   * MEH-4363: the largest strip distance (mean luma, 0-255) between the newest
   * frame the recorder holds, swapped at or after `after` (wall-clock ms), and
   * each image in `refs` (e.g. `page.screenshot()`s), in order. null when no
   * such frame has arrived yet. For an `expect.poll` gate before a judged step.
   */
  newestFrameVs: (refs: Buffer[], after: number) => Promise<number[] | null>;
};

/**
 * Start collecting frames; the returned function stops and gives the strips,
 * how many frames the screencast sent, and the wall-clock ms of strip 0
 * (frame timestamps are wall-clock ms), so a flash's `t` maps to Date.now().
 *
 * MEH-3983: start it before the step BEFORE the one judged. When the test
 * also records video, Playwright hands a new recorder the last frame the video
 * had, and frames painted before that can still arrive after it (measured: a
 * frame swapped 224 ms before the start arrived second). Started right after
 * a page change, the recording can open on the page before it, which then
 * reads as a flash; started earlier, every frame is real and in paint order.
 */
export async function recordStrips(page: Page, fps: number): Promise<StripRecording> {
  const frames: Frame[] = [];
  const size = page.viewportSize() ?? { width: 390, height: 844 };
  await page.screencast.start({
    size,
    onFrame: ({ data, timestamp }) => void frames.push({ data, timestamp }),
  });
  const stop = async () => {
    const until = Date.now();
    await page.screencast.stop();
    const start = frames.length ? Math.min(...frames.map((f) => f.timestamp)) : 0;
    return { strips: await stripsFromFrames(page, frames, fps, until), frames: frames.length, start };
  };
  // MEH-4363: a DOM check (an h1 is visible) passes once React has committed,
  // which can be before the compositor swapped that frame and before the
  // screencast delivered it. A step judged from the pixels waits until the
  // recorder holds the screen it starts from.
  const newestFrameVs = async (refs: Buffer[], after: number) => {
    const newest = frames.filter((f) => f.timestamp >= after).at(-1);
    if (!newest) return null;
    const [now, ...decoded] = await stripsOfFrames(page, [newest.data, ...refs]);
    return decoded.map((ref) => Math.max(...now.map((v, i) => Math.abs(v - ref[i]))));
  };
  return Object.assign(stop, { newestFrameVs });
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/**
 * A flash: frame i differs from i-1 by CHANGED somewhere, and a frame within
 * maxMs is back within SAME of frame i-1 everywhere. Port of
 * find_flashes_in_strips in scripts/ios-sim/flash_detect.py.
 */
export function findFlashes(
  b: number[][],
  fps: number,
  maxMs: number,
): Flash[] {
  const n = b.length;
  const k = n ? b[0].length : 0;
  const maxFrames = Math.max(1, Math.floor((maxMs * fps) / 1000));
  const dist = (x: number[], y: number[]) =>
    x.map((p, i) => Math.abs(p - y[i]));
  const out: Flash[] = [];
  let last = -99;
  for (let i = 1; i < n - 1; i += 1) {
    const d = dist(b[i], b[i - 1]);
    if (Math.max(...d) < CHANGED) continue;
    for (let j = 1; j <= maxFrames && i + j < n; j += 1) {
      if (Math.max(...dist(b[i + j], b[i - 1])) < SAME) {
        if (i - last > 3) {
          const rows = d.flatMap((v, r) => (v >= CHANGED ? [r] : []));
          out.push({
            t: round(i / fps, 2),
            ms: Math.round((j * 1000) / fps),
            top: round(rows[0] / k, 2),
            bottom: round((rows[rows.length - 1] + 1) / k, 2),
          });
        }
        last = i;
        break;
      }
    }
  }
  return out;
}
