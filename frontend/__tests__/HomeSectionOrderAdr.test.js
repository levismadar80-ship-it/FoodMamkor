import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";

// ADR-046 (Sapir 12/12): the home page's section order is a decision with a
// written reason per section, and this test keeps the code and the decision
// together. Release train 11 moved the trust line and the location buttons
// without approval and every check stayed green, because nothing knew the
// order was deliberate (commit 74606339e).
//
// The ADR's table is the one source: its «In code» column lists, row by row,
// the components HomeClient renders for that section. This test
//   1. reads that column in order (backticked names; `Parent>Child` is a
//      section drawn inside another component),
//   2. reads the components HomeClient's page actually renders, in source
//      order, from the JSX (not a second hand-kept list), and
//   3. fails when the orders differ, when HomeClient renders a component the
//      ADR does not list, or when a `Parent>Child` child is no longer in the
//      parent's file.
// So moving or adding a section starts with editing the ADR.
//
// Not covered, on purpose: the header and footer (site layout, «site layout»
// rows carry no names), and order INSIDE HomeProducersGrid beyond the nested
// child being there (that file has its own tests).

const FRONTEND = path.join(__dirname, "..");
const ADR_PATH = path.join(FRONTEND, "..", "docs", "decisions", "ADR-046-home-section-order.md");
const CLIENT_PATH = path.join(FRONTEND, "app", "[locale]", "home", "HomeClient.jsx");
const HOME_DIR = path.join(FRONTEND, "app", "[locale]", "home");

/**
 * The «In code» column of the ADR's section table, and the «Not sections» line.
 * @param {string} md
 */
function readAdr(md) {
  const lines = md.split("\n");
  const header = lines.findIndex((l) => /^\|\s*#\s*\|/.test(l) && /In code/.test(l));
  if (header < 0) throw new Error("ADR-046: no section table with an \"In code\" column");
  const cols = lines[header].split("|").map((c) => c.trim());
  const codeCol = cols.indexOf("In code");
  /** @type {{ row: string, names: string[] }[]} */
  const rows = [];
  for (let i = header + 2; i < lines.length && lines[i].startsWith("|"); i++) {
    const cells = lines[i].split("|").map((c) => c.trim());
    const names = [...cells[codeCol].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    rows.push({ row: cells[1], names });
  }
  const notLine = lines.find((l) => /^Not sections/.test(l)) || "";
  const notSections = [...notLine.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  return { rows, notSections };
}

/** The ordered, de-duplicated top-level names the ADR expects in HomeClient. */
function expectedOrder(rows) {
  const out = [];
  for (const { names } of rows) {
    for (const n of names) {
      const top = n.split(">")[0];
      if (!out.includes(top)) out.push(top);
    }
  }
  return out;
}

/**
 * The components HomeClient's default export renders, in source order: a
 * depth-first walk of the returned JSX that descends into plain elements
 * (`div`) and expressions (`cond ? <A/> : <B/>`), but not into components.
 * @param {string} src
 */
function sectionsInOrder(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  const fn = ast.program.body
    .map((n) => (n.type === "ExportDefaultDeclaration" ? n.declaration : null))
    .find((d) => d && d.type === "FunctionDeclaration");
  if (!fn) throw new Error("HomeClient: no default-exported function");
  const ret = fn.body.body.find((s) => s.type === "ReturnStatement");
  const out = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.type === "JSXElement") {
      const nameNode = node.openingElement.name;
      const name = nameNode.type === "JSXIdentifier" ? nameNode.name : null;
      if (name && /^[A-Z]/.test(name)) {
        if (!out.includes(name)) out.push(name);
        return;
      }
      return visit(node.children);
    }
    if (node.type === "JSXFragment") return visit(node.children);
    for (const key of Object.keys(node)) {
      if (key === "loc" || key === "start" || key === "end" || key === "leadingComments" || key === "trailingComments") continue;
      visit(node[key]);
    }
  };
  visit(ret.argument);
  return out;
}

/** Compare; returns a list of problems in words (empty = in step). */
function compare({ rows, notSections }, rendered, readFile) {
  const problems = [];
  const listed = new Set(rows.flatMap((r) => r.names.map((n) => n.split(">")[0])));
  const shown = rendered.filter((n) => !notSections.includes(n));
  for (const n of shown) {
    if (!listed.has(n)) problems.push(`HomeClient renders <${n}>, which ADR-046's table does not list: add it to the row for its place, or to "Not sections".`);
  }
  const expected = expectedOrder(rows);
  for (const n of expected) {
    if (!shown.includes(n)) problems.push(`ADR-046 lists \`${n}\`, which HomeClient no longer renders: update the ADR row.`);
  }
  const a = shown.filter((n) => expected.includes(n));
  const b = expected.filter((n) => shown.includes(n));
  if (a.join(",") !== b.join(",")) {
    problems.push(`Home section order differs from ADR-046.\n  HomeClient: ${a.join(" → ")}\n  ADR-046:    ${b.join(" → ")}\nChange the ADR first (with the reason for the new place), then the code.`);
  }
  for (const { names, row } of rows) {
    for (const n of names.filter((x) => x.includes(">"))) {
      const [parent, child] = n.split(">");
      const src = readFile(parent);
      if (src == null) problems.push(`ADR-046 row ${row}: no file for \`${parent}\`.`);
      else if (!new RegExp(`<${child}[\\s/>]`).test(src)) {
        problems.push(`ADR-046 row ${row}: \`${child}\` is no longer drawn inside \`${parent}\`. If it moved into HomeClient, write it as \`${child}\` in the row.`);
      }
    }
  }
  return problems;
}

function readHomeComponent(name) {
  for (const ext of [".jsx", ".js"]) {
    const p = path.join(HOME_DIR, name + ext);
    if (fs.existsSync(p)) return fs.readFileSync(p, "utf8");
  }
  return null;
}

describe("ADR-046 — home section order", () => {
  const adr = readAdr(fs.readFileSync(ADR_PATH, "utf8"));
  const clientSrc = fs.readFileSync(CLIENT_PATH, "utf8");

  it("the ADR table lists the sections (control: the parser found the rows)", () => {
    expect(adr.rows.length).toBeGreaterThanOrEqual(8);
    expect(expectedOrder(adr.rows)[0]).toBe("HomeHero");
  });

  it("HomeClient renders the sections in the ADR's order, and nothing the ADR does not list", () => {
    const problems = compare(adr, sectionsInOrder(clientSrc), readHomeComponent);
    expect(problems, problems.join("\n\n")).toEqual([]);
  });

  // Sapir 29/12: a bare cream strip between «היכרות» and the join band. The other
  // sections between them can hide themselves; the map does not (only if its
  // code fails to load).
  it("the map stands between «היכרות» and the join band", () => {
    const order = sectionsInOrder(clientSrc);
    const map = order.indexOf("HomepageMiniMapLazy");
    expect(map).toBeGreaterThan(order.indexOf("HomeFeaturedForPlace"));
    expect(map).toBeLessThan(order.indexOf("HomeCTA"));
  });

  it("HomeClient points readers to the ADR", () => {
    expect(clientSrc).toContain("ADR-046");
  });
});

// MEH-1619: a guard must be shown able to fail.
describe("guard self-test", () => {
  const adr = readAdr(fs.readFileSync(ADR_PATH, "utf8"));
  const clientSrc = fs.readFileSync(CLIENT_PATH, "utf8");
  const read = readHomeComponent;

  it("fails when two sections swap (the train 11 move: trust/location below the list)", () => {
    const moved = clientSrc.replace("<HomeProducersGrid", "<MovedAway").replace(
      "<RescueHomeModule",
      "<HomeProducersGrid /><RescueHomeModule",
    );
    const problems = compare(adr, sectionsInOrder(moved), read);
    expect(problems.some((p) => /order differs/.test(p))).toBe(true);
  });

  it("fails when a new section appears that the ADR does not list", () => {
    const added = clientSrc.replace(/<HomeCTA[^>]*\/>/, "$&<HomeNewThing />");
    const problems = compare(adr, sectionsInOrder(added), read);
    expect(problems.some((p) => /HomeNewThing/.test(p))).toBe(true);
  });

  it("fails when a nested section leaves its parent", () => {
    const problems = compare(adr, sectionsInOrder(clientSrc), () => "<div />");
    expect(problems.some((p) => /no longer drawn inside/.test(p))).toBe(true);
  });

  it("reads conditional sections (the Friday strip's ternary) in source order", () => {
    const order = sectionsInOrder(clientSrc);
    expect(order.indexOf("HomeRecentlyViewed")).toBeGreaterThan(order.indexOf("HomeProducersGrid"));
    expect(order.indexOf("HomeFavoritesStrip")).toBeGreaterThan(order.indexOf("HomeProducersGrid"));
    expect(order.indexOf("FridayDeliveryStrip")).toBeGreaterThan(order.indexOf("HomeProducersGrid"));
  });
});
