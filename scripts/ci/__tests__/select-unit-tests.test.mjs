/**
 * node --test suite for scripts/ci/select-unit-tests.mjs (MEH-4467).
 *
 * The cases build a small tree in a temp folder, so each expected pick is known
 * before the run. The last ones run the workflow step itself, and the selector
 * on the real repo with the tests that failed on PRs on 25/12/2026.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { namesOf, outputs, select, shardsFor, wordingChunks } from "../select-unit-tests.mjs";

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..", "..");

const OLD_HE = JSON.stringify({ cart: { send: "שליחת ההזמנה", total: "סך הכול {sum}" } });
const NEW_HE = JSON.stringify({ cart: { send: "לשלוח הזמנה", total: "סך הכול {sum}" } });

function repo(extra = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "unit-"));
  const files = {
    "frontend/messages/he.json": NEW_HE,
    "frontend/lib/price.js": "export const price = 1;",
    "frontend/components/Cart.jsx": 'import { price } from "@/lib/price";\nexport default price;',
    "frontend/components/Map.jsx": "export default 1;",
    "frontend/__tests__/Cart.test.jsx": 'import Cart from "@/components/Cart";',
    "frontend/__tests__/Map.test.jsx": 'import Map from "@/components/Map";',
    "frontend/__tests__/Copy.test.jsx": 'expect("שליחת ההזמנה")',
    "frontend/__tests__/Catalog.test.js": 'import he from "../messages/he.json";\nObject.entries(he);',
    "frontend/__tests__/Uses.test.js": 'import he from "../messages/he.json";\nhe.map.title;',
    "frontend/__tests__/Guard.test.js": 'readdirSync("components");',
    "tests/test_orders.py": "from app.services import orders",
    "tests/test_mirror.py": 'Path("frontend/lib/price.js").read_text()',
    "tests/test_scan.py": 'for p in ROOT.rglob("*.py"): pass',
    "tests/test_a.py": "x = 1",
    "tests/test_b.py": "x = 1",
    ...Object.fromEntries(["c", "d", "e", "f"].map((n) => [`frontend/__tests__/${n}.test.js`, "x"])),
    ...extra,
  };
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), text);
  }
  return dir;
}
const pick = (changed, extra) => select({ repo: repo(extra), changed, baseText: () => OLD_HE });
const T = (...n) => n.map((x) => `frontend/__tests__/${x}`);

test("a source file picks the tests that reach it, the tests that name it and the source scanners", () => {
  const s = pick(["frontend/lib/price.js"]);
  assert.equal(s.vitest.mode, "some");
  assert.deepEqual(s.vitest.files, T("Cart.test.jsx", "Guard.test.js"));
  assert.deepEqual(s.pytest.files, ["tests/test_mirror.py", "tests/test_scan.py"]);
});

test("an imported data file picks the tests that reach it", () => {
  const s = pick(["frontend/lib/words.json"], {
    "frontend/lib/words.json": "[]",
    "frontend/components/Map.jsx": 'import w from "@/lib/words.json";\nexport default w;',
  });
  assert.ok(s.vitest.files.includes("frontend/__tests__/Map.test.jsx"));
});

test("a changed wording picks the tests that quote it and the ones that read the whole message file", () => {
  const s = pick(["frontend/messages/he.json"]);
  assert.deepEqual(s.vitest.files, T("Catalog.test.js", "Copy.test.jsx", "Guard.test.js"));
});

test("a changed test runs itself", () => {
  assert.ok(pick(["tests/test_a.py"]).pytest.files.includes("tests/test_a.py"));
  assert.ok(pick(["frontend/__tests__/c.test.js"]).vitest.files.includes("frontend/__tests__/c.test.js"));
});

test("backend code, migrations and shared pytest files run every backend test", () => {
  for (const f of ["backend/app/auth.py", "backend/alembic/versions/a.py", "backend/uv.lock", "tests/conftest.py", "tests/_pool_engines.py"]) {
    assert.equal(pick([f]).pytest.mode, "full", f);
  }
});

test("manifests, vitest setup and frontend configs run every vitest file", () => {
  for (const f of ["frontend/package-lock.json", "frontend/vitest.config.js", "frontend/__tests__/setup.js", "frontend/tailwind.tokens.json"]) {
    assert.equal(pick([f]).vitest.mode, "full", f);
  }
});

test("the workflow and the selector itself run everything", () => {
  for (const f of [".github/workflows/pr-checks.yml", "scripts/ci/select-unit-tests.mjs"]) {
    const s = pick([f]);
    assert.deepEqual([s.vitest.mode, s.pytest.mode], ["full", "full"], f);
  }
});

test("one full reason wins over a later pick, and a big pick runs everything", () => {
  assert.equal(pick(["backend/app/auth.py", "tests/test_a.py"]).pytest.mode, "full");
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`frontend/__tests__/m${i}.test.js`, 'import "@/lib/price";']));
  assert.equal(pick(["frontend/lib/price.js"], many).vitest.mode, "full");
});

test("an empty pick is not trusted", () => {
  const s = select({ repo: mkdtempSync(path.join(tmpdir(), "unit-")), changed: ["docs/a.md"], baseText: () => null });
  assert.deepEqual([s.vitest.mode, s.pytest.mode], ["full", "full"]);
});

test("names, wordings, shards and output lines", () => {
  assert.deepEqual(namesOf("frontend/app/map/page.jsx"), ["map/page.jsx", '"map", "page.jsx"']);
  assert.deepEqual(namesOf("frontend/lib/product-price.js"), ["product-price.js", "product-price"]);
  assert.deepEqual(wordingChunks(JSON.stringify("סך הכול {sum} <b>לתשלום</b>")), ["סך הכול", "לתשלום"]);
  assert.deepEqual(wordingChunks(JSON.stringify("בעוד {n, plural, one {יום אחד} two {יומיים} other {# ימים}}")), ["בעוד", "יום אחד", "יומיים", "ימים"]);
  assert.deepEqual(shardsFor("vitest", { mode: "full", files: [] }), [1, 2, 3, 4]);
  assert.deepEqual(shardsFor("pytest", { mode: "some", files: Array(151).fill("x") }), [1, 2]);
  const lines = outputs({ vitest: { mode: "some", files: ["frontend/__tests__/a.test.js"] }, pytest: { mode: "full", files: [] } });
  assert.ok(lines.includes("vitest_files=__tests__/a.test.js") && lines.includes("vitest_shards=[1]") && lines.includes("pytest_shards=[1,2,3]"));
});

// The step is run, not read: a batch or a release PR that narrows would let
// an untested change onto staging or main.
const WF = readFileSync(path.join(REPO, ".github/workflows/pr-checks.yml"), "utf8");
function runStep(env, nodeBody) {
  const body = WF.split("        id: pick\n")[1].split("        run: |\n")[1].split(/\n(?=  \S|      - )/)[0].replace(/^ {10}/gm, "");
  const dir = mkdtempSync(path.join(tmpdir(), "pick-"));
  writeFileSync(path.join(dir, "node"), `#!/bin/sh\n${nodeBody}\n`, { mode: 0o755 });
  const out = path.join(dir, "out");
  writeFileSync(out, "");
  const r = spawnSync("bash", ["-e", "-c", body], { env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: out, EVENT_NAME: "pull_request", BASE_REF: "staging", HEAD_REF: "feature/meh-1-x", PRIVATE_MODE: "false", ...env } });
  assert.equal(r.status, 0, String(r.stderr));
  return readFileSync(out, "utf8");
}

test("the batch, a release PR, a manual run and private mode never narrow; a broken selector runs everything", () => {
  const some = "echo vitest_mode=some";
  assert.match(runStep({}, some), /vitest_mode=some/);
  for (const env of [{ HEAD_REF: "mergify/merge-queue/x" }, { BASE_REF: "main" }, { EVENT_NAME: "workflow_dispatch" }, { PRIVATE_MODE: "true" }]) {
    assert.equal(runStep(env, some), "vitest_mode=full\npytest_mode=full\n", JSON.stringify(env));
  }
  assert.equal(runStep({}, "exit 1"), "vitest_mode=full\npytest_mode=full\n");
});

test("on the real repo, a component change picks the guards that failed on PRs on 25/12", () => {
  const s = select({ repo: REPO, changed: ["frontend/components/dashboard/RescueScheduleForm.jsx"], baseText: () => null });
  assert.equal(s.vitest.mode, "some");
  for (const t of ["SectionHeadingRatchet.test.js", "ts-check-files.test.js", "RescueRoutines.test.jsx", "TypeScaleCodemod.test.js", "CardRadiusGuard.test.js", "IconScaleGuard.test.js", "VisualOrderGuard.test.js"]) {
    assert.ok(s.vitest.files.includes(`frontend/__tests__/${t}`), t);
  }
});
