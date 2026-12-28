/**
 * MEH-4467 — the CSP must let the browser load Cloudflare's robot check, or
 * turning the keys on would refuse every form for everyone.
 *
 * next.config.js cannot be require()d under the jsdom suite (see
 * SearchRouteRedirect.test.js), so it is read as source, like PosthogCsp.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const config = fs
  .readFileSync(path.join(process.cwd(), "next.config.js"), "utf-8")
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("//"))
  .join("\n");

const sources = (name) => {
  const m = config.match(new RegExp("`" + name + " ([^`]*)`"));
  return m ? m[1].replace(/\$\{[^}]*\}/g, " ").split(/\s+/) : [];
};

describe("robot check CSP (MEH-4467)", () => {
  it("control: the reader finds the real directives", () => {
    expect(sources("script-src")).toContain("https://accounts.google.com");
    expect(sources("frame-src")).toContain("https://www.youtube-nocookie.com");
  });

  it.each(["script-src", "frame-src"])("%s allows Cloudflare's challenge host", (name) => {
    expect(sources(name)).toContain("https://challenges.cloudflare.com");
  });
});
