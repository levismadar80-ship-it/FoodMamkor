// @ts-check
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// MEH-4821: a guide link on a dashboard screen has one look. Six screens had
// four of them (underlined or not, with an arrow or not), because each drew its
// own <Link>. They go through components/join/ToolGuideLink.jsx. A row of a
// settings list (LinkRow, the surprise bags) is a different thing and stays.
const ROOT = path.resolve(import.meta.dirname, "..");
const DIRS = ["app/[locale]/producer/dashboard", "components/dashboard", "components/producer"];
const RAW_GUIDE_LINK = /<(?:Link|a)\b(?:=>|[^>])*href=\{[^>]*GUIDE_PATH/;

/** @param {string} dir */
const sources = (dir) =>
  readdirSync(path.join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((name) => /\.jsx?$/.test(name))
    .map((name) => path.join(dir, name));

describe("guide links on dashboard screens", () => {
  it("are drawn by ToolGuideLink, never by a link of their own", () => {
    const files = DIRS.flatMap((dir) => sources(dir));
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((file) => RAW_GUIDE_LINK.test(readFileSync(path.join(ROOT, file), "utf8")))).toEqual([]);
  });

  it("carry no arrow in their text", () => {
    for (const lang of ["he", "en"]) {
      const { producer } = JSON.parse(readFileSync(path.join(ROOT, `messages/${lang}.json`), "utf8")).dashboard;
      for (const text of [producer.images.guide_link, producer.request_review.guide_link, producer.orders.destinations.guide_link]) {
        expect(text).not.toMatch(/[←→]/);
      }
    }
  });
});
