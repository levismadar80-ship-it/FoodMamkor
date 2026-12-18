/**
 * MEH-3531 — the local `structural` ESLint rules (eslint-rules/structural.mjs).
 *
 * These supplement the existing source scans (ProducerPathGuard's scans,
 * scripts/checks/kept-page-motion-guard.sh). Each rule runs through ESLint on
 * code it must report and code it must leave alone, including the shapes the
 * line greps could not see (split across lines). Then the repo's own config
 * lints a real file and a probe file, so the wiring is checked too.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { Linter, ESLint } from "eslint";
import path from "node:path";
import plugin from "../eslint-rules/structural.mjs";

const linter = new Linter();
const LANG = { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } };
const ids = (ruleName, code, filename = "components/X.jsx") =>
  linter
    .verify(code, [{ files: ["**/*.jsx", "**/*.js"], languageOptions: LANG, plugins: { s: plugin }, rules: { [`s/${ruleName}`]: "error" } }], filename)
    .map((m) => m.messageId || `fatal: ${m.message}`);

describe("structural/producer-path-owner", () => {
  const R = "producer-path-owner";
  it.each([
    // The shape that shipped (surprise-bag row), and its siblings.
    ["<a href={`/producer/${producer.slug || producer.id}`} />", "slugUnderProducer"],
    ["const h = `/producer/${p.slug}`;", "slugUnderProducer"],
    ['const h = "/producer/" + producer.slug;', "slugUnderProducer"],
    // Split across lines: the old line grep missed this one.
    ["const h = `/producer/${\n  producer.slug\n}`;", "slugUnderProducer"],
    // MEH-3707's hand-copied rule, verbatim from the sites it replaced.
    ["const baseHref = producer.slug ? `/${producer.slug}` : `/producer/${producer.id}`;", "handCopiedRule"],
    ["router.push(slug ? `/${slug}` : `/producer/${id}`);", "handCopiedRule"],
    ["const h = p.slug\n  ? `/${p.slug}`\n  : `/producer/${p.id}`;", "handCopiedRule"],
    ["const h = (slug && `/${slug}`) || `/producer/${id}`;", "handCopiedRule"],
    // /producer/ after a prefix: the old line grep caught these anywhere on a line.
    ["const h = `${SITE_URL}/producer/${p.slug}`;", "slugUnderProducer"],
    ["const h = `https://mehamakor.co.il/producer/${p.slug}`;", "slugUnderProducer"],
    ["const h = `/${locale}/producer/${p.slug}`;", "slugUnderProducer"],
    ['const h = base + "/producer/" + p.slug;', "slugUnderProducer"],
  ])("reports %s", (code, id) => {
    expect(ids(R, code)).toEqual([id]);
  });

  it.each([
    "<a href={`/producer/${event.producer_id}`} />",
    '"/producer/" + p.id',
    "const h = `${SITE_URL}/producer/${p.id}`;",
    // slug elsewhere in the link is not the id slot.
    "const h = `/producer/${p.id}?ref=${slug}`;",
    "<a href={`/${producer.slug}`} />",
    "const href = producerPath(p);",
    "// `/producer/${producer.slug}` in a comment is prose",
  ])("leaves alone %s", (code) => {
    expect(ids(R, code)).toEqual([]);
  });

  it("the owner itself may hold the rule", () => {
    const code = "export const f = (p) => (p.slug ? `/${p.slug}` : `/producer/${p.id}`);";
    expect(ids(R, code, "lib/producer-path.js")).toEqual([]);
    expect(ids(R, code, "lib/other.js")).toEqual(["handCopiedRule"]);
  });
});

describe("structural/kept-page-motion", () => {
  const R = "kept-page-motion";
  const withMotion = (jsx) => `import { motion } from "framer-motion";\nconst A = () => ${jsx};`;
  it.each([
    ["<motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} />", "initial"],
    ['<motion.div initial="hidden" animate="shown" />', "initial"],
    ["<motion.div initial={pose} />", "initial"],
    ["<motion.div whileInView={{ opacity: 1 }} />", "whileInView"],
    // Split across lines and spread forms: the old line grep missed these.
    ["<motion.div\n  initial={\n    { opacity: 0 }\n  }\n/>", "initial"],
    ["<motion.div {...{ initial: { y: 8 } }} />", "initial"],
  ])("reports %s", (jsx) => {
    expect(ids(R, withMotion(jsx))).toEqual(["pose"]);
  });

  it.each([
    'const { motion } = require("framer-motion");',
    'export { motion } from "framer-motion";',
    'const M = await import(`framer-motion`);',
    'const M = dynamic(() => import("motion/react").then((m) => m.motion.div));',
  ])("a file that names the package another way counts too: %s", (head) => {
    expect(ids(R, `${head}\nconst A = () => <motion.div initial={{ opacity: 0 }} />;`)).toEqual(["pose"]);
  });

  it.each([
    "<motion.div initial={false} animate={{ opacity: 1 }} />",
    "<motion.div animate={{ opacity: 1 }} />",
    "<motion.div {...{ initial: false }} />",
  ])("leaves alone %s", (jsx) => {
    expect(ids(R, withMotion(jsx))).toEqual([]);
  });

  it("a file that does not import framer-motion is not about motion", () => {
    expect(ids(R, 'const A = () => <Field initial="x" />;')).toEqual([]);
    expect(ids(R, 'import { motion } from "motion/react";\nconst A = () => <motion.p initial={{ y: 4 }} />;')).toEqual(["pose"]);
  });
});

describe("wired through the repo's eslint.config.mjs", () => {
  const eslint = new ESLint({ cwd: path.resolve(__dirname, "..") });
  const structural = (results) => results.flatMap((r) => r.messages).filter((m) => (m.ruleId || "").startsWith("structural/"));

  // The first lint through the repo config loads every plugin (~5 s on a cold
  // CI runner), which is the config's cost, not the case's. Pay it once here,
  // so each case below runs inside the default per-test budget.
  beforeAll(async () => {
    await eslint.lintText("export const x = 1;\n", { filePath: path.resolve(__dirname, "../components/__warm__.js") });
  }, 60_000);

  it("a probe under components/ is reported by both rules", async () => {
    const code = 'import { motion } from "framer-motion";\nexport const A = ({ p }) => <motion.a initial={{ opacity: 0 }} href={`/producer/${p.slug}`} />;\n';
    const results = await eslint.lintText(code, { filePath: path.resolve(__dirname, "../components/__probe__.jsx") });
    expect(structural(results).map((m) => m.ruleId).sort()).toEqual(["structural/kept-page-motion", "structural/producer-path-owner"]);
  });


  it.each([
    ["hooks/__probe__.tsx", 'export const url = (p: { slug: string }) => `/producer/${p.slug}`;', "producer-path-owner"],
    ["lib/__probe__.mjs", 'export const url = (p) => `/producer/${p.slug}`;', "producer-path-owner"],
    ["lib/__probe__.ts", 'export const url = (p: { slug: string }) => `/producer/${p.slug}`;', "producer-path-owner"],
    ["components/__probe__.tsx", 'import { motion } from "framer-motion";\nconst n: number = 1;\nexport const A = <motion.div initial={{ x: n }} />;', "kept-page-motion"],
    ["components/__probe__.jsx", 'const { motion } = await import("framer-motion");\nexport const A = <motion.div initial={{ opacity: 0 }} />;', "kept-page-motion"],
    ["components/__probe__.jsx", 'const { motion } = await import(`framer-motion`);\nexport const A = <motion.div initial={{ opacity: 0 }} />;', "kept-page-motion"],
    ["components/__probe__.jsx", 'const { motion } = require("framer-motion");\nexport const A = <motion.div whileInView={{ opacity: 1 }} />;', "kept-page-motion"],
    ["components/__probe__.jsx", 'const { motion } = await import("framer-motion");\nexport const A = <motion.div initial={false} />;', null],
  ])("%s uses the actual repository configuration (%s)", async (filePath, source, rule) => {
    const results = await eslint.lintText(source, { filePath, warnIgnored: true });
    expect(results).toHaveLength(1);
    expect(results[0].messages.find((m) => m.fatal || (!m.ruleId && /ignored/i.test(m.message)))).toBeUndefined();
    expect(structural(results).map((m) => m.ruleId)).toEqual(rule ? [`structural/${rule}`] : []);
  });

  it("a real file that builds links and animates is clean (ProducerCard.jsx)", async () => {
    const results = await eslint.lintFiles([path.resolve(__dirname, "../components/ProducerCard.jsx")]);
    expect(results).toHaveLength(1);
    expect(structural(results)).toEqual([]);
  });
});
