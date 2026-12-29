#!/usr/bin/env node
// Module:   screens
// Purpose:  One shared set of page pictures, so a thread does not shoot a page
//           that already has a current picture, and a model reads only pictures
//           that look different (Sapir 24/12/2026: 415 pictures were taken in the
//           evening when one screen had changed since the morning).
// Usage:    node scripts/qa/screens.mjs check [--routes /a,/b] [--viewer guest] [--data "live content"]
//               before a capture: which pages have a current picture (and where
//               it is), and which need a new one and why. Exit 0 always.
//           node scripts/qa/screens.mjs save <folder>
//               after a capture: <folder>/index.tsv lists what was shot. Each
//               picture is compared with the last one of the same page, width,
//               viewer, data and state. Only new and different ones are copied;
//               they are the ones to open. discovery-sweep.mjs calls this itself.
// Store:    $SCREENS_DIR, default /mnt/project-files/screens/<date>-<commit>-<time>/.
//           A folder is written once and never changed, because the rows of
//           docs/checks point into it. index.tsv: COLUMNS below. A page that looks
//           the same gets a row whose file points at the older picture (../…).
// Current:  the picture's commit is known, no change since reaches the page
//           (imports, texts, styles: the graph of scripts/ci/e2e-select-specs.mjs),
//           it is younger than MAX_DAYS, and its note does not start with «retake».
//           Signed-in pictures are of the demo accounts only.
// Does NOT: see a change inside a map or an area marked data-screens-ignore;
//           say a page was checked (docs/checks/rows does), open a page, or
//           follow a backend change: it names one, and the reader decides.
import { execFileSync } from "node:child_process";
import { closeSync, copyFileSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GLOBAL_FILES, changedKeys, closure, keyHit, keyLiterals, reverseGraph, routeSegments, sourceFiles } from "../ci/e2e-select-specs.mjs";
import { changedRows } from "../ci/screen-states.mjs";
import { routeRegExp, routesFromTable } from "./sweep-coverage.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const COLUMNS = ["route", "width", "viewer", "data", "commit", "taken", "file", "state", "ignore", "note"];
const WIDTHS = ["390", "1280"];
/** Businesses edit the real site all day; the demo data moves only with the seeds. */
const MAX_DAYS = { "local demo": 30, other: 3 };
const NOISE = 8;
const ENTRY = /^frontend\/app\/.*\/(page|layout|template|loading|error|not-found)\.(jsx?|tsx?)$/;
const TEST = /(^|\/)__tests__\/|\.(test|spec)\.|\.md$/;
/** Never drawn on a page: tooling, types, and what answers a request without a screen. */
const NOT_DRAWN = /^frontend\/(e2e|scripts|messages|types|eslint-rules|qa-artifacts)\/|^frontend\/[^/]+$|\.(d\.ts|stories\.[jt]sx?)$|^frontend\/app\/(.*\/)?(route|sitemap|robots|manifest|opengraph-image|twitter-image)\.[jt]sx?$/;
const SEED = /^backend\/scripts\/_?seed/;

export const storeDir = () => process.env.SCREENS_DIR || "/mnt/project-files/screens";

// ── the index ─────────────────────────────────────────────────────────────

export function parseIndex(text) {
  const [head, ...lines] = text.split("\n").filter((l) => l.trim());
  const cols = (head || "").split("\t");
  return lines.map((l) => {
    const cells = l.split("\t");
    return Object.fromEntries(COLUMNS.map((c) => [c, cells[cols.indexOf(c)] ?? ""]));
  });
}

export const formatIndex = (rows) => [COLUMNS, ...rows.map((r) => COLUMNS.map((c) => String(r[c] ?? "").replace(/[\t\n]/g, " ")))].map((r) => r.join("\t")).join("\n") + "\n";

/**
 * The file looks like a whole JPEG or PNG: right first bytes and right last ones.
 * A cheap look at the ends only; the sweep also draws a file before it relies on it.
 */
export function isPicture(file) {
  let fd;
  try {
    fd = openSync(file, "r");
    const size = fstatSync(fd).size;
    if (size < 16) return false;
    const [head, tail] = [Buffer.alloc(8), Buffer.alloc(8)];
    readSync(fd, head, 0, 8, 0);
    readSync(fd, tail, 0, 8, size - 8);
    const [first, last] = [head.toString("hex"), tail.toString("hex")];
    return (first.startsWith("ffd8ff") && last.endsWith("ffd9")) || (first === "89504e470d0a1a0a" && last === "49454e44ae426082");
  } catch {
    return false; // no such file
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Every row of every folder whose picture is a whole file, oldest first. */
export function readStore(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((d) => existsSync(join(dir, d, "index.tsv")))
    .flatMap((d) => parseIndex(readFileSync(join(dir, d, "index.tsv"), "utf8")).map((r) => ({ ...r, abs: join(dir, d, r.file) })))
    .filter((r) => r.route.startsWith("/") && r.file && isPicture(r.abs))
    .sort((a, b) => a.taken.localeCompare(b.taken));
}

/** The route pattern an address belongs to: itself, or the one with fewest parameters. */
export function patternOf(path, routes) {
  if (/^\/en(\/|$)/.test(path)) return null; // the English page is another picture
  if (routes.includes(path)) return path;
  const depth = (r) => (r.match(/\[/g) || []).length;
  return routes.filter((r) => r.includes("[") && routeRegExp(r).test(path)).sort((a, b) => depth(a) - depth(b))[0] ?? null;
}

// ── what changed since a commit ───────────────────────────────────────────

const git = (repo, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });

/** Returns since(commit) → { known, reason(route), backend[] }, one graph for all commits. */
export function changeReader(repo) {
  const files = sourceFiles(repo);
  const rev = reverseGraph(repo, files);
  const lits = new Map(files.map((f) => [f, keyLiterals(readFileSync(join(repo, f), "utf8"))]));
  const pages = files.filter((f) => /^frontend\/app\/\[locale\]\/(.*\/)?page\.(jsx?|tsx?)$/.test(f))
    .map((f) => ({ dir: posix.dirname(f), route: "/" + routeSegments(posix.dirname(f)).slice(1).join("/") }));
  const memo = new Map();
  const read = (commit) => {
    let changed;
    try {
      git(repo, "cat-file", "-e", `${commit}^{commit}`);
      const untracked = git(repo, "ls-files", "--others", "--exclude-standard", "frontend");
      changed = (git(repo, "diff", "--name-only", commit) + untracked).split("\n").filter((f) => f && !TEST.test(f));
    } catch {
      return { known: false, reason: () => "its commit is not in this checkout (git fetch --unshallow)", backend: [] };
    }
    let all = null;
    const why = new Map();
    const hit = (start, label) => {
      let reached = false;
      for (const f of closure(start, rev)) {
        if (/^frontend\/app\//.test(f) && (ENTRY.test(f) || NOT_DRAWN.test(f))) reached = true;
        if (GLOBAL_FILES.some((re) => re.test(f))) all ??= label;
        if (!ENTRY.test(f)) continue;
        const dir = posix.dirname(f);
        const own = /\/page\.[jt]sx?$/.test(f);
        for (const p of pages) if (p.dir === dir || (!own && p.dir.startsWith(dir + "/"))) if (!why.has(p.route)) why.set(p.route, label);
      }
      // The graph sees imports only. A font, a build loader or the texts' own
      // loader (i18n/request.js) is read by path and can change every page. A
      // component nobody imports is on no page.
      if (!reached && !/\.[jt]sx$/.test(start)) all ??= `${label} (no import leads to it, so any page may use it)`;
    };
    for (const f of changed.filter((x) => x.startsWith("frontend/") && (!NOT_DRAWN.test(x) || GLOBAL_FILES.some((re) => re.test(x)) && !x.startsWith("frontend/e2e/") && !x.startsWith("frontend/playwright")))) hit(f, f);
    if (changed.includes("frontend/messages/he.json")) {
      const keys = changedKeys(git(repo, "show", `${commit}:frontend/messages/he.json`), readFileSync(join(repo, "frontend/messages/he.json"), "utf8"));
      for (const f of files) {
        const key = keys.find((k) => keyHit(k, lits.get(f)));
        if (key) hit(f, `text ${key}`);
      }
    }
    return {
      known: true,
      reason: (route) => all ?? why.get(route) ?? null,
      seeds: changed.find((f) => SEED.test(f)) ?? null,
      backend: changed.filter((f) => f.startsWith("backend/app/")),
    };
  };
  return (commit) => {
    if (!memo.has(commit)) memo.set(commit, read(commit));
    return memo.get(commit);
  };
}

/** Why a picture cannot stand for the page today, or null when it can. */
export function staleReason(row, pattern, since, now = new Date()) {
  if (/^retake/i.test(row.note)) return `marked: ${row.note}`;
  const days = (now - new Date(row.taken)) / 86400e3;
  const max = MAX_DAYS[row.data] ?? MAX_DAYS.other;
  if (!(days <= max)) return `older than ${max} days`;
  const s = since(row.commit);
  const code = s.reason(pattern);
  if (code) return s.known ? `changed: ${code}` : code;
  if (row.data === "local demo" && s.seeds) return `demo data changed: ${s.seeds}`;
  return null;
}

/** One line per page and width: the current picture, or why a new one is needed. */
export function plan({ routes, rows, since, viewer, data, now }) {
  const out = [];
  for (const route of routes) {
    for (const width of WIDTHS) {
      const all = rows.filter((r) => patternOf(r.route, routes.all ?? routes) === route && r.width === width && !r.state && (!data || r.data === data));
      // Not told whose view: the guest's, or for a page behind login the picture there is.
      const who = viewer ?? (all.some((r) => r.viewer === "guest") ? "guest" : null);
      const mine = all.filter((r) => !who || r.viewer === who);
      let reason = "no picture";
      let current = null;
      for (const r of [...mine].reverse()) {
        const why = staleReason(r, route, since, now);
        if (!why) {
          current = r;
          break;
        }
        if (reason === "no picture") reason = why;
      }
      out.push({ route, width, current, reason: current ? null : reason });
    }
  }
  return out;
}

// ── saving a capture ──────────────────────────────────────────────────────

const same = (a, b) => ["route", "width", "viewer", "data", "state"].every((k) => a[k] === b[k]);

/** Runs in a blank page. The new picture goes through the same JPEG step as the old one, so equal screens stay equal. */
async function compareInPage({ next, old, ignore, noise }) {
  const load = async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    [c.width, c.height] = [img.width, img.height];
    c.getContext("2d", { willReadFrequently: true }).drawImage(img, 0, 0);
    return c;
  };
  let cut = await load(next);
  let jpeg = null;
  if (!next.startsWith("data:image/jpeg")) {
    jpeg = cut.toDataURL("image/jpeg", 0.8);
    cut = await load(jpeg);
  }
  const bytes = jpeg?.split(",")[1] ?? null;
  if (!old) return { result: "new", jpeg: bytes };
  const before = await load(old);
  if (cut.width !== before.width) return { result: "different", jpeg: bytes };
  const data = (c) => {
    const g = c.getContext("2d");
    for (const [x, y, w, h] of ignore) g.fillRect(x, y, w, h);
    return { w: c.width, h: c.height, d: g.getImageData(0, 0, c.width, c.height).data };
  };
  const rows = window.changedRows(data(cut), data(before), noise);
  return rows ? { result: "different", jpeg: bytes, ...rows } : { result: "same" };
}

const mime = (f) => (extname(f) === ".png" ? "image/png" : "image/jpeg");
const dataUrl = (f) => `data:${mime(f)};base64,${readFileSync(f).toString("base64")}`;
const boxes = (s) => (s ? s.split(";").map((b) => b.split(",").map(Number)) : []);

/**
 * Only staging code goes into the shared set. A picture of a branch would become
 * «the last picture» of its page for every other thread.
 */
export function refuseBranch(repo, commit) {
  try {
    git(repo, "merge-base", "--is-ancestor", commit, "origin/staging");
    return null;
  } catch {
    return `${commit} is not on origin/staging as this checkout knows it (git fetch origin staging): only pictures of staging code go into the shared set`;
  }
}

/** A branch name moves; the row must keep the commit it meant. */
export function resolveCommit(name, repo = ROOT) {
  try {
    return git(repo, "rev-parse", "--short=9", "--verify", `${name}^{commit}`).trim();
  } catch {
    return name;
  }
}

/**
 * Copies what is new or looks different into a fresh folder of the store.
 * Returns the rows with `result`. `reshoot(row)` returns the path of a second
 * picture of the same screen: a difference counts only if it is there twice
 * (chromatic.com/docs/flake-filter), and two shots that differ from each other
 * are marked unstable.
 */
export async function save(from, { store = storeDir(), now = new Date(), reshoot = null } = {}) {
  const shot = parseIndex(readFileSync(join(from, "index.tsv"), "utf8")).filter((r) => r.route.startsWith("/") && existsSync(join(from, r.file)));
  if (!shot.length) throw new Error(`${from}/index.tsv names no picture that exists`);
  for (const r of shot) r.commit = resolveCommit(r.commit);
  const bad = shot.find((r) => !r.commit || !r.data || !r.viewer || !(new Date(r.taken) > 0));
  if (bad) throw new Error(`index.tsv: ${bad.route} ${bad.width} needs viewer, data, commit and taken`);
  const stamp = now.toISOString();
  const dir = join(store, `${stamp.slice(0, 10)}-${shot[0].commit.slice(0, 9)}-${stamp.slice(11, 19).replace(/:/g, "")}`);
  const known = readStore(store);
  mkdirSync(store, { recursive: true });
  mkdirSync(dir); // fails if it exists: a folder is written once
  const { chromium } = loadPlaywright();
  const browser = await launchChromium(chromium);
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: `window.changedRows = ${changedRows}` });
    for (const [i, r] of shot.entries()) {
      const src = join(from, r.file);
      const old = known.filter((k) => same(k, r)).at(-1);
      const compare = (next, before) =>
        page
          .evaluate(compareInPage, { next, old: before, ignore: boxes(r.ignore), noise: NOISE })
          // A picture too tall for a canvas is kept and read, never called the same.
          .catch(() => ({ result: before ? "different" : "new" }));
      const got = await compare(dataUrl(src), old ? dataUrl(old.abs) : null);
      const again = got.result === "different" && reshoot ? await reshoot(r) : null;
      if (again) {
        if ((await compare(dataUrl(again), dataUrl(old.abs))).result === "same") got.result = "same";
        else r.unstable = (await compare(dataUrl(again), got.jpeg ? `data:image/jpeg;base64,${got.jpeg}` : dataUrl(src))).result === "different";
      }
      r.result = got.result;
      if (got.result === "same") {
        r.file = relative(dir, old.abs);
        continue;
      }
      // The number keeps two names apart that differ only in Hebrew letters.
      const base = `${i + 1}-` + r.file.replace(/\.[a-z]+$/i, "").replace(/[^\w.-]+/g, "_");
      r.file = base + (got.jpeg ? ".jpg" : extname(src));
      if (got.jpeg) writeFileSync(join(dir, r.file), Buffer.from(got.jpeg, "base64"));
      else copyFileSync(src, join(dir, r.file));
      if (got.top !== undefined) r.where = `rows ${got.top}-${got.bottom}`;
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(dir, "index.tsv"), formatIndex(shot));
  return { dir, rows: shot };
}

/** The browser this Playwright wants, or the one a cloud thread has when versions differ. */
export const launchChromium = (chromium, opts = {}) => chromium.launch(opts).catch(() => chromium.launch({ ...opts, executablePath: "/opt/pw-browsers/chromium" }));

function loadPlaywright() {
  for (const at of [join(ROOT, "frontend/package.json"), import.meta.url]) {
    try {
      return createRequire(at)("playwright");
    } catch {
      /* the next place */
    }
  }
  return createRequire(join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "x.js"))("playwright");
}

export function reportSave({ dir, rows }) {
  const of = (k) => rows.filter((r) => r.result === k);
  const line = (r) => `  ${r.result}  ${r.route} ${r.width} ${r.viewer}${r.state ? ` «${r.state}»` : ""}${r.where ? ` (${r.where})` : ""}${r.unstable ? " (unstable: two shots in a row differ, so this may not be a change; mark the moving part data-screens-ignore)" : ""}  ${join(dir, r.file)}`;
  return [`saved to ${dir}: ${of("same").length} look the same (do not open them), ${of("different").length} different, ${of("new").length} new.${of("same").length < rows.length ? " Open these:" : ""}`, ...rows.filter((r) => r.result !== "same").map(line)].join("\n");
}

/** The server files that changed after the current pictures were taken, or null. */
export function serverNote(lines, since) {
  const files = [...new Set(lines.filter((l) => l.current).flatMap((l) => since(l.current.commit).backend))];
  return files.length ? `NOTE  ${files.length} server file(s) changed since; a page that shows their data needs a new picture: ${files.slice(0, 8).join(", ")}${files.length > 8 ? ", …" : ""}` : null;
}

// ── command line ──────────────────────────────────────────────────────────

async function main([cmd, ...rest]) {
  const opt = (k) => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : undefined);
  if (cmd === "save" && rest[0]) {
    const from = resolve(rest[0]);
    for (const commit of new Set(parseIndex(readFileSync(join(from, "index.tsv"), "utf8")).map((r) => r.commit))) {
      const no = refuseBranch(ROOT, commit);
      if (no) throw new Error(no);
    }
    return console.log(reportSave(await save(from)));
  }
  if (cmd !== "check") {
    console.error("usage: screens.mjs check [--routes /a,/b] [--viewer v] [--data d] | save <folder>");
    process.exit(2);
  }
  const all = routesFromTable(readFileSync(join(ROOT, "docs/FEATURES.md"), "utf8"));
  const asked = opt("--routes")?.split(",").map((s) => s.trim()).filter(Boolean);
  const unknown = asked?.filter((r) => !patternOf(r, all)) ?? [];
  const routes = asked ? [...new Set(asked.map((r) => patternOf(r, all)).filter(Boolean))] : [...all];
  routes.all = all;
  const since = changeReader(ROOT);
  const rows = readStore(storeDir());
  const lines = plan({ routes, rows, since, viewer: opt("--viewer"), data: opt("--data") });
  const ok = lines.filter((l) => l.current);
  console.log(`${ok.length} of ${lines.length} pictures are current (${routes.length} pages at ${WIDTHS.join(" and ")}). Capture only the CAPTURE lines.`);
  for (const l of lines) {
    if (l.current) console.log(`CURRENT  ${l.route} ${l.width}${l.current.route === l.route ? "" : ` (shot at ${l.current.route})`}  ${l.current.viewer}, ${l.current.data}, ${l.current.taken}  ${l.current.abs}`);
    else console.log(`CAPTURE  ${l.route} ${l.width}  ${l.reason}`);
  }
  for (const r of unknown) console.log(`UNKNOWN  ${r}: no such page in docs/FEATURES.md`);
  if (!opt("--data")) console.log("Pictures of the demo data and of the real content both count; --data \"live content\" or --data \"local demo\" picks one.");
  const note = serverNote(ok, since);
  if (note) console.log(note);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
