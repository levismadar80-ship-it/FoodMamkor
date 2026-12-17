/**
 * MEH-3531 — the local `structural` ESLint rules (eslint-rules/structural.mjs).
 * Second batch: dialog-contract, no-route-push-state, date-format-owner,
 * tel-href-owner, clipboard-owner, map-attribution (each case below is one the
 * old regex or AST scan caught, plus the split-across-lines shapes it missed).
 *
 * These replaced greps over single source lines (ProducerPathGuard's scans,
 * scripts/checks/kept-page-motion-guard.sh). Each rule runs through ESLint on
 * code it must report and code it must leave alone, including the shapes the
 * line greps could not see (split across lines). Then the repo's own config
 * lints a real file and a probe file, so the wiring is checked too.
 */
import { describe, it, expect } from "vitest";
import { Linter, ESLint } from "eslint";
import fs from "node:fs";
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

describe("structural/dialog-contract", () => {
  const R = "dialog-contract";
  it.each([
    // anchored to the pre-MEH-3093 ReportButton.jsx dialog: named, no trap, no Escape
    ['const a = <div role="dialog" aria-modal="true" aria-labelledby="t" />;', ["focus", "escape"]],
    ['useDialogFocus(r, o); if (e.key === "Escape") x();\nconst a = <div role="dialog" aria-modal="true" />;', ["name"]],
    ['if (e.key === "Escape") x();\nconst a = <div aria-modal={true} aria-label="x" />;', ["focus"]],
    ["const a = <Dialog onClose={c}>x</Dialog>;", ["name"]],
    // split across lines: aria-modal on its own line
    ['const a = (\n  <div\n    role="dialog"\n    aria-modal="true"\n  />\n);', ["name", "focus", "escape"]],
  ])("reports %s", (code, want) => {
    expect(ids(R, code).sort()).toEqual([...want].sort());
  });
  it.each([
    'useDialogFocus(r, o); if (e.key === "Escape") x();\nconst a = <div aria-modal="true" aria-label="x" />;',
    'if (e.key !== "Tab") stop(); useDialogEscape(c);\nconst a = <div aria-modal="true" aria-labelledby="t" />;',
    'const a = <div role="dialog" aria-modal="false" aria-label="x" />;',
    'const a = <Dialog labelledBy="t" onClose={c}>x</Dialog>;',
  ])("leaves alone %s", (code) => {
    expect(ids(R, code)).toEqual([]);
  });
});

describe("structural/no-route-push-state", () => {
  const R = "no-route-push-state";
  it.each([
    'window.history.pushState(null, "", "/events");',
    'history.pushState({}, "", url);',
    "window?.history?.pushState(null, '', u);",
    'window.history["pushState"](null, "", u);',
    'globalThis.history.pushState(null, "", u);',
  ])("reports %s", (code) => {
    expect(ids(R, code)).toEqual(["push"]);
  });
  it.each(['router.push("/events");', 'window.history.replaceState(null, "", u);', "// history.pushState is banned"])("leaves alone %s", (code) => {
    expect(ids(R, code)).toEqual([]);
  });
});

describe("structural/date-format-owner", () => {
  const R = "date-format-owner";
  it.each([
    // anchored to the pre-MEH-3060 ChangesRequestedBanner.jsx:52 shape
    'const d = new Date(x).toLocaleDateString("he-IL");',
    'const f = new Intl.DateTimeFormat("he-IL", {});',
    "const t = d.toLocaleTimeString();",
    'const w = new Date(stamp).toLocaleString("he-IL");',
    "const w = d?.toLocaleDateString();",
    "const w = d\n  .toLocaleDateString();",
  ])("reports %s", (code) => {
    expect(ids(R, code)).toEqual(["date"]);
  });
  it.each([
    'const n = price.toLocaleString("he-IL");',
    'const a = new Date().toLocaleString("en-US", { weekday: "short" });',
    '// toLocaleDateString("he-IL") is banned\nconst a = 1;',
  ])("leaves alone %s", (code) => {
    expect(ids(R, code)).toEqual([]);
  });
  it("lib/ owns the formatter", () => {
    expect(ids(R, 'const f = new Intl.DateTimeFormat("he-IL");', "lib/format-date.js")).toEqual([]);
    expect(ids(R, 'const f = new Intl.DateTimeFormat("he-IL");', "repo/frontend/lib/format-date.js")).toEqual([]);
  });
  it("only the frontend's own lib/: a route folder named lib/ or a checkout under /var/lib/ is checked", () => {
    const code = 'const f = new Intl.DateTimeFormat("he-IL");';
    expect(ids(R, code, "frontend/app/[locale]/producer/[id]/lib/producer-format.js")).toEqual(["date"]);
    expect(ids(R, code, "var/lib/runner/repo/frontend/components/X.jsx")).toEqual(["date"]);
  });
});

describe("structural/tel-href-owner", () => {
  const R = "tel-href-owner";
  it.each(["<a href={`tel:${r.phone}`} />", "const h = 'tel:' + phone;", "const h = `tel:${\n  phone\n}`;"])("reports %s", (code) => {
    expect(ids(R, code)).toEqual(["tel"]);
  });
  it.each(['<a href="tel:+972552553744" />', "const h = telHref(p);"])("leaves alone %s", (code) => {
    expect(ids(R, code)).toEqual([]);
  });
  it("the owner may build it", () => {
    expect(ids(R, "export const telHref = (p) => `tel:${p}`;", "lib/contact-method.js")).toEqual([]);
  });
});

describe("structural/clipboard-owner", () => {
  const R = "clipboard-owner";
  it.each([
    "await navigator.clipboard.writeText(x);",
    "navigator?.clipboard?.writeText(x)",
    "const { clipboard } = navigator;",
    "navigator['clipboard'].writeText(x)",
    "fn(navigator.clipboard, x)",
    "    navigator.clipboard\n      .writeText(url)",
    'ok = document.execCommand("copy");',
    "window.navigator.clipboard.writeText(x);",
    "globalThis.navigator.clipboard.writeText(x);",
    "let clipboard; ({ clipboard } = navigator);",
  ])("reports %s", (code) => {
    expect(ids(R, code)).toEqual(["clip"]);
  });
  it.each(["foo(); // navigator.clipboard.writeText", "await copyText(u);", 'document.execCommand("bold");'])("leaves alone %s", (code) => {
    expect(ids(R, code)).toEqual([]);
  });
  it("the owner may write", () => {
    expect(ids(R, "await navigator.clipboard.writeText(x);", "lib/clipboard.js")).toEqual([]);
    expect(ids(R, "await navigator.clipboard.writeText(x);", "frontend/app/lib/clipboard.js")).toEqual(["clip"]);
  });
});

describe("structural/map-attribution", () => {
  const R = "map-attribution";
  it.each(["<MapContainer attributionControl={false} />", "<MapContainer attributionControl={ false } />", "<MapContainer\n  attributionControl={\n    false\n  }\n/>"])(
    "reports %s",
    (code) => {
      expect(ids(R, code)).toEqual(["off"]);
    },
  );
  it.each(["<MapContainer attributionControl={true} />", "<MapContainer />", "{/* a falsy `attributionControl` prop */}"])("leaves alone %s", (code) => {
    expect(ids(R, code)).toEqual([]);
  });
});

describe("wired through the repo's eslint.config.mjs", () => {
  const eslint = new ESLint({ cwd: path.resolve(__dirname, "..") });
  const structural = (results) => results.flatMap((r) => r.messages).filter((m) => (m.ruleId || "").startsWith("structural/"));

  it("a probe under components/ is reported by the rules it breaks", async () => {
    const code =
      'import { motion } from "framer-motion";\nexport const A = ({ p }) => <motion.a initial={{ opacity: 0 }} href={`/producer/${p.slug}`} onClick={() => navigator.clipboard.writeText(`tel:${p.phone}`)} />;\n';
    const results = await eslint.lintText(code, { filePath: path.resolve(__dirname, "../components/__probe__.jsx") });
    expect(structural(results).map((m) => m.ruleId).sort()).toEqual([
      "structural/clipboard-owner",
      "structural/kept-page-motion",
      "structural/producer-path-owner",
      "structural/tel-href-owner",
    ]);
  });

  it("hooks/ is in scope too (a probe there is reported)", async () => {
    const code = 'export function useX() { window.history.pushState(null, "", "/events"); }\n';
    const results = await eslint.lintText(code, { filePath: path.resolve(__dirname, "../hooks/__probe__.js") });
    expect(structural(results).map((m) => m.ruleId)).toEqual(["structural/no-route-push-state"]);
  });

  // eslint.config.mjs turns two rules off for one file each. The old guards
  // capped each exception at its one known call; this keeps that cap: with the
  // rule switched back on, the file has exactly one hit.
  it.each([
    ["components/ProducersClient.jsx", "no-route-push-state"],
    ["app/[locale]/admin/producers/AdminDraftClaimActions.jsx", "clipboard-owner"],
  ])("%s has exactly one %s call, the one its exception names", (rel, rule) => {
    const src = fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");
    // The file's own eslint-disable lines name rules this bare Linter has not
    // loaded; only this rule's messages are counted.
    const hits = ids(rule, src, rel).filter((id) => !id.startsWith("fatal:"));
    expect(hits).toEqual([rule === "clipboard-owner" ? "clip" : "push"]);
  });

  it("a real file that builds links and animates is clean (ProducerCard.jsx)", async () => {
    const results = await eslint.lintFiles([path.resolve(__dirname, "../components/ProducerCard.jsx")]);
    expect(results).toHaveLength(1);
    expect(structural(results)).toEqual([]);
  });
});
