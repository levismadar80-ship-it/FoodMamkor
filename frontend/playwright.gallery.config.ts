import path from "node:path";
import base from "./playwright.config";

/**
 * The pictures of every page (MEH-4467). A config of its own, so the main suite
 * never takes them: the nightly job «Every form» of e2e.yml runs
 * `npx playwright test -c playwright.gallery.config.ts`.
 */
export default {
  ...base,
  testDir: "./e2e/gallery",
  testMatch: "**/*.pictures.{ts,mts}",
  outputDir: "./gallery/test-results",
  // One page that does not open must not take the gallery with it, and a second try is only slower.
  retries: 0,
  timeout: 90_000,
  reporter: [["list"]],
  use: { ...base.use, trace: "off" as const, video: "off" as const, screenshot: "off" as const },
  projects: [
    { name: "390 טלפון", use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } },
    { name: "1280 מחשב", use: { viewport: { width: 1280, height: 800 } } },
  ],
  metadata: { pictures: path.join(__dirname, "gallery", "actual") },
};
