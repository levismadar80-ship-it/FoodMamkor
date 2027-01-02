// Self-test of shared-parts.mjs. Run: node --test scripts/qa/shared-parts.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { countParts, pageScores, partNames, score } from "./shared-parts.mjs";

const isShared = (spec) => spec.includes("/ui/");

test("a part from ui/ counts as shared, a tag as by hand, a page's own component as neither", () => {
  const code = `import Button, { Row as Line } from "@/components/ui/Button";\nimport Own from "./Own";
    <Button>x</Button>; <Line/>; <Own/>; <button\n  type="button">y</button>; <a href="/">z</a>; <span/>`;
  assert.deepEqual(countParts(code, isShared), { shared: 2, hand: 2 });
});

test("a tag named in a comment is not on the page", () => {
  assert.deepEqual(countParts("/* a <button> here */\n// and <a > there\n<h2>t</h2>", isShared), { shared: 0, hand: 1 });
});

test("the score is the shared share, and a page with no part at all is not a bad one", () => {
  assert.equal(score(3, 1), 75);
  assert.equal(score(0, 0), 100);
});

test("the real site: every page is read, and no name is both shared and not", () => {
  const repo = fileURLToPath(new URL("../..", import.meta.url));
  const { pages } = pageScores(repo);
  assert.ok(pages.length > 100, `only ${pages.length} pages`);
  assert.ok(pages.every((p) => p.shared + p.hand > 0 || p.score === 100));
  const { shared, own } = partNames(repo);
  assert.ok(shared.includes("DisclosureRow") && own.includes("FaqRow"));
  assert.deepEqual(own.filter((n) => shared.includes(n)), []);
});
