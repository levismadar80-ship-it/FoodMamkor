/**
 * MEH-4230 — the CSP must let the browser load and talk to Microsoft
 * Clarity, which components/ClarityScript.jsx injects once the visitor
 * accepts cookies and NEXT_PUBLIC_CLARITY_PROJECT_ID is set. Before this
 * test none of the three directives named a Clarity host, so the tag was
 * refused and no session was ever recorded, with nothing in CI to say so.
 * Hosts from Microsoft's guide:
 * https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-csp
 *
 * next.config.js cannot be require()d under the jsdom suite (see
 * PosthogCsp.test.js), so it is read as source: a config shape, nothing runs it.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const config = fs
  .readFileSync(path.join(process.cwd(), "next.config.js"), "utf-8")
  .replace(/^\s*\/\/.*$/gm, "");
const clarityTag = fs.readFileSync(
  path.join(process.cwd(), "components/ClarityScript.jsx"),
  "utf-8",
);

const sources = (name) => {
  const m = config.match(new RegExp("`" + name + " ([^`]*)`"));
  return m ? m[1].replace(/\$\{[^}]*\}/g, "").split(/\s+/) : [];
};

describe("Clarity CSP (MEH-4230)", () => {
  it("control: the reader finds the real directives and the tag host", () => {
    expect(sources("script-src")).toContain("https://accounts.google.com");
    expect(sources("connect-src")).toContain("https://eu.i.posthog.com");
    expect(sources("img-src")).toContain("https://res.cloudinary.com");
    expect(clarityTag).toContain("https://www.clarity.ms/tag/");
  });

  for (const directive of ["script-src", "connect-src", "img-src"]) {
    it(`${directive} allows *.clarity.ms`, () => {
      expect(sources(directive)).toContain("https://*.clarity.ms");
    });
    it(`${directive} allows c.bing.com`, () => {
      expect(sources(directive)).toContain("https://c.bing.com");
    });
  }
});
