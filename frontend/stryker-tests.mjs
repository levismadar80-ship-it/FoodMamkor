// Which tests a mutated module is asked against (MEH-4821 trial): those that
// reach it through an import and read no source file themselves, because such
// a check sees Stryker's own edits and fails before the first mutant.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const name = process.argv[2];
const src = (f) => readFileSync(f, "utf8");
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (/node_modules|\.next|e2e|generated/.test(e.name) ? [] : walk(`${d}/${e.name}`)) : /\.(js|jsx)$/.test(e.name) ? [`${d}/${e.name}`] : []);
const uses = (f) => new RegExp(`from\\s+["'](?:@/lib/|\\./|\\.\\./lib/|\\.\\./)${name}["']`).test(src(f));
const near = walk("lib").concat(walk("components"), walk("app")).filter(uses)
  .map((f) => f.replace(/\.(js|jsx)$/, "")).filter((f) => !f.startsWith("app/"));
const tests = readdirSync("__tests__").filter((f) => /\.test\.(js|jsx)$/.test(f)).map((f) => `__tests__/${f}`);
const picked = tests.filter((f) => {
  const text = src(f);
  if (/readFileSync|readdirSync|execSync|spawnSync|toMatchSnapshot/.test(text)) return false;
  return uses(f) || near.some((m) => text.includes(`@/${m}"`) || text.includes(`../${m}"`));
});
console.log(`${name}: ${picked.length} test files`);
writeFileSync("vitest.stryker.config.js", `import base from "./vitest.config.js";\nexport default { ...base, test: { ...base.test, include: ${JSON.stringify(picked)} } };\n`);
writeFileSync("stryker.config.json", JSON.stringify({
  testRunner: "vitest", plugins: ["@stryker-mutator/vitest-runner"], mutate: [`lib/${name}.js`], inPlace: true,
  vitest: { configFile: "vitest.stryker.config.js", related: false }, coverageAnalysis: "perTest",
  reporters: ["clear-text", "json"], jsonReporter: { fileName: "reports/mutation.json" }, clearTextReporter: { allowColor: false, logTests: false },
  concurrency: 3, timeoutMS: 20000, dryRunTimeoutMinutes: 20, mutator: { excludedMutations: ["StringLiteral"] },
}, null, 1));
