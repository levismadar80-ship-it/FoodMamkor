/**
 * MEH-3068 (Sapir 23/12) — a screen that waits shows a shape, never a line of
 * loading text.
 *   - known shape   → a skeleton (components/Skeleton.jsx);
 *   - unknown shape → <BrandLoader label={…}>.
 * The words stay for screen readers only: `label` / `aria-label`, or a child
 * of an `sr-only` element.
 *
 * What counts as loading text is read from the VALUES in messages/he.json
 * («בטעינה», «טעינת…», «טוענים»), so a key with any name is caught, and from
 * Hebrew written straight into the JSX. Not seen: a string kept in a variable
 * or returned by a helper, and a key built at run time. Buttons are skipped: their loading
 * state belongs to ui/Button.
 *
 * EXEMPT names each string whose words are the content, with the reason. A key
 * no screen uses fails too, so the list only shrinks.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = path.resolve(__dirname, "..");
const LOADING_WORDS = /(^|[\s(«])(באימות|רק רגע|ב?טעינה|טעינת|טוען|טוענת|טוענים|נטען|נטענת|נטענים)(?![א-ת])/;
const CONTROL = new Set(["button", "Button", "Pressable", "IconButton", "option"]);
// Props that end up as visible text on the screen.
const TEXT_PROPS = new Set(["body", "text", "title", "message", "description", "children", "placeholder", "hint", "subtitle"]);
// `md:sr-only` and `not-sr-only` are on the screen.
const SR_ONLY = /(?<![\w:-])sr-only\b/;

/** he.json key → why the words themselves are what the person needs. */
const EXEMPT = {
  "map.client.loading_map": "a map has no shape to draw; the words sit on its own green frame with a map icon",
  "map.homepage_mini.loading": "the same map frame on the home page",
};

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && e.name !== "__tests__") walk(p, out);
    } else if (/\.(jsx?|tsx)$/.test(e.name) && !/\.(test|spec|stories)\./.test(e.name)) out.push(p);
  }
  return out;
}

function flatten(node, prefix = "", out = []) {
  for (const [k, v] of Object.entries(node)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.push([key, v]);
    else if (v && typeof v === "object") flatten(v, key, out);
  }
  return out;
}

const he = JSON.parse(fs.readFileSync(path.join(ROOT, "messages/he.json"), "utf8"));
const strings = flatten(he);
const allPaths = new Set(strings.map(([k]) => k));
// A short «בטעינה» line, or a key named exactly `loading`; not «הטעינה נכשלה».
const loadingPaths = strings
  .filter(([k, v]) => /\.loading$/.test(k) || (v.length < 60 && LOADING_WORDS.test(v) && !/נכשל|שגיאה/.test(v)))
  .map(([k]) => k);
const usedExempt = new Set();
// Parsing every screen took 5.9 s on CI, past the 5 s test limit. A file with no
// loading word and no loading key's last part cannot hold a hit, so it is not parsed.
const loadingTails = [...new Set(loadingPaths.map((k) => k.slice(k.lastIndexOf(".") + 1)))];
// Looser than LOADING_WORDS on purpose: in source the word may follow a `>` or a quote.
const LOADING_ANYWHERE = /באימות|רק רגע|טעינ|טוענ|טוען|נטענ|נטען/;
const mayHold = (src) => LOADING_ANYWHERE.test(src) || loadingTails.some((tail) => src.includes(`${tail}"`) || src.includes(`${tail}'`));

const tagOf = (el) => (ts.isJsxElement(el) ? el.openingElement : el).tagName.getText();
const attrsOf = (el) => (ts.isJsxElement(el) ? el.openingElement : el).attributes.getText();

/** Translator name → namespaces it is bound to in this file. */
function namespaces(sf) {
  const map = new Map();
  const visit = (n) => {
    if (ts.isVariableDeclaration(n) && n.initializer) {
      let call = n.initializer;
      if (ts.isAwaitExpression(call)) call = call.expression;
      if (ts.isCallExpression(call) && /^(useTranslations|getTranslations)$/.test(call.expression.getText())) {
        const arg = call.arguments[0];
        let ns = "";
        if (arg && ts.isStringLiteral(arg)) ns = arg.text;
        else if (arg && ts.isObjectLiteralExpression(arg)) ns = /namespace:\s*"([^"]+)"/.exec(arg.getText())?.[1] ?? "";
        const name = n.name.getText();
        map.set(name, [...(map.get(name) ?? []), ns]);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return map;
}

/** Is this call a translator reading a loading string that is not exempt? */
function isLoadingCall(call, ns) {
  const arg = call.arguments[0];
  if (!arg || !ts.isStringLiteral(arg)) return false;
  const name = call.expression.getText();
  const bound = ns.get(name);
  // A translator passed in as a prop has no namespace here: any path ending in the key counts.
  if (!bound && !/^t$|^t[A-Z]\w*$/.test(name)) return false;
  const paths = bound
    ? bound.map((n) => (n ? `${n}.${arg.text}` : arg.text)).filter((p) => loadingPaths.includes(p))
    : loadingPaths.filter((p) => p === arg.text || (!allPaths.has(arg.text) && p.endsWith(`.${arg.text}`)));
  const exempt = paths.filter((p) => EXEMPT[p]);
  exempt.forEach((p) => usedExempt.add(p));
  return paths.length > exempt.length;
}

/** On the screen, or for screen readers / inside a control? */
function isVisible(node) {
  let inElement = false;
  for (let n = node.parent; n; n = n.parent) {
    // A prop of the nearest element: `label` is read aloud, `body` is drawn.
    // Past an element, a prop such as `fallback={<div>…</div>}` is just where it sits.
    if (ts.isJsxAttribute(n) && !inElement) {
      const owner = n.parent.parent;
      return TEXT_PROPS.has(n.name.getText()) && !CONTROL.has(tagOf(owner)) && !SR_ONLY.test(attrsOf(owner));
    }
    if (ts.isJsxElement(n)) {
      if (CONTROL.has(tagOf(n)) || SR_ONLY.test(attrsOf(n))) return false;
      inElement = true;
    }
  }
  return inElement;
}

export function findLoadingText(src, name = "x.jsx") {
  const sf = ts.createSourceFile(name, src, ts.ScriptTarget.Latest, true, name.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.JSX);
  const ns = namespaces(sf);
  const hits = [];
  const add = (n) => hits.push(`${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${n.getText().trim().slice(0, 60)}`);
  const visit = (n) => {
    const loading = ts.isCallExpression(n) ? isLoadingCall(n, ns) : ts.isJsxText(n) && LOADING_WORDS.test(n.text);
    if (loading && isVisible(n)) add(n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d)));

describe("LoadingTextGuard (MEH-3068)", () => {
  it("scans a real corpus and real strings (control)", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(loadingPaths).toContain("a11y.loading");
    expect(loadingPaths.length).toBeGreaterThan(20);
  });

  it("tells visible text from a screen-reader label (control)", () => {
    const wrap = (jsx) => `function A() { const t = useTranslations("a11y"); return ${jsx}; }`;
    expect(findLoadingText(wrap(`<p>{t("loading")}</p>`))).toHaveLength(1);
    expect(findLoadingText(wrap(`<p>{busy ? t("loading") : "x"}</p>`))).toHaveLength(1);
    expect(findLoadingText(wrap(`<StatusPage body={t("loading")} />`))).toHaveLength(1);
    expect(findLoadingText(wrap(`<p>בטעינה…</p>`))).toHaveLength(1);
    expect(findLoadingText(wrap(`<p>באימות…</p>`))).toHaveLength(1);
    expect(findLoadingText(wrap(`<p className="md:sr-only">{t("loading")}</p>`))).toHaveLength(1);
    expect(findLoadingText(wrap(`<Suspense fallback={<div>{t("loading")}</div>}><X /></Suspense>`))).toHaveLength(1);
    expect(findLoadingText(wrap(`<BrandLoader label={t("loading")} />`))).toEqual([]);
    expect(findLoadingText(wrap(`<span className="sr-only">{t("loading")}</span>`))).toEqual([]);
    expect(findLoadingText(wrap(`<Button>{t("loading")}</Button>`))).toEqual([]);
  });

  it("does not skip a file whose loading words sit right after a tag (control)", () => {
    for (const word of ["בטעינה…", "באימות…", "רק רגע", "טעינת דף", "טוענים"]) {
      expect(mayHold(`<p>${word}</p>`), word).toBe(true);
    }
    expect(mayHold("<p>שלום</p>")).toBe(false);
  });

  it("no screen shows a line of loading text", () => {
    const offenders = {};
    for (const p of files) {
      const src = fs.readFileSync(p, "utf8");
      const hits = mayHold(src) ? findLoadingText(src, p) : [];
      if (hits.length) offenders[path.relative(ROOT, p).split(path.sep).join("/")] = hits;
    }
    expect(offenders).toEqual({});
    expect(Object.keys(EXEMPT).filter((k) => !usedExempt.has(k)), "exempt keys no screen uses").toEqual([]);
  });
});
