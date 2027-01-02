/**
 * MEH-4467 — BRAND_NAME is the Hebrew name. A screen or a share sheet that
 * prints it says «מהמקור» to a visitor of /en too, so shown text takes
 * brandNameFor(locale). The files below may read the constant, each for the
 * reason beside it; the list is exact, so a new reader fails here.
 */
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";

const MAY_READ = {
  "app/[locale]/layout.js": "the shared base, replaced per locale in generateMetadata; and a search keyword",
  "components/GuideArticle.jsx": "fills {brand}, which only the Hebrew sentence has",
  "components/ShareButton.jsx": "the last resort of a page that gave no title",
  "components/StoryCardCanvas.jsx": "the logo drawn on the picture",
  "components/brand/LogoLockup.jsx": "the logo, which picks by locale itself",
  "lib/guide-article-json-ld.js": "the publisher's schema.org name, the one lib/seo.js gives the same @id",
  "lib/og-producer-card.js": "the logo drawn on the picture",
  "lib/seo.js": "the schema.org name, with the Latin one as alternateName",
};

describe("the Hebrew brand name", () => {
  it("is read only where the visitor's language doesn't matter", () => {
    const out = execFileSync("git", ["grep", "-lE", "^(import .*|  )\\bBRAND_NAME\\b.*[,}]", "--", "app", "components", "hooks", "lib"], {
      cwd: path.resolve(__dirname, ".."),
      encoding: "utf8",
    });
    const readers = out.trim().split("\n");
    expect(readers.sort()).toEqual(Object.keys(MAY_READ).sort());
  });
});
