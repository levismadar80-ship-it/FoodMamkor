/**
 * Module:   E2eFlashDetect.test
 * Purpose:  Holds findFlashes (e2e/flows/_flash-detect.ts) equal to the
 *           simulator detector (scripts/ios-sim/flash_detect.py) on the same
 *           real iPhone recording: the strips in
 *           tests/fixtures/meh4167_iphone_back_strips.json and the flash
 *           count each clip must give.
 * History:  MEH-4167 (creation).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { findFlashes } from "../e2e/flows/_flash-detect";

const fixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "..", "tests", "fixtures", "meh4167_iphone_back_strips.json"), "utf8"),
);
const MAX_MS = 150;
// band_13_3 is the MEH-4161 frame: the top fifth of the screen, 30-100 ms.
const TOP_FIFTH = 0.2;
const SHORTEST_MS = 30;
const LONGEST_MS = 100;
// A synthetic clip: 12 strips at 60 fps, light for 5 frames, then dark for good.
const STRIPS = 12;
const FRAMES = 10;
const LIGHT_FRAMES = 5;
const LIGHT = 200;
const DARK = 40;
const FPS = 60;

describe("findFlashes on the iPhone Back recording", () => {
  for (const [name, clip] of Object.entries(fixture.clips)) {
    it(`${name}: ${clip.flashes} flash(es), as the Python detector finds`, () => {
      expect(findFlashes(clip.strips, fixture.fps, MAX_MS)).toHaveLength(
        clip.flashes,
      );
    });
  }

  it("band_13_3: the flash is the top band, under 100 ms", () => {
    const [flash] = findFlashes(
      fixture.clips.band_13_3.strips,
      fixture.fps,
      MAX_MS,
    );
    expect(flash.top).toBe(0);
    expect(flash.bottom).toBeLessThanOrEqual(TOP_FIFTH);
    expect(flash.ms).toBeGreaterThanOrEqual(SHORTEST_MS);
    expect(flash.ms).toBeLessThanOrEqual(LONGEST_MS);
  });

  it("a frame that never comes back is not a flash", () => {
    const steady = Array.from({ length: FRAMES }, (_, i) =>
      Array.from({ length: STRIPS }, () => (i < LIGHT_FRAMES ? LIGHT : DARK)),
    );
    expect(findFlashes(steady, FPS, MAX_MS)).toEqual([]);
  });
});
