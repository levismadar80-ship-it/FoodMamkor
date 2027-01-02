/**
 * Moves hand-drawn action buttons to components/ui/ActionButton.jsx (MEH-4821).
 * Run from frontend/: node ../scripts/codemods/action-buttons.mjs [--write]
 * A file:line it cannot read is printed and left as it is.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const { parse } = createRequire(path.join(process.cwd(), "package.json"))("@babel/parser");
const WRITE = process.argv.includes("--write");
const ACTION = { Printer: "print", DownloadSimple: "download", Copy: "copy", ShareNetwork: "share", CalendarPlus: "calendar", ArrowsClockwise: "refresh" };
const ROW = { Trash: "delete", PencilSimple: "edit" };
// An "add" that stands under its list takes the full-width frame; the others are inside a form.
const UNDER_A_LIST = /FaqCard|LocationsEditor|OrderDestinationsCard|ChecklistSettings/;
// Not one of these buttons: see the reasons in __tests__/ActionButtonOwner.test.js.
const KEEP = /ActionButton|QuantityStepper|OrderStepper|RowOrderControl|PhotoField|ReviewPhotoPicker|ProductGroupIconPicker|FavoritesShare|ProductsSection|CopyLabel|[/\\]dev[/\\]/;
const PLACE = /^(-?m[seytbx]?-|ms-auto|me-auto|w-full|flex-1|self-|print:|max-md:|mb-|mt-)/;

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  return e.isDirectory() ? walk(p) : p.endsWith(".jsx") ? [p] : [];
});

for (const file of [...walk("app"), ...walk("components")]) {
  if (KEEP.test(file)) continue;
  let src = fs.readFileSync(file, "utf8");
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  const edits = [];
  const used = new Set();
  const visit = (n, host) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((x) => visit(x, host));
    if (n.type === "JSXElement") {
      const name = n.openingElement.name.name ?? "";
      if (host && (ACTION[name] || ROW[name] || name === "Plus")) return convert(host, n, name);
      if (/^(Button|Pressable|IconButton)$/.test(name)) host = n;
    }
    for (const [k, v] of Object.entries(n)) if (k !== "loc" && !k.endsWith("omments")) visit(v, host);
  };
  const convert = (host, icon, name) => {
    const open = host.openingElement;
    const tag = open.name.name;
    const where = `${file}:${open.loc.start.line}`;
    const attr = (a) => open.attributes.find((x) => x.name?.name === a);
    const overlay = /OVERLAY|BUSINESS_ACTION/.test(src.slice(open.start, open.end));
    const direct = host.children.includes(icon) || (attr("leadingIcon") && icon.start > attr("leadingIcon").start && icon.end < attr("leadingIcon").end);
    const look = tag === "IconButton" ? null : name === "Plus" ? "AddButton" : ACTION[name] ? "ActionButton" : null;
    const row = ROW[name] && (tag === "IconButton" || attr("aria-label"));
    if (overlay || !direct || (!look && !row)) return console.log(`left  ${where} ${name} in ${tag}`);
    const to = row ? "RowAction" : look;
    used.add(to);
    const out = [];
    if (to === "ActionButton") out.push(`action="${ACTION[name]}"`);
    if (to === "AddButton" && !UNDER_A_LIST.test(file)) out.push('size="small"');
    if (row) out.push(`action="${ROW[name]}"`);
    for (const a of open.attributes) {
      const k = a.name?.name;
      const text = src.slice(a.start, a.end);
      if (["leadingIcon", "size", "type"].includes(k)) continue;
      if (k === "variant" && (to !== "ActionButton" || ["outlined", "text", "ghost"].includes(a.value?.value))) continue;
      if (row && k === "aria-label") { out.push(text.replace("aria-label", "label")); continue; }
      if (k === "className") {
        const words = text.replace(/^className=\{?[`"]?|[`"]?\}?$/g, "").split(/\s+/);
        const keep = words.filter((w) => w === "${className}" || PLACE.test(w) && !/^-/.test(w));
        if (keep.length) out.push(keep.some((w) => w.includes("$")) ? `className={\`${keep.join(" ")}\`}` : `className="${keep.join(" ")}"`);
        continue;
      }
      out.push(text);
    }
    const kids = row ? "" : src.slice(open.end, host.closingElement.start).replace(src.slice(icon.start, icon.end), "").trim();
    const indent = " ".repeat(src.slice(src.lastIndexOf("\n", host.start) + 1, host.start).match(/^ */)[0].length);
    const one = `<${to} ${out.join(" ")}`;
    const head = one.length > 150 || one.includes("\n") ? `<${to}\n${out.map((x) => `${indent}  ${x}`).join("\n")}\n${indent}` : one;
    edits.push([host.start, host.end, kids ? `${head}>\n${indent}  ${kids}\n${indent}</${to}>` : `${head}${head.endsWith(indent) && head !== one ? "" : " "}/>`]);
    console.log(`done  ${where} ${name} → ${to}`);
  };
  visit(ast.program, null);
  if (!edits.length || !WRITE) continue;
  for (const [a, b, text] of edits.sort((x, y) => y[0] - x[0])) src = src.slice(0, a) + text + src.slice(b);
  const body = src.replace(/^import[\s\S]*?from\s+["'][^"']+["'];?$/gm, "");
  // drop the names nobody uses any more
  src = src.replace(/^import\s+(\w+)?\s*,?\s*(?:\{([^}]*)\})?\s*from\s+(["'](?:@phosphor-icons\/react(?:\/ssr)?|@\/components\/ui\/(?:Button|IconButton|Pressable))["'];?)\n/gm, (all, def, names, from) => {
    const uses = (w) => new RegExp(`\\b${w}\\b`).test(body);
    const d = def && uses(def) ? def : "";
    const ns = (names ?? "").split(",").map((x) => x.trim()).filter((x) => x && uses(x.split(/\s+as\s+/).pop()));
    return d || ns.length ? `import ${[d, ns.length ? `{ ${ns.join(", ")} }` : ""].filter(Boolean).join(", ")} from ${from}\n` : "";
  });
  const named = [...used].filter((u) => u !== "ActionButton");
  const line = `import ${[used.has("ActionButton") ? "ActionButton" : "", named.length ? `{ ${named.join(", ")} }` : ""].filter(Boolean).join(", ")} from "@/components/ui/ActionButton";\n`;
  const at = src.search(/^import /m);
  src = src.slice(0, at) + line + src.slice(at);
  fs.writeFileSync(file, src);
}
