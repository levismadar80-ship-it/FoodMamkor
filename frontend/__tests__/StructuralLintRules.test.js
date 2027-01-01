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
import { readFileSync } from "node:fs";
import tsParser from "@typescript-eslint/parser";
import plugin from "../eslint-rules/structural.mjs";

const linter = new Linter();
const LANG = { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } };
const ids = (ruleName, code, filename = "components/X.jsx") =>
  linter
    .verify(code, [{ files: ["**/*.jsx", "**/*.js"], languageOptions: LANG, plugins: { s: plugin }, rules: { [`s/${ruleName}`]: "error" } }], filename)
    .map((m) => m.messageId || `fatal: ${m.message}`);

describe("structural/reduced-motion-scroll", () => {
  const R = "reduced-motion-scroll";
  it.each([
    ['el.scrollIntoView({ behavior: "smooth", block: "start" });', "literal"],
    // Split across lines, a quoted key, and an options object kept aside.
    ['row.scrollBy({\n  left: 9,\n  behavior:\n    "smooth",\n});', "literal"],
    ['const opts = { "behavior": "smooth" };', "literal"],
    ["map.flyTo(latlng, 13);", "flight"],
    ["ref.current?.getMap()?.flyTo([a, b], 13, { duration: 1.2 });", "flight"],
  ])("reports %s", (code, id) => {
    expect(ids(R, code)).toEqual([id]);
  });

  it.each([
    "el.scrollIntoView({ behavior: scrollBehavior() });",
    'el.scrollIntoView({ behavior: still ? "auto" : "smooth" });',
    'window.scrollTo({ top: 0, behavior: "instant" });',
    "map.flyTo(latlng, 13, { duration: 1.2, animate: !prefersReducedMotion() });",
    "map.flyTo(latlng, 13, options);",
  ])("leaves %s alone", (code) => {
    expect(ids(R, code)).toEqual([]);
  });
});

describe("structural/card-rail-owner", () => {
  const R = "card-rail-owner";
  it.each([
    // The rows as they shipped: similar businesses, «מה קורה עכשיו», its card.
    ['<div className="relative flex gap-4 overflow-x-auto pb-2 md:grid md:grid-cols-3 md:overflow-visible" />', "wraps"],
    ["<ul className={`relative flex overflow-x-auto lg:mx-0 lg:grid ${COLS[n]} lg:gap-4`} />", "wraps"],
    ["<li className={`${wide ? 'w-full' : 'w-80'} shrink-0 lg:w-auto lg:[&:nth-child(n+4)]:hidden`} />", "hides"],
    ['<div className="max-md:flex max-md:overflow-x-auto md:grid" />', "wraps"],
    ['const LOOK = { list: "flex overflow-x-auto\\n md:grid" };', "wraps"],
    // Each row with a width of its own: one card alone filled the home page.
    ['<CardRail className="mt-4 auto-cols-[100%]" />', "width"],
    ["const COLS = 'sm:max-md:auto-cols-[20rem]';", "width"],
  ])("reports %s", (code, id) => {
    expect(ids(R, code)).toEqual([id]);
  });

  it.each([
    '<div className="grid grid-cols-1 gap-4 md:grid-cols-3" />',
    '<div className="flex overflow-x-auto md:grid-cols-3" />',
    '<table className="overflow-x-auto md:gridline" />',
    '<div className="sm:auto-cols-[minmax(min-content,1fr)]" />',
  ])("leaves %s alone", (code) => {
    expect(ids(R, code)).toEqual([]);
  });
});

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

describe("structural/locale-router (MEH-4467)", () => {
  const plain = 'import { useRouter } from "next/navigation"; const router = useRouter(); ';
  const locale = plain.replace("next/navigation", "@/i18n/navigation");
  const found = (code) => ids("locale-router", code);

  it("blocks a page path pushed through the router that drops /en", () => {
    expect(found(`${plain}router.push("/login?reset=1");`)).toEqual(["push"]);
    expect(found(`${plain}router.replace(\`/events/\${id}\`);`)).toEqual(["push"]);
    expect(found(`${plain}router.push(ok ? \`/admin/\${id}\` : "/admin");`)).toEqual(["push"]);
    expect(found(`${plain}router.push(producerPath({ slug, id }));`)).toEqual(["push"]);
    expect(found('import Link from "next/link";')).toEqual(["link"]);
    expect(found('window.location.assign("/login");')).toEqual(["assign"]);
    expect(found("window.location.assign(loginLinkBackHere());")).toEqual(["assign"]);
  });

  it("allows the locale-aware router, and a path that already settled its language", () => {
    expect(found(`${locale}router.push("/login");`)).toEqual([]);
    expect(found(`${plain}router.push(loginHrefBackHere());`)).toEqual([]);
    expect(found("window.location.assign(loginHrefBackHere()); location.replace(url);")).toEqual([]);
    expect(found(`${plain}router.push(localizedHref); rows.push("/x");`)).toEqual([]);
  });
});

describe("structural/saved-city-render", () => {
  const R = "saved-city-render";
  const I = 'import { readUserCity } from "@/lib/use-user-city";\n';
  it.each([
    ['import { useUserCityInRender } from "@/lib/use-user-city";', "render"],
    ['import { useUserCityInRender as useCity } from "../lib/use-user-city.js";', "render"],
    ['import * as city from "@/lib/use-user-city";', "render"],
    ['export { useUserCityInRender } from "@/lib/use-user-city";', "render"],
    ['export * from "@/lib/use-user-city";', "render"],
    [I + "export default function Page() { return <p>{readUserCity()}</p>; }", "readInRender"],
    [I + "const Row = () => { const c = readUserCity(); return <p>{c}</p>; };", "readInRender"],
    [I + "export const Row = memo(() => <p>{readUserCity()}</p>);", "readInRender"],
    [I + "function List({ rows }) { return rows.map((r) => <p>{readUserCity()}</p>); }", "readInRender"],
    [I + "function useThing() { return readUserCity(); }", "readInRender"],
    [I + "function Box() { const [c] = useState(() => readUserCity()); return c; }", "readInRender"],
    [I + "function Box() { const [c] = useState(readUserCity); return c; }", "readInRender"],
    [I + "function Box() { useEffect(() => { setCity(readUserCity()); }, []); }", "readInRender"],
  ])("reports %s", (code, id) => {
    expect(ids(R, code)).toEqual([id]);
  });

  it.each([
    'import { useUserCity, seedCityFromProfile } from "@/lib/use-user-city";',
    I + "function Box() { return <button onClick={() => pick(readUserCity())} />; }",
    I + "function Box() { const onTap = () => { if (readUserCity()) go(); }; return <b onClick={onTap} />; }",
    I + "function Box() { const onTap = useCallback(() => go(readUserCity()), []); return <b onClick={onTap} />; }",
    I + 'function Box() { useEffect(() => { const on = () => save(readUserCity()); addEventListener("x", on); }, []); }',
    "function Box() { return readUserCity(); }", // not the saved-city module
  ])("leaves alone %s", (code) => {
    expect(ids(R, code)).toEqual([]);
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


// Keep the original rule fixtures as well as the narrower-exception/parity tests.
describe("structural/dialog-contract", () => {
  const R = "dialog-contract";
  it.each([
    // anchored to the pre-MEH-3093 ReportButton.jsx dialog: named, no trap, no Escape
    ['const a = <div role="dialog" aria-modal="true" aria-labelledby="t" />;', ["focus", "escape", "back"]],
    ['useDialogFocus(r, o); if (e.key === "Escape") x();\nconst a = <div role="dialog" aria-modal="true" />;', ["name", "back"]],
    ['if (e.key === "Escape") x();\nconst a = <div aria-modal={true} aria-label="x" />;', ["focus", "back"]],
    // MEH-4467, what the 24/12 sweep found with no Back: a sheet that is modal
    // only on a phone (ui/Popover), a panel that says it is not modal (the
    // assistant), a dimmed page behind a panel with no role (business alerts).
    ['if (e.key === "Escape" || e.key === "Tab") x();\nconst a = <span role={s ? "dialog" : r} aria-modal={s ? "true" : undefined} aria-labelledby="t" />;', ["back"]],
    ['const a = <div role="dialog" aria-modal="false" aria-label="x" />;', ["back"]],
    ['const a = <div className="fixed inset-0 bg-black/40 enter-scrim lg:hidden" />;', ["back"]],
    ['const a = <div className={`fixed enter-scrim ${z}`} />;', ["back"]],
    // one message for a file, whatever it holds
    ['const a = <><div className="enter-scrim" /><div role="dialog" aria-label="x" /></>;', ["back"]],
    ["const a = <Dialog onClose={c}>x</Dialog>;", ["name"]],
    // split across lines: aria-modal on its own line
    ['const a = (\n  <div\n    role="dialog"\n    aria-modal="true"\n  />\n);', ["name", "focus", "escape", "back"]],
  ])("reports %s", (code, want) => {
    expect(ids(R, code).sort()).toEqual([...want].sort());
  });
  it.each([
    'useDialogFocus(r, o); useBackCloses(o, c); if (e.key === "Escape") x();\nconst a = <div aria-modal="true" aria-label="x" />;',
    // The caller's own primitive carries it, and a menu is not an overlay.
    'const a = <Popover role="dialog" trigger={b}>x</Popover>;',
    'const a = <div role="menu" className="enter-popover" />;',
    'if (e.key !== "Tab") stop(); useDialogEscape(c); useBackCloses(o, c);\nconst a = <div aria-modal="true" aria-labelledby="t" />;',
    'useBackCloses(o, c);\nconst a = <div role="dialog" aria-modal="false" aria-label="x" />;',
    'const a = <Dialog labelledBy="t" onClose={c}>x</Dialog>;',
  ])("leaves alone %s", (code) => {
    expect(ids(R, code)).toEqual([]);
  });
});

describe("structural/failed-is-not-missing", () => {
  const R = "failed-is-not-missing";
  // Real routes: check_api_contract.py reads these strings too.
  const words = 'if (!event || !gb) show(t("not_found"));\n';
  it.each([
    // the four shapes found on 24/12: event, experience, OAuth consent, group buy
    `${words}api.get("/producers").catch(() => { if (!initial) setEvent(null); });`,
    'api.get("/producers").catch(() => { if (!initial) setNotFound(true); });',
    'api.post("/auth/login").catch(() => live && setCheck("invalid"));',
    `${words}api.get("/group-buys").then((r) => setGb(r.data), () => setGb(null));`,
    'const a = !producer && t("invalid.title");\nread().catch(function () { setProducer(null); });',
    // an error named and never read; the owner's edit screens
    'api.get("/producers").catch((err) => setNotFound(true));',
    'api.get("/producers").catch(() => setError(tApi("recipe_not_found")));',
  ])("reports %s", (code) => {
    expect(ids(R, code)).toEqual(["missing"]);
  });
  it.each([
    `${words}api.get("/producers").catch((err) => { if (isRefusal(err)) setEvent(null); else setFailed(true); });`,
    `${words}api.get("/producers").catch(() => setFailed(true));`,
    // the words are about something else: this block is simply left out
    `${words}api.get("/categories").catch(() => setSide(null));`,
    `${words}api.get("/producers").catch(() => setList([]));`,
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
    "document.defaultView.history.pushState(null, '', '/events');",
    // looks like a same-path push, but the path is not this page's
    'const path = "/experiences";\nwindow.history.pushState(null, "", `${path}?${qs}`);',
    'let path = window.location.pathname;\npath = "/x";\nwindow.history.pushState(null, "", path);',
  ])("reports %s", (code) => {
    expect(ids(R, code)).toEqual(["push"]);
  });
  it.each([
    'router.push("/events");',
    'window.history.replaceState(null, "", u);',
    "// history.pushState is banned",

  ])("leaves alone %s", (code) => {
    expect(ids(R, code)).toEqual([]);
  });
  it("accepts only the proven existing query shape at its owner", () => {
    const queryPush = 'const path = window.location.pathname; const url = qs ? `${path}?${qs}` : path; window.history.pushState(null, "", url);';
    expect(ids(R, queryPush, "components/ProducersClient.jsx")).toEqual([]);
    expect(ids(R, queryPush)).toEqual(["push"]);
    expect(ids(R, 'window.history.pushState(null, "", window.location.pathname + "?" + qs);')).toEqual(["push"]);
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
    "document.defaultView.navigator.clipboard.writeText(x);",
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
  // guard-ok: synthetic negative JSX strings test detection; no map is rendered.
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

describe("structural/chip-row-gate (MEH-3128)", () => {
  const R = "chip-row-gate";
  it.each([
    ["<ChipScrollRow chips={rows} />", "missing"],
    ['<FilterSheet data-chip-gate={"dropZeroChips"} chips={rows} />', "notString"],
    ['<ChipScrollRow data-chip-gate="whatever" chips={rows} />', "unknownGate"],
    // Names a gate the file never uses: the row is not gated where it says.
    ['<ChipScrollRow data-chip-gate="dropZeroChips" chips={rows} />', "gateUnused"],
    // "prop" on a value that is not the component's own prop.
    ['function Row() { const rows = []; return <ChipScrollRow data-chip-gate="prop" chips={rows} />; }', "notAProp"],
    ['<ChipScrollRow data-chip-gate="none: city" chips={rows} />', "noReason"],
    ['<ChipScrollRow data-chip-gate="none: 10 chars!" chips={rows} />', "noReason"],
    // A callback's parameter is not the component's own chips prop.
    ['function Row({ groups }) { return groups.map((chips) => <ChipScrollRow data-chip-gate="prop" chips={chips} />); }', "notAProp"],
    // An inline row cannot claim a gate: the registry this replaced failed these too.
    ['const r = dropZeroChips({ chips, counts });\n<ChipScrollRow data-chip-gate="dropZeroChips" chips={ok ? r : all} />;', "inline"],
    ['const r = dropZeroChips({ chips, counts });\n<ChipScrollRow data-chip-gate="dropZeroChips" chips={[...r]} />;', "inline"],
  ])("reports %s", (code, id) => {
    expect(ids(R, code)).toEqual([id]);
  });
  it.each([
    'import { dropZeroChips } from "@/lib/chip-gate";\nconst rows = dropZeroChips({ chips, counts });\n<ChipScrollRow data-chip-gate="dropZeroChips" chips={rows} />;',
    // Renamed variables change nothing: the declaration sits on the element.
    'const a = visibleAxisChips({ chips });\nconst b = withChipGroups(a);\n<FilterSheet data-chip-gate="visibleAxisChips" chips={b} />;',
    'function Row({ chips }) { return <PromotedServiceChips data-chip-gate="prop" chips={chips} />; }',
    'const Row = ({ chips }) => <ServiceChipRow data-chip-gate="prop" chips={chips} />;',
    'const f = (s) => s;\nconst shown = dropZeroChips({ chips, counts });\n<ChipScrollRow data-chip-gate="dropZeroChips" chips={shown.map(f)} />;',
    '<ChipScrollRow data-chip-gate="none: the chosen city, one chip that opens the picker" chips={[city]} />',
    "<ChipScrollRow items={rows} />",
  ])("leaves alone %s", (code) => {
    expect(ids(R, code)).toEqual([]);
  });
});

describe("additive structural coverage for existing source guards", () => {
  const check = (rule, file, code) =>
    linter.verify(code, [{
      files: ["**/*.{js,jsx,ts,tsx,mjs}"],
      languageOptions: { ...LANG, parser: tsParser },
      plugins: { s: plugin },
      rules: { [`s/${rule}`]: "error" },
    }], { filename: file }).filter((m) => m.fatal || m.ruleId === `s/${rule}`)
      .map((m) => m.messageId || `fatal: ${m.message}`);

  it.each([
    ["no-route-push-state","components/ProducersClient.jsx","const path = window.location.pathname;const url = qs ? `${path}?${qs}` : path;window.history.pushState(null, \"\", url);",[]],
    ["no-route-push-state","components/ProducersClient.jsx","const path = window.location.pathname;const url = qs ? `${path}?${qs}` : path;window.history.pushState(null, \"\", url);window.history.pushState(null,'','/events');",["push"]],
    ["no-route-push-state","components/ProducersClient.jsx","const path = window.location.pathname;const url = qs ? `${path}/experiences` : path;window.history.pushState(null, \"\", url);",["push"]],
    ["no-route-push-state","components/ProducersClient.jsx","const p=window.location.pathname;history.pushState(null,\"\",p + \"/events\");",["push"]],
    ["no-route-push-state","components/ProducersClient.jsx","function f(window) { history.pushState(null,\"\",window.location.pathname); }",["push"]],
    ["no-route-push-state","components/ProducersClient.jsx","const path = window.location.pathname;const url = qs ? `${path}?${qs}` : path;window.history.pushState(null, \"\", url);history.pushState(null,\"\",url);",["push"]],
    ["no-route-push-state","hooks/X.ts","const path = window.location.pathname;const url = qs ? `${path}?${qs}` : path;window.history.pushState(null, \"\", url);",["push"]],
    ["no-route-push-state","lib/use-back-closes.js","window.history.pushState({ a: 1 }, \"\", window.location.href);",[]],
    ["no-route-push-state","lib/use-back-closes.js","window.history.pushState({ a: 1 }, \"\", window.location.href);window.history.pushState(null, \"\", window.location.href);",["push"]],
    ["no-route-push-state","lib/use-back-closes.js","window.history.pushState(null, \"\", \"/events\");",["push"]],
    ["no-route-push-state","lib/use-history-step.js","window.history.pushState(null, \"\", `${window.location.pathname}?${params}${window.location.hash}`);",[]],
    ["no-route-push-state","lib/other.js","window.history.pushState(null, \"\", window.location.href);",["push"]],
    ["no-route-push-state","hooks/X.ts","const name: string = \"x\"; window?.history?.[\"pushState\"](null,\"\",\"/events\");",["push"]],
    ["clipboard-owner","app/[locale]/admin/producers/AdminDraftClaimActions.jsx","const clip = typeof navigator !== \"undefined\" ? navigator.clipboard : undefined;",[]],
    ["clipboard-owner","app/[locale]/admin/producers/AdminDraftClaimActions.jsx","const clip = typeof navigator !== \"undefined\" ? navigator.clipboard : undefined;window.navigator['clipboard'].writeText('d');",["clip"]],
    ["clipboard-owner","app/[locale]/admin/producers/AdminDraftClaimActions.jsx","const clip = typeof navigator !== \"undefined\" ? navigator.clipboard : undefined;const again = typeof navigator !== \"undefined\" ? navigator.clipboard : undefined;",["clip"]],
    ["clipboard-owner","components/X.jsx","const clip = typeof navigator !== \"undefined\" ? navigator.clipboard : undefined;",["clip"]],
    ["clipboard-owner","components/X.jsx","document[\"execCommand\"](\"copy\")",["clip"]],
    ["clipboard-owner","hooks/X.ts","const { [\"clipboard\"]: clip } = globalThis.navigator;",["clip"]],
    ["clipboard-owner","lib/clipboard.js","navigator.clipboard.writeText(x)",[]],
    ["date-format-owner","components/X.jsx","let x=date?.[\"toLocaleDateString\"](); Intl[\"DateTimeFormat\"]();",["date","date"]],
    ["date-format-owner","components/X.jsx","let x=price.toLocaleString(); new Date().toLocaleString();",[]],
    ["date-format-owner","components/X.jsx","new Date(x).toLocaleString(); new Intl.DateTimeFormat(\"he\");",["date","date"]],
    ["tel-href-owner","components/X.tsx","const s: string = `tel:${p}`; <a href={\"tel:\" + n}/>;",["tel","tel"]],
    ["tel-href-owner","components/X.jsx","<a href=\"tel:+972123\"/>;",[]],
    ["dialog-contract","components/X.jsx","<div aria-modal=\"true\"/>;",["name","back","focus","escape"]],
    ["dialog-contract","components/X.jsx","useDialogFocus(ref);useDialogEscape(cb);useBackCloses(o, cb); <div aria-modal={true} aria-label=\"X\"/>;",[]],
    ["dialog-contract","components/X.jsx","<Dialog>{children}</Dialog>;",["name"]],
    ["map-attribution","components/X.tsx","<MapContainer attributionControl={\n false\n}/>;",["off"]],
    ["map-attribution","components/X.jsx","<MapContainer attributionControl={0}/>;<MapContainer attributionControl={null}/>;",[]],
    ["map-attribution","components/X.jsx","<MapContainer/>;<MapContainer attributionControl={true}/>;",[]],
  ])("%s %s — %s", (rule, file, code, expected) => {
    expect(check(rule, file, code)).toEqual(expected);
  });

  it.each([
    ["no-route-push-state", "components/ProducersClient.jsx"],
    ["clipboard-owner", "app/[locale]/admin/producers/AdminDraftClaimActions.jsx"],
  ])("%s permits its one existing owner site in %s", (rule, file) => {
    expect(check(rule, file, readFileSync(path.resolve(__dirname, "..", file), "utf8"))).toEqual([]);
  });
});

describe("wired through the repo's eslint.config.mjs", () => {
  // Only the structural rules run (ESLint's `ruleFilter`): the repo config,
  // its globs and plugins still load, which is the wiring these cases check,
  // but the ~200 other rules no longer run on every file. Linting
  // ProducersClient.jsx with every rule took 2 s idle and 5.5 s on a loaded
  // runner, past the 5 s test budget (PR #6960 CI, 21/12).
  const eslint = new ESLint({
    cwd: path.resolve(__dirname, ".."),
    ruleFilter: ({ ruleId }) => ruleId.startsWith("structural/"),
  });
  const structural = (results) => results.flatMap((r) => r.messages).filter((m) => (m.ruleId || "").startsWith("structural/"));

  // Load the config and lint all chip hosts once in the existing setup budget.
  // Keep a result per path so a missing, ignored or unparseable host fails.
  const chipHosts = [
    "app/[locale]/group-buys/GroupBuysClient.jsx",
    "app/[locale]/events/EventsClient.jsx",
    "app/[locale]/home/HomeClient.jsx",
    "app/[locale]/home/HomeProducersGrid.jsx",
    "app/[locale]/map/components/FilterChipsBar.jsx",
    // Map service chips now live in FilterChipsBar above. Also scan the extracted producer rail.
    "components/ProducersServiceRail.jsx",
    "app/[locale]/favorites/FavoritesClient.jsx",
    "components/ProducersClient.jsx",
  ];
  const chipResults = new Map();
  beforeAll(async () => {
    const paths = chipHosts.map((rel) => path.resolve(__dirname, "..", rel));
    for (const result of await eslint.lintFiles(paths)) {
      chipResults.set(path.normalize(result.filePath), result);
    }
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


  it.each([
    ["hooks/__structural_probe__.ts", 'const url: string = "/events"; history["pushState"](null, "", url);', "no-route-push-state"],
    ["hooks/__structural_probe__.ts", 'const x: unknown = navigator["clipboard"];', "clipboard-owner"],
    ["components/__structural_probe__.tsx", '<div aria-modal="true" />;', "dialog-contract"],
    // guard-ok: synthetic negative TSX fixture verifies the rule wiring; never rendered.
    ["components/__structural_probe__.tsx", '<MapContainer attributionControl={false} />;', "map-attribution"],
    ["app/__structural_probe__.tsx", 'const date = new Date(); date.toLocaleDateString();', "date-format-owner"],
    ["components/__structural_probe__.tsx", 'const n: string = "1"; <a href={"tel:" + n} />;', "tel-href-owner"],
    ["app/__structural_probe__.jsx", "<ChipScrollRow chips={[]} />;", "chip-row-gate"],
    ["hooks/__structural_probe__.ts", 'import { useUserCityInRender } from "@/lib/use-user-city";', "saved-city-render"],
    ["lib/__structural_probe__.ts", 'const el: Element = document.body; el.scrollIntoView({ behavior: "smooth" });', "reduced-motion-scroll"],
    ["components/__structural_probe__.tsx", '<ul className="flex overflow-x-auto lg:grid" />;', "card-rail-owner"],
  ])("wires %s into the real configuration (%s)", async (filePath, source, rule) => {
    const results = await eslint.lintText(source, { filePath, warnIgnored: true });
    expect(results).toHaveLength(1);
    expect(results[0].messages.find((m) => m.fatal || (!m.ruleId && /ignored/i.test(m.message)))).toBeUndefined();
    expect(structural(results).map((m) => m.ruleId)).toEqual(rule === "dialog-contract"
      ? Array(4).fill("structural/" + rule)
      : ["structural/" + rule]);
  });

  it.each(chipHosts)("chip rows in %s declare their gate", (rel) => {
    const file = path.resolve(__dirname, "..", rel);
    expect(readFileSync(file, "utf8")).toMatch(/data-chip-gate="/);
    const result = chipResults.get(file);
    expect(result).toBeDefined();
    expect(result.messages.find((m) => m.fatal || (!m.ruleId && /ignored/i.test(m.message)))).toBeUndefined();
    expect(structural([result]).filter((m) => m.ruleId === "structural/chip-row-gate")).toEqual([]);
  });

  it("a real file that builds links and animates is clean (ProducerCard.jsx)", async () => {
    const results = await eslint.lintFiles([path.resolve(__dirname, "../components/ProducerCard.jsx")]);
    expect(results).toHaveLength(1);
    expect(structural(results)).toEqual([]);
  });
});
