/**
 * Three business cards at the end of /events put ~130 KB of the business
 * page's own code into every visit: Next fetches a link's page when the link
 * is on screen. Lists of businesses fetch on intent instead
 * (lib/use-intent-prefetch.js, lib/use-card-prefetch.js).
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DIR = path.join(__dirname, "..", "components");
const files = readdirSync(DIR, { recursive: true }).map(String).filter((f) => f.endsWith(".jsx"));

/** Opening `<Link …>` tags inside a `.map(` file whose address is a business page. */
const onSight = (/** @type {string} */ src) =>
  [...src.matchAll(/<Link\b(?:[^<>]|=>)*?>/g)]
    .map(([tag]) => tag)
    .filter((tag) => /href=\{(producerPath\(|producerHref|href\})/.test(tag) && !tag.includes("prefetch={false}"));

describe("a list of businesses does not load their pages on sight", () => {
  it("finds the fault in a made-up card", () => {
    expect(onSight("<Link href={producerPath(p)} className=\"x\">")).toHaveLength(1);
    expect(onSight("<Link prefetch={false} href={producerPath(p)}>")).toHaveLength(0);
  });

  it.each(files.filter((f) => /producerPath/.test(readFileSync(path.join(DIR, f), "utf8"))))("%s", (file) => {
    expect(onSight(readFileSync(path.join(DIR, file), "utf8"))).toEqual([]);
  });
});
