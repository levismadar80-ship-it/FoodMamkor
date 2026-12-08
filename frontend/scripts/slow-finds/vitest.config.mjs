// MEH-4431: the normal vitest config plus scripts/slow-finds/setup.js.
// Run from frontend/:  npx vitest run --config scripts/slow-finds/vitest.config.mjs
// then:                sort -rn /tmp/slow-finds.log | head -30
// Control first: MIN_MS = 0 in setup.js on one file must print lines, or the probe is dead.
import base from "../../vitest.config.js";

const c = typeof base === "function" ? await base({}) : base;
export default {
  ...c,
  test: {
    ...c.test,
    setupFiles: ["./__tests__/setup.js", "./scripts/slow-finds/setup.js"],
    coverage: { enabled: false },
  },
};
