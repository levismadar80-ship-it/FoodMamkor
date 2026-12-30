/**
 * MEH-4088 — every route gets the message namespaces its files read.
 *
 * The root provider ships CORE_NAMESPACES only; each route folder's layout
 * adds ROUTE_NAMESPACES[<folder>] (lib/client-messages.js). A client
 * component that reads a namespace nobody provides renders the raw key, and
 * no other test notices. This walks the source and fails when:
 *   - the root layout, error, not-found or loading (and what they import) read
 *     a namespace outside CORE;
 *   - a route folder's page / layout / loading / error / not-found / template
 *     (and what they import) read a namespace that neither CORE nor that
 *     folder and its parents provide;
 *   - a ROUTE_NAMESPACES entry has no layout that provides it, or names a
 *     namespace that is missing from a catalog or already in CORE.
 * Source text on purpose: what a component reads is decided by its code, and
 * nothing at runtime lists it. A read is a literal "<ns>." anywhere in a file
 * (a key, or a key prefix in a registry), or useTranslations("<ns>").
 * ClientMessagesScope.test.jsx fails on a non-literal useTranslations(...).
 * MEH-4519: for a namespace in CORE_SUBTREES (shipped by the root only in
 * part) a read counts only when it reaches outside those subtrees
 * (readsBeyondSubtrees); a read inside them is served by the root.
 * /admin and /producer/dashboard get the whole client catalog
 * (routeScopedMessages) and are not walked here.
 * DISCRIMINATION: drop "gallery" from ROUTE_NAMESPACES["producer/[id]"], or
 * delete app/[locale]/map/layout.js — each turns this red and names the gap.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import he from "../messages/he.json";
import en from "../messages/en.json";
import {
  CORE_NAMESPACES,
  CORE_SUBTREES,
  CUSTOMER_PAGE_KEEPS,
  CUSTOMER_PAGE_OMITS,
  CUSTOMER_PAGE_ROUTES,
  clientMessagesFor,
  routeMessages,
  routePageMessages,
  PAGE_NAMESPACES,
  ROUTE_KEEPS,
  ROUTE_NAMESPACES,
  ROUTE_SCOPED_NAMESPACES,
  SERVER_ONLY_NAMESPACES,
} from "@/lib/client-messages";

const ROOT = path.resolve(__dirname, "..");
const LOCALE = path.join(ROOT, "app/[locale]");
const BOUNDARY = /^(page|layout|loading|error|not-found|template)\.(js|jsx)$/;
const FULL_CATALOG = /^(admin|producer\/dashboard)(\/|$)/;
const NOT_CLIENT = new Set([...ROUTE_SCOPED_NAMESPACES, ...SERVER_ONLY_NAMESPACES]);
// MEH-4519: what the root provider ships whole. A namespace in CORE_SUBTREES
// is shipped only in part, so reading the rest of it is a route's own need.
const WHOLE_CORE = CORE_NAMESPACES.filter((ns) => !(ns in CORE_SUBTREES));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(js|jsx|ts|tsx|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

const files = ["app", "components", "lib", "hooks"].flatMap((d) => walk(path.join(ROOT, d)));
// Without comments: a sentence about `pricing.page` is not a read of it.
const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((line) => !line.trimStart().startsWith("//")).join("\n");
const src = new Map(files.map((f) => [f, withoutComments(readFileSync(f, "utf8"))]));
const NAMESPACES = Object.keys(he);
const readRe = new Map(
  NAMESPACES.map((ns) => [ns, new RegExp(`(["'\`]${ns}\\.|useTranslations\\(\\s*["'\`]${ns}["'\`.])`)]),
);

function resolveImport(from, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(ROOT, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  const exts = [".js", ".jsx", ".ts", ".tsx", ".mjs"];
  for (const cand of [base, ...exts.map((e) => base + e), path.join(base, "index.js"), path.join(base, "index.jsx")]) {
    if (src.has(cand)) return cand;
  }
  return null;
}

const imports = new Map(
  [...src].map(([f, s]) => [
    f,
    [...s.matchAll(/(?:from\s+|import\(\s*)["']([^"']+)["']/g)].map((m) => resolveImport(f, m[1])).filter(Boolean),
  ]),
);

const pathRe = new Map(
  Object.keys(CORE_SUBTREES).map((ns) => [ns, new RegExp(`["'\`]${ns}\\.([A-Za-z0-9_.]*)`, "g")]),
);
const wholeHookRe = new Map(
  Object.keys(CORE_SUBTREES).map((ns) => [ns, new RegExp(`useTranslations\\(\\s*["'\`]${ns}["'\`]`)]),
);

/**
 * MEH-4519: does this file read a partly-shipped namespace beyond the subtrees
 * the root ships? A whole-namespace hook, a bare "<ns>." prefix, or a key
 * outside the subtrees counts; a literal whose first segment is not a key of
 * the namespace ("auth.py" in a comment) does not.
 */
function readsBeyondSubtrees(ns, text) {
  if (wholeHookRe.get(ns).test(text)) return true;
  const top = he[ns];
  for (const m of text.matchAll(pathRe.get(ns))) {
    const p = m[1].replace(/\.+$/, "");
    if (!p) return true;
    if (!(p.split(".")[0] in top)) continue;
    if (!CORE_SUBTREES[ns].some((s) => p === s || p.startsWith(`${s}.`))) return true;
  }
  return false;
}

/**
 * MEH-4467: `getTranslations({ …, namespace: "x" })` is next-intl/server. It
 * runs only on the server, which has every message, so it is not a read the
 * browser needs a namespace for. Only that call is dropped; every other
 * literal in the file still counts.
 */
const withoutServerReads = (text) => text.replace(/\bgetTranslations\(\{[^{}]*\}\)/g, "");

const perFile = new Map();
/**
 * Client namespaces one file needs from outside the root provider's whole
 * namespaces (memoised: the walk visits files many times). A read that stays
 * inside CORE_SUBTREES is served by the root and is not listed.
 */
function fileReads(f) {
  if (!perFile.has(f)) {
    const text = withoutServerReads(src.get(f));
    perFile.set(
      f,
      NAMESPACES.filter(
        (ns) =>
          !NOT_CLIENT.has(ns) &&
          readRe.get(ns).test(text) &&
          (!(ns in CORE_SUBTREES) || readsBeyondSubtrees(ns, text)),
      ),
    );
  }
  return perFile.get(f);
}

/**
 * MEH-4467: `import "server-only"` fails the build when a client file imports
 * the module, so what sits behind it runs on the server, which has every
 * message. The walk stops there, but only where no component sits behind it (a
 * server module may draw a client one, which does read in the browser).
 */
const isServerOnly = (f) =>
  /^import "server-only";$/m.test(src.get(f)) && ![...importedBy(f)].some((g) => /\.[jt]sx$/.test(g) || /^"use client"/m.test(src.get(g)));

/** Everything a file imports, through any depth. */
function importedBy(f, seen = new Set()) {
  for (const g of imports.get(f) ?? []) if (!seen.has(g)) importedBy(g, seen.add(g));
  return seen;
}

/** These files and everything they import. */
function reach(entry) {
  const seen = new Set();
  const stack = [...entry];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    if (!isServerOnly(f)) stack.push(...(imports.get(f) ?? []));
  }
  return seen;
}

/** Client namespaces read by these files and everything they import. */
function reads(entry) {
  const seen = reach(entry);
  const found = new Set();
  for (const f of seen) for (const ns of fileReads(f)) found.add(ns);
  return found;
}

const key = (dir) => path.relative(LOCALE, dir).split(path.sep).join("/");
const boundaryFiles = (dir) =>
  readdirSync(dir)
    .filter((n) => BOUNDARY.test(n))
    .map((n) => path.join(dir, n));

/** The route key this folder's layout provides, or null. */
function providedKey(dir) {
  const layout = ["layout.js", "layout.jsx"].map((n) => path.join(dir, n)).find((f) => src.has(f));
  if (!layout) return null;
  const m = src.get(layout).match(/routeMessages(?:Layout)?\(\s*"([^"]+)"\s*\)/);
  return m ? m[1] : null;
}

const routeDirs = [
  ...new Set(files.filter((f) => f.startsWith(LOCALE + path.sep) && BOUNDARY.test(path.basename(f))).map(path.dirname)),
].filter((d) => d !== LOCALE && !FULL_CATALOG.test(key(d)));

/** What the folder layouts give `dir` (MEH-4088: minus what a page mounts itself). */
function providedFor(dir) {
  const have = new Set(WHOLE_CORE);
  for (let d = dir; d.startsWith(LOCALE + path.sep); d = path.dirname(d)) {
    const k = providedKey(d);
    const own = new Set(PAGE_NAMESPACES[k] ?? []);
    if (k) for (const ns of ROUTE_NAMESPACES[k] ?? []) if (!own.has(ns)) have.add(ns);
  }
  return have;
}

/** MEH-4088: the namespaces this folder's own page mounts (PAGE_NAMESPACES). */
const pageOwn = (dir) => PAGE_NAMESPACES[providedKey(dir)] ?? [];
const isPage = (f) => /^page\.(js|jsx)$/.test(path.basename(f));

describe("route message namespaces (MEH-4088)", () => {
  it("control: the walk sees what the business page reads", () => {
    const need = reads(boundaryFiles(path.join(LOCALE, "producer/[id]")));
    expect(need.has("whatsapp")).toBe(true);
    expect(need.has("gallery")).toBe(true);
    expect(routeDirs.length).toBeGreaterThan(40);
  });

  // MEH-4519: the classifier itself, against literals and a real file.
  it("control: a read inside the shipped subtrees is core, any other read is not", () => {
    expect(readsBeyondSubtrees("auth", 'useTranslations("auth.verify")')).toBe(false);
    expect(readsBeyondSubtrees("auth", 't("auth.toasts.saved")')).toBe(false);
    expect(readsBeyondSubtrees("auth", "see backend/app/auth.py")).toBe(false);
    expect(readsBeyondSubtrees("auth", 'useTranslations("auth")')).toBe(true);
    expect(readsBeyondSubtrees("auth", 'useTranslations("auth.passwordRecovery")')).toBe(true);
    expect(readsBeyondSubtrees("auth", 'useTranslations("auth.register")')).toBe(true);
    expect(readsBeyondSubtrees("auth", 'const k = "auth." + name')).toBe(true);
    expect(readsBeyondSubtrees("pricing", 't("pricing.link_footer")')).toBe(false);
    expect(readsBeyondSubtrees("pricing", 'useTranslations("pricing.page")')).toBe(true);
    const banner = src.get(path.join(ROOT, "components/VerifyBanner.jsx"));
    expect(readRe.get("auth").test(banner)).toBe(true);
    expect(readsBeyondSubtrees("auth", banner)).toBe(false);
  });

  it("control: a server read is dropped, a client read next to it is not", () => {
    const server = 'getTranslations({ locale, namespace: "events.list.host_gate" })';
    expect(readRe.get("events").test(withoutServerReads(server))).toBe(false);
    expect(readRe.get("events").test(withoutServerReads(`${server}; useTranslations("events.list")`))).toBe(true);
    expect(readRe.get("events").test(withoutServerReads(`${server}; const k = "events.list.title"`))).toBe(true);
  });

  it("the root layout and its error / not-found / loading read only core namespaces", () => {
    const rootFiles = ["layout.js", "error.js", "not-found.js", "loading.js"]
      .map((n) => path.join(LOCALE, n))
      .filter((f) => src.has(f));
    const missing = [...reads(rootFiles)].filter((ns) => !WHOLE_CORE.includes(ns));
    expect(missing, "add these to CORE_NAMESPACES, or the keys to CORE_SUBTREES, in lib/client-messages.js").toEqual([]);
  });

  // MEH-4300: a page can hand the header a search of its own (`scopedSearch`).
  // The page's file imports it, so the walk below counts its reads as the
  // page's, but the header draws it, above the page's messages: a search for
  // «שעות» on a business page showed the raw key «opening_hours.heading».
  it("a search a page hands to the header reads only core namespaces", () => {
    const handed = [...src].flatMap(([f, text]) =>
      [...text.matchAll(/\bscopedSearch: \(.*?(?:\n {4}\},|\/>,\n)/gs)].flatMap(([block]) =>
        [...block.matchAll(/<([A-Z]\w+)/g)].map(([, name]) => {
          const spec = text.match(new RegExp(`import ${name}\\b[^;]*? from "([^"]+)"`))?.[1];
          return spec && resolveImport(f, spec);
        }),
      ),
    );
    expect(handed.map((f) => f && path.basename(f))).toEqual(["BusinessQuickFind.jsx", "OfferScopedSearch.jsx"]);
    const missing = [...reads(handed)].filter((ns) => !WHOLE_CORE.includes(ns));
    expect(missing, "add the keys to CORE_SUBTREES in lib/client-messages.js").toEqual([]);
  });

  it("the home page gets what it reads", () => {
    const home = path.join(LOCALE, "page.js");
    expect(src.get(home)).toMatch(/routeMessages\("\/"\)/);
    const have = new Set([...WHOLE_CORE, ...ROUTE_NAMESPACES["/"]]);
    const missing = [...reads([home])].filter((ns) => !have.has(ns));
    expect(missing, 'add these to ROUTE_NAMESPACES["/"]').toEqual([]);
  });

  it("every route folder gets what its files read", () => {
    const gaps = [];
    for (const dir of routeDirs) {
      const have = providedFor(dir);
      // MEH-4088: the page also has what it mounts itself; loading, error,
      // not-found and nested routes do not.
      const pageHave = new Set([...have, ...pageOwn(dir)]);
      const files = boundaryFiles(dir);
      const missing = [
        ...new Set([
          ...[...reads(files.filter((f) => !isPage(f)))].filter((ns) => !have.has(ns)),
          ...[...reads(files.filter(isPage))].filter((ns) => !pageHave.has(ns)),
        ]),
      ];
      if (missing.length) {
        const own = providedKey(dir);
        gaps.push(`${key(dir)}: ${missing.join(", ")}${own ? "" : " (the folder has no routeMessagesLayout)"}`);
      }
    }
    expect(gaps, "add them to ROUTE_NAMESPACES for that folder in lib/client-messages.js").toEqual([]);
  });

  it("every ROUTE_NAMESPACES entry is provided by its own folder, and names real, non-core namespaces", () => {
    for (const [route, list] of Object.entries(ROUTE_NAMESPACES)) {
      if (route !== "/") {
        expect(existsSync(path.join(LOCALE, route)), route).toBe(true);
        expect(providedKey(path.join(LOCALE, route)), route).toBe(route);
      }
      for (const ns of list) {
        expect(he, `${route}: ${ns}`).toHaveProperty(ns);
        expect(en, `${route}: ${ns}`).toHaveProperty(ns);
        expect(WHOLE_CORE, `${route}: ${ns} is already core`).not.toContain(ns);
        expect(NOT_CLIENT.has(ns), `${route}: ${ns} is not a client namespace`).toBe(false);
      }
    }
  });

  // MEH-4088: a page-mounted namespace sits in the per-request part only if
  // the page mounts its provider after it awaits its params; above that, it
  // would be in the static shell every card prefetch fetches again.
  it("a route's PAGE_NAMESPACES are its own, and its page mounts them after awaiting params", () => {
    expect(Object.keys(PAGE_NAMESPACES).length).toBeGreaterThan(0);
    for (const [route, list] of Object.entries(PAGE_NAMESPACES)) {
      expect(list.length, route).toBeGreaterThan(0);
      for (const ns of list) expect(ROUTE_NAMESPACES[route], `${route}: ${ns}`).toContain(ns);
      const page = ["page.js", "page.jsx"].map((n) => path.join(LOCALE, route, n)).find((f) => src.has(f));
      const text = src.get(page);
      const mounted = text.indexOf("<RouteMessagesProvider");
      expect(text, route).toMatch(new RegExp(`routePageMessages\\(\\s*"${route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s*\\)`));
      expect(mounted, `${route}: the page does not mount RouteMessagesProvider`).toBeGreaterThan(-1);
      expect(text.indexOf("await props.params"), `${route}: params are awaited before the provider`).toBeGreaterThan(-1);
      expect(text.indexOf("await props.params")).toBeLessThan(mounted);
    }
  });

  // Source text on purpose: what breaks is how the route renders (static shell
  // vs per-request), which no unit render can see.
  // Review 02/12: getMessages() without a locale in a nested layout reads
  // headers(), and the route loses its prerendered HTML (/about, /map went to
  // 0 bytes). The static-routes guard cannot see that (the route stays
  // PARTIALLY_STATIC in the manifest).
  // E2E 02/12 (nav-throttled.spec.ts): taking the locale from `await params`
  // in the folder layout suspends it outside its own loading.js on a route
  // with its own dynamic segment, and the site-wide blank loader shows. The
  // locale comes from the root param instead, and no mount reads params for it.
  it("the provider takes the locale from the root param, and no layout awaits params for it", () => {
    const factory = src.get(path.join(ROOT, "components/i18n/RouteMessagesProvider.jsx"));
    expect(factory).toMatch(/from "next\/root-params"/);
    expect(factory).toMatch(/getMessages\(\{ locale: await rootLocale\(\) \}\)/);
    expect(factory).not.toMatch(/await params/);
    const withParams = [...src]
      .filter(([f]) => f.startsWith(LOCALE + path.sep) && /\/layout\.jsx?$/.test(f))
      .filter(([, s]) => /RouteMessagesProvider/.test(s) && /await params|\(await params\)/.test(s))
      .map(([f]) => key(f));
    expect(withParams).toEqual([]);
  });

  it("core names real client namespaces", () => {
    for (const ns of CORE_NAMESPACES) {
      expect(he, ns).toHaveProperty(ns);
      expect(en, ns).toHaveProperty(ns);
      expect(NOT_CLIENT.has(ns), ns).toBe(false);
    }
  });

  it("a customer page ships no owner-only strings", () => {
    for (const route of CUSTOMER_PAGE_ROUTES) {
      const pick = route in PAGE_NAMESPACES ? routePageMessages(route) : routeMessages(route);
      const got = pick(he);
      expect(got.rescue, route).not.toHaveProperty("dashboard");
      expect(got.group_buys, route).not.toHaveProperty("dashboard");
      expect(Object.keys(got.settings), route).toEqual(["products"]);
      expect(Object.keys(got.settings.products), route).toEqual(["form"]);
      expect(got.settings.products.form.allergen_milk, route).toBeTruthy();
      expect(got.rescue.home, route).toBeTruthy();
    }
    expect(routeMessages("rescue")(he).rescue, "other routes keep the whole namespace").toEqual(he.rescue);
  });

  it("the tests' helper trims the same pages the site does", () => {
    for (const messages of [he, en]) {
      for (const route of CUSTOMER_PAGE_ROUTES) {
        const got = clientMessagesFor(route, messages);
        expect(got.rescue, route).not.toHaveProperty("dashboard");
        expect(got.group_buys, route).not.toHaveProperty("dashboard");
        expect(Object.keys(got.settings), route).toEqual(["products"]);
      }
    }
  });

  // Source text on purpose, as above: a removed key renders as its own name.
  it("nothing a customer page reaches reads what was left out", () => {
    const dirs = routeDirs.filter((d) => CUSTOMER_PAGE_ROUTES.some((r) => `${key(d)}/`.startsWith(`${r}/`)));
    const seen = reach(dirs.flatMap(boundaryFiles));
    const bad = [];
    for (const f of seen) {
      if (f.endsWith("client-messages.js")) continue;
      // A key named in a comment is not a read.
      const text = src.get(f).replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, "$1");
      for (const [ns, keys] of Object.entries(CUSTOMER_PAGE_OMITS)) {
        // Full path, or a key under a `useTranslations("<ns>")` in the same file.
        const whole = new RegExp(`useTranslations\\(\\s*["'\`]${ns}["'\`]`).test(text);
        for (const k of keys) {
          if (new RegExp(`["'\`]${ns}\\.${k}\\b`).test(text) || (whole && new RegExp(`["'\`]${k}\\.`).test(text))) {
            bad.push(`${path.relative(ROOT, f)}: ${ns}.${k}`);
          }
        }
      }
      for (const [ns, kept] of Object.entries(CUSTOMER_PAGE_KEEPS)) {
        // A whole-namespace hook reads by the key alone.
        if (new RegExp(`useTranslations\\(\\s*["'\`]${ns}["'\`]`).test(text)) {
          for (const k of Object.keys(he[ns]).filter((k) => !kept.some((p) => p === k || p.startsWith(`${k}.`)))) {
            if (new RegExp(`["'\`]${k}\\.`).test(text)) bad.push(`${path.relative(ROOT, f)}: ${ns}.${k}`);
          }
        }
        for (const [, p] of text.matchAll(new RegExp(`["'\`]${ns}\\.([A-Za-z_][A-Za-z0-9_.]*)`, "g"))) {
          if (p.split(".")[0] in he[ns] && !kept.some((k) => p === k || p.startsWith(`${k}.`))) bad.push(`${path.relative(ROOT, f)}: ${ns}.${p}`);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(100);
    expect(bad).toEqual([]);
  });

  // MEH-4467: source text on purpose, as above.
  it.each(Object.entries(ROUTE_KEEPS))("%s reads only the parts it keeps", (route, keeps) => {
    const dirs = route === "/" ? [] : routeDirs.filter((d) => `${key(d)}/`.startsWith(`${route}/`));
    const seen = reach(route === "/" ? boundaryFiles(LOCALE) : dirs.flatMap(boundaryFiles));
    const bad = [];
    for (const f of seen) {
      if (f.endsWith("client-messages.js")) continue;
      const text = src.get(f).replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, "$1");
      for (const [ns, kept] of Object.entries(keeps)) {
        const whole = new RegExp(`useTranslations\\(\\s*["'\`]${ns}["'\`]`).test(text);
        for (const k of Object.keys(he[ns]).filter((name) => !kept.includes(name))) {
          if (new RegExp(`["'\`]${ns}\\.${k}\\b`).test(text) || (whole && new RegExp(`["'\`]${k}\\b`).test(text))) {
            bad.push(`${path.relative(ROOT, f)}: ${ns}.${k}`);
          }
        }
        // A key built at run time cannot be checked here.
        if (new RegExp(`["'\`]${ns}\\.(\\$\\{|["'\`])`).test(text)) bad.push(`${path.relative(ROOT, f)}: ${ns}.<built>`);
      }
    }
    expect(seen.size).toBeGreaterThan(100);
    expect(bad).toEqual([]);
    const got = routeMessages(route)(he);
    for (const [ns, kept] of Object.entries(keeps)) expect(Object.keys(got[ns]).sort(), ns).toEqual([...kept].sort());
  });
});
