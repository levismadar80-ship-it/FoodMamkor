// Shared by TextLinkOwner, FieldTypeOwner and StatusPageExit: the site's own
// source files, and every element of one name with its attributes.
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";

const ROOT = path.resolve(__dirname, "..");

export function sourceFiles() {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "generated") walk(full);
      } else if (/\.jsx?$/.test(entry.name)) {
        out.push({ file: path.relative(ROOT, full).split(path.sep).join("/"), src: fs.readFileSync(full, "utf8") });
      }
    }
  };
  for (const dir of ["app", "components", "lib"]) walk(path.join(ROOT, dir));
  return out;
}

/** Every opening tag in `src` as { name, line, attrs }, attrs = name → literal value or true. */
export function elements(src) {
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.type === "JSXOpeningElement" && node.name.type === "JSXIdentifier") {
      const attrs = {};
      for (const a of node.attributes) {
        if (a.type !== "JSXAttribute") continue;
        const v = a.value?.type === "JSXExpressionContainer" ? a.value.expression : a.value;
        attrs[a.name.name] = typeof v?.value === "string" ? v.value : true;
      }
      found.push({ name: node.name.name, line: node.loc.start.line, attrs });
    }
    for (const key of Object.keys(node)) if (key !== "loc" && !/omments$/.test(key)) visit(node[key]);
  };
  visit(parse(src, { sourceType: "module", plugins: ["jsx"] }).program);
  return found;
}
