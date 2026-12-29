/**
 * MEH-4467 — every form on the site is in the nightly forms check, or says why not.
 *
 * Fails when a file under app/ or components/ draws something to fill in and is
 * in neither list of e2e/form-list.ts, or when a list names a file that is gone.
 * A file that only draws fields (no <form>, no write) may be a part of a listed
 * form: it passes when a listed file imports it, directly or through others.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { FORMS, NOT_FORMS, NOT_UPLOADS, UPLOADS } from "../e2e/form-list";

const ROOT = path.resolve(__dirname, "..");
const FIELD = /<(Input|PhoneField|SearchField|Textarea|Select|input|textarea|select|DateField|DateTimeField|PasswordField|PasswordInput|TimeOfDaySelect)\b/;
const SENDS = /<form\b|\b(api|client)\.(post|put|patch|delete)\(|method:\s*["'](POST|PUT|PATCH)/;

/** Source text without comments: a comment that names a tag draws nothing. */
const codeOf = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** Every source file that can draw a form, from frontend/. The design-system parts (ui/) are what forms are made of. */
function sourcesOnDisk() {
  const files = ["app", "components"].flatMap((dir) =>
    fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map((f) => `${dir}/${String(f).split(path.sep).join("/")}`));
  return Object.fromEntries(
    files
      .filter((f) => /\.jsx?$/.test(f) && !f.startsWith("components/ui/") && !f.includes("/dev/"))
      .map((f) => [f, codeOf(fs.readFileSync(path.join(ROOT, f), "utf8"))]),
  );
}

/** The files `file` imports, as names in `sources`. */
function importsOf(file, sources) {
  const from = [...sources[file].matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]);
  return from
    .map((name) => (name.startsWith("@/") ? name.slice(2) : name.startsWith(".") ? path.posix.join(path.posix.dirname(file), name) : ""))
    .flatMap((name) => [name, `${name}.jsx`, `${name}.js`, `${name}/index.js`, `${name}/index.jsx`])
    .filter((name) => name in sources);
}

/** What is wrong between the source and the two lists. Pure, so a control can break it. */
export function formCoverage(sources, listed, notForms) {
  const parts = new Set(listed.filter((f) => f in sources));
  for (const file of parts) for (const next of importsOf(file, sources)) parts.add(next);
  const known = new Set([...listed, ...Object.keys(notForms)]);
  return {
    missing: Object.keys(sources).filter((f) => FIELD.test(sources[f]) && !known.has(f) && (SENDS.test(sources[f]) || !parts.has(f))).sort(),
    gone: [...known].filter((f) => !(f in sources)),
    both: Object.keys(notForms).filter((f) => listed.includes(f)),
    noReason: Object.keys(notForms).filter((f) => notForms[f].trim().length < 15),
  };
}

/** A file field of its own, or the shared one. */
const TAKES_FILE = /type="file"|<(PhotoField|FilePick)\b/;

/** A place that takes a file, as formCoverage: in one of the lists, and both lists hold only such places. */
export function fileCoverage(sources, listed, notListed) {
  const takes = Object.keys(sources).filter((f) => TAKES_FILE.test(sources[f]));
  const known = [...listed, ...Object.keys(notListed)];
  return {
    missing: takes.filter((f) => !known.includes(f)).sort(),
    gone: known.filter((f) => !takes.includes(f)),
  };
}

const CLEAN = { missing: [], gone: [], both: [], noReason: [] };

describe("control: each fault is seen", () => {
  const sources = {
    "components/A.jsx": 'import P from "./P"; <form><Input /></form>',
    "components/P.jsx": "<Select />",
    "components/Search.jsx": "<input type=search />",
  };
  const left = { "components/Search.jsx": "a search field, it saves nothing" };
  const check = (more, listed = ["components/A.jsx"], notForms = left) => formCoverage({ ...sources, ...more }, listed, notForms);

  it("agreeing lists are clean, a part of a listed form included", () => expect(check({})).toEqual(CLEAN));
  it("a new form", () => expect(check({ "app/New.jsx": "<form><Input /></form>" }).missing).toEqual(["app/New.jsx"]));
  it("a new form drawn inside a listed one", () =>
    expect(check({ "components/P.jsx": "<Input />; api.post(url)" }).missing).toEqual(["components/P.jsx"]));
  it("fields that no listed form draws", () => expect(check({ "app/Lone.jsx": "<Textarea />" }).missing).toEqual(["app/Lone.jsx"]));
  it("a listed form that was removed", () => expect(check({}, ["components/A.jsx", "app/Old.jsx"]).gone).toEqual(["app/Old.jsx"]));
  it("a file in both lists", () => expect(check({}, ["components/A.jsx", "components/Search.jsx"]).both).toEqual(["components/Search.jsx"]));
  it("a file left out with no reason", () => expect(check({}, undefined, { "components/Search.jsx": "later" }).noReason).toEqual(["components/Search.jsx"]));
});

describe("control: a place that takes a file", () => {
  const sources = { "components/Photo.jsx": '<input type="file" />', "components/Ai.jsx": '<input type="file" />', "components/B.jsx": "<p />" };
  it("listed is clean", () =>
    expect(fileCoverage(sources, ["components/Photo.jsx"], { "components/Ai.jsx": "why" })).toEqual({ missing: [], gone: [] }));
  it("a new one is seen", () => expect(fileCoverage(sources, ["components/Photo.jsx"], {}).missing).toEqual(["components/Ai.jsx"]));
  it("the shared photo field counts", () =>
    expect(fileCoverage({ "components/F.jsx": "<PhotoField onFile={f} />" }, [], {}).missing).toEqual(["components/F.jsx"]));
  it("the shared file button counts as one", () =>
    expect(fileCoverage({ "components/F.jsx": "<FilePick onPick={f} />" }, [], {}).missing).toEqual(["components/F.jsx"]));
  it("one that takes no file any more is seen", () =>
    expect(fileCoverage(sources, ["components/Photo.jsx", "components/B.jsx"], { "components/Ai.jsx": "why" }).gone).toEqual(["components/B.jsx"]));
});

describe("the real forms", () => {
  const sources = sourcesOnDisk();

  it("finds the forms (an empty walk would pass everything)", () => {
    expect(Object.values(sources).filter((text) => /<form\b/.test(text)).length).toBeGreaterThan(40);
  });

  it("is in the nightly forms check, or says why not: e2e/form-list.ts", () => {
    expect(formCoverage(sources, FORMS.map((f) => f.file), NOT_FORMS)).toEqual(CLEAN);
  });

  it("every photo and file field is tried with a wrong file and a failing server, or says why not", () => {
    expect(fileCoverage(sources, UPLOADS.map((f) => f.file), NOT_UPLOADS)).toEqual({ missing: [], gone: [] });
  });
});
