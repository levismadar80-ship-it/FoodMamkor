import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";

// MEH-2426: at 375 the admin tables either clipped their actions column behind
// `overflow-hidden` (/admin/experiences — approve/reject at x < 0, no way to
// reach them) or pushed it behind a sideways scroll. The fix is one shared
// rule in globals.css that turns each row into a card below lg (md until 29/12/2026).
//
// MEH-3531: that rule is now the DEFAULT for every <table> under the admin
// shell (`[data-admin-root]` on AdminLayoutClient's root), so a new admin
// table needs no class and there is no per-file list to keep. A table opts
// out with `.table-keep` (AdminProducersTable, MEH-2070: it drops four triage
// columns on mobile and keeps a 3-column table). What stays here is what the
// CSS cannot do: every column has a label for its card line, and no wrapper
// clips a table.

const ADMIN_DIR = path.join(__dirname, "..", "app", "[locale]", "admin");
const FRONTEND = path.join(__dirname, "..");
// Admin-only components render inside the shell too, so their tables stack.
const ADMIN_COMPONENTS = path.join(FRONTEND, "components", "admin");
// The only file allowed to opt out. A new opt-out is a decision, not a class.
const KEEP_ALLOWED = ["app/[locale]/admin/producers/AdminProducersTable.jsx"];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full);
    return /\.(js|jsx)$/.test(e.name) ? [full] : [];
  });
}

// Comments are stripped before the <table test, so a comment that names a
// table does not make a file a table file.
const stripComments = (src) =>
  src
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
const files = [...walk(ADMIN_DIR), ...walk(ADMIN_COMPONENTS)]
  .map((f) => ({ rel: path.relative(FRONTEND, f).split(path.sep).join("/"), src: fs.readFileSync(f, "utf8") }))
  .filter((f) => /<(?:table|DataTable)\b/.test(stripComments(f.src)));

const count = (src, re) => (src.match(re) || []).length;

// ui/DataTable gets its column names as an array: a literal one, `[…].map(…)`,
// or a `const cols = […]` in the same file. Anything else cannot be counted, so
// it throws instead of passing as a table with no columns.
function dataTableColumns(src) {
  const found = [];
  const lists = new Map();
  const visit = (node) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "VariableDeclarator" && node.init?.type === "ArrayExpression") {
      lists.set(node.id.name, node.init);
    }
    if (node.type === "JSXOpeningElement" && node.name.name === "DataTable") {
      found.push(node.attributes.find((a) => a.name?.name === "columns")?.value?.expression);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") visit(value);
    }
  };
  visit(parse(src, { sourceType: "module", plugins: ["jsx"] }).program);
  return found.map((expr) => {
    let list = expr;
    if (list?.type === "CallExpression" && list.callee.property?.name === "map") list = list.callee.object;
    if (list?.type === "Identifier") list = lists.get(list.name);
    if (list?.type !== "ArrayExpression") throw new Error("ui/DataTable columns must be an array this file spells out");
    return list.elements;
  });
}

// On a phone the headings of a stacked table are hidden by clipping, so a
// control in one takes the keyboard where nobody sees it (MEH-4467, the help
// button of /admin/experiences). A heading is words only.
const headingsWithMarkup = (src) =>
  dataTableColumns(src).flat().filter((node) => /"type":"JSX(?:Element|Fragment)"/.test(JSON.stringify(node))).length;

// Every <th> except one identity column (the row's title, which heads the
// card) needs a labelled or actions cell. Counted per file, so one labelled
// cell can no longer stand in for a whole table.
function unlabelledColumns(src) {
  const shared = dataTableColumns(src);
  const headers = count(src, /<th\b/g) + shared.reduce((sum, list) => sum + list.length, 0);
  const tables = count(src, /<table\b/g) + shared.length;
  const covered = count(src, /data-label=/g) + count(src, /data-cell="actions"/g);
  return Math.max(0, headers - tables - covered);
}

// The other way round: a cell whose name is not among the headings has none
// above it, and every heading after it stands over the wrong column (MEH-4467:
// the status of /admin/experiences read as Claude's opinion). Seen only on a
// computer; on a phone the cell carries its own name.
function cellsWithoutHeading(src) {
  const lists = dataTableColumns(src);
  if (lists.length === 0) return [];
  // The last part of a message key: a page may build the keys (`columns.${name}`).
  const texts = (value) => [...value.matchAll(/["'`]([^"'`]+)["'`]/g)].map((m) => m[1].split(".").at(-1));
  const headings = new Set(lists.flat().flatMap((node) => (node ? texts(src.slice(node.start, node.end)) : [])));
  return [...src.matchAll(/data-label=(\{[^}]*\}|"[^"]*")/g)]
    .map((m) => texts(m[1]))
    .filter((names) => names.length > 0 && !names.some((name) => headings.has(name)))
    .map((names) => names.join(" "));
}

// An `overflow-hidden` className that reaches a <table> without an
// `overflow-x-auto` element in between is the experiences bug: whatever
// overflows is clipped with no way to scroll to it. Comments are ignored —
// only className strings count.
function clippingWrappers(src) {
  const hits = [];
  const re = /className=(?:"[^"]*|\{`[^`]*)\boverflow-hidden\b/g;
  let m;
  while ((m = re.exec(src))) {
    const rest = src.slice(m.index);
    const tableAt = rest.search(/<table\b/);
    if (tableAt === -1) continue;
    const between = rest.slice(0, tableAt);
    if (!/className=(?:"[^"]*|\{`[^`]*)\boverflow-x-auto\b/.test(between.slice(m[0].length))) {
      hits.push(src.slice(0, m.index).split("\n").length);
    }
  }
  return hits;
}

describe("guard self-test (MEH-1619 — the checks must be able to fail)", () => {
  // Verbatim shape of the pre-MEH-2426 /admin/experiences wrapper.
  const OLD_EXPERIENCES = `
        <div className="bg-surface border border-border rounded-[16px] overflow-hidden">
          <table className="w-full text-sm">
            <thead><tr><th>t</th><th>h</th><th>d</th><th>c</th><th>ai</th><th>a</th></tr></thead>
            <tbody><tr><td>x</td><td data-label="h">y</td></tr></tbody>
          </table>
        </div>`;

  it("flags the old experiences wrapper and its unlabelled columns", () => {
    expect(clippingWrappers(OLD_EXPERIENCES)).toHaveLength(1);
    expect(unlabelledColumns(OLD_EXPERIENCES)).toBe(4);
  });

  it("counts the columns of a shared table, in the three ways a page writes them", () => {
    const page = (columns) => `const cols = ["a", "b", "c"];
      const T = () => <DataTable columns={${columns}}><tbody><tr><td>x</td><td data-label="b">y</td></tr></tbody></DataTable>;`;
    expect(unlabelledColumns(page('["a", "b", on && "c"]'))).toBe(1);
    expect(unlabelledColumns(page('["a", "b", "c", "d"].map((c) => t(c))'))).toBe(2);
    expect(unlabelledColumns(page("cols.map((c) => t(c))"))).toBe(1);
    expect(() => unlabelledColumns(page("columnsFor(tab)"))).toThrow(/spells out/);
  });

  it("finds a cell that no heading names", () => {
    const page = (columns) =>
      `const T = () => <DataTable columns={${columns}}><tbody><tr><td>x</td><td data-label={t("status")}>y</td><td data-label="City">z</td></tr></tbody></DataTable>;`;
    expect(cellsWithoutHeading(page('[t("title"), "City"]'))).toEqual(["status"]);
    expect(cellsWithoutHeading(page('[t("title"), on && t("status"), "City"]'))).toEqual([]);
  });

  it("finds a control in a column heading, also behind a condition", () => {
    const page = (cell) => `const T = () => <DataTable columns={["a", ${cell}]}><tbody /></DataTable>;`;
    expect(headingsWithMarkup(page("<span>b<InfoTooltip /></span>"))).toBe(1);
    expect(headingsWithMarkup(page("on && <button>b</button>"))).toBe(1);
    expect(headingsWithMarkup(page('t("b")'))).toBe(0);
  });

  it("passes a clipped-corner card whose table scrolls inside it (real file: AdminProducersTable.jsx)", () => {
    const real = fs.readFileSync(path.join(ADMIN_DIR, "producers", "AdminProducersTable.jsx"), "utf8");
    expect(real).toMatch(/overflow-hidden/);
    expect(clippingWrappers(real)).toEqual([]);
  });
});

describe("admin tables stack on a phone (MEH-2426)", () => {
  it("the scan found the admin tables at all (a dead glob would pass every check below)", () => {
    // Fourteen files carry a table today; the floor only has to prove the walk reached them.
    expect(files.length).toBeGreaterThanOrEqual(13);
    expect(files.map((f) => f.rel)).toContain("app/[locale]/admin/experiences/page.js");
    expect(files.map((f) => f.rel)).toContain("components/admin/AdminLiquidity.jsx");
  });

  it.each(files.map((f) => [f.rel, f.src]))("%s: a column heading is words only", (_rel, src) => {
    expect(headingsWithMarkup(src)).toBe(0);
  });

  it.each(files.map((f) => [f.rel, f.src]))("%s: every named cell has its heading", (_rel, src) => {
    expect(cellsWithoutHeading(src)).toEqual([]);
  });

  // The row turns into a card at lg; a cell that still switches at md would
  // draw half a table inside a card on a tablet.
  it.each(files.map((f) => [f.rel, f.src]))("%s: its cells switch at lg, with the row", (_rel, src) => {
    // Everything drawn inside the table, plus a file-level row constant. A tap
    // height (`md:min-h-8`) is about the pointer, not the layout.
    const tables = [...src.matchAll(/<(DataTable|table)\b[\s\S]*?<\/\1>|^(?:export )?const [A-Z_]+ = "[^"]*"/gm)].map((m) => m[0]);
    const atMd = tables.flatMap((x) => x.match(/(?:max-)?\bmd:(?!min-[hw]-)[\w[\]().:-]+/g) ?? []);
    expect(atMd).toEqual([]);
  });

  it("the shared rule exists in globals.css, scoped below lg, and is the admin default", () => {
    const css = fs.readFileSync(path.join(FRONTEND, "app", "globals.css"), "utf8");
    const SEL = ':is(.table-stack, :where([data-admin-root] table):not(.table-keep, [role="grid"]))';
    const esc = SEL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    expect(css).toMatch(new RegExp(`@media \\(max-width: 1023\\.98px\\)\\s*\\{(?:(?!@media)[\\s\\S])*?${esc} tr`));
    expect(css).toMatch(new RegExp(`${esc} td\\[data-label\\]::before\\s*\\{[^}]*content:\\s*attr\\(data-label\\)`));
    // The compact variant must keep its own class: a selector that rewrote it
    // to the :is() above would be invalid CSS and drop silently.
    expect(css).toMatch(/\n  \.table-stack--compact tr \{/);
  });

  it("the admin shell's root carries the marker the default hangs on", () => {
    const shell = fs.readFileSync(path.join(ADMIN_DIR, "AdminLayoutClient.jsx"), "utf8");
    expect(shell).toMatch(/<div\b[^>]*\bdata-admin-root\b/);
  });

  it("only the allowed file opts out with .table-keep", () => {
    // Any mention outside a comment: `<DataTable className="table-keep">` opts out too.
    const keepers = files.filter((f) => /\btable-keep\b/.test(stripComments(f.src))).map((f) => f.rel);
    expect(keepers, "a new opt-out is a decision; a KEEP_ALLOWED file that no longer opts out is stale: delete it").toEqual(KEEP_ALLOWED);
  });

  for (const { rel, src } of files) {
    it(`${rel}: no overflow-hidden wrapper clips a table`, () => {
      expect(clippingWrappers(src)).toEqual([]);
    });
    // A file whose tables all opt out with `.table-keep` keeps its own phone layout.
    // Asked by file name, not by its <table> tags: a file with only a
    // <DataTable> has none, and "every tag of none" is true, which skipped it.
    if (KEEP_ALLOWED.includes(rel)) continue;
    it(`${rel}: every column but the row's title has a labelled cell`, () => {
      expect(unlabelledColumns(src)).toBe(0);
    });
  }
});
