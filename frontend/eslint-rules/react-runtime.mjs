/**
 * Module:   react-runtime (local ESLint plugin)
 * Purpose:  Catch code that behaves differently under the React the tests run
 *           (18, `frontend/package.json`) and the React the site runs (19,
 *           vendored by Next's App Router), before it reaches production.
 * Rules:    `ref-needs-forward-ref` — JSX passes `ref=` to a component of
 *           this repo whose module never calls `forwardRef(`. Under React 18
 *           (vitest) the ref is dropped before the component sees it; under
 *           React 19 it is a plain prop, so a `{...rest}` spread can replace
 *           the component's own ref. That is exactly 01/12/2026: `ref` on
 *           FadeInSection overwrote the node framer's useInView watched, and
 *           «אודות» stayed at opacity 0 on every business page (MEH-4129),
 *           with every vitest green.
 * Does NOT: block by itself ("warn"; the gate is the `react-runtime/` entry in
 *           scripts/checks/eslint-ratchet.mjs, whose total may only go down).
 *           Does NOT look at DOM tags, third-party components (an import that
 *           does not resolve to a file under frontend/), or a component held in
 *           a variable (`<Tag ref>` where Tag comes from props).
 *           A barrel (`export { default as X } from "./X"`) is followed to the
 *           file that defines X; `export *`, `dynamic()`, `lazy()` and any other
 *           call it cannot read are left alone, never reported.
 * Blind spot: the check is per module — a file that calls `forwardRef(` for
 *           one export passes for all its exports (accepted: one component per
 *           file is the repo's shape). Also not seen: `<UI.X ref>` with
 *           `import * as UI`, and a forwardRef match inside a comment (lenient).
 *           A ref on a class component is correct and is not flagged.
 * Related:  components/FadeInSection.jsx (the incident), components/ui/IconButton.jsx:45
 *           (the forwardRef pattern), MEH-1522 (the full React 19 migration).
 * Retire:   when MEH-1522 moves vitest to React 19 (approved 01/12/2026), the
 *           tests see `ref` as the site does; this rule then pushes toward the
 *           forwardRef API React 19 deprecates. Remove it in that PR.
 * History:  MEH-4133 (creation, 01/12/2026).
 */

import { readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const FRONTEND_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EXTENSIONS = [".jsx", ".js", ".tsx", ".ts"];
const FORWARD_REF = /\bforwardRef\s*\(/;

/** @type {Map<string, {mtime: number, text: string}>} file → source, keyed on mtime (editor mode) */
const forwardRefCache = new Map();

function isFile(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/** Resolve "@/x" or "./x" to a file under frontend/, or null. */
export function resolveImport(source, fromFile) {
  let base;
  if (source.startsWith("@/")) base = join(FRONTEND_ROOT, source.slice(2));
  else if (source.startsWith(".")) base = resolve(dirname(fromFile), source);
  else return null;
  if (isFile(base)) return base;
  for (const ext of EXTENSIONS) if (isFile(base + ext)) return base + ext;
  for (const ext of EXTENSIONS) if (isFile(join(base, "index" + ext))) return join(base, "index" + ext);
  return null;
}

function moduleCallsForwardRef(file) {
  const mtime = statSync(file).mtimeMs;
  const hit = forwardRefCache.get(file);
  if (hit && hit.mtime === mtime) return hit.text;
  const text = readFileSync(file, "utf8");
  forwardRefCache.set(file, { mtime, text });
  return text;
}

const MAX_HOPS = 4;

/**
 * Does the export `name` of `file` reach a module that calls forwardRef?
 * true / false, or null when it cannot tell (an `export *` it cannot follow,
 * a chain longer than MAX_HOPS). A barrel (`export { default as X } from
 * "./X"`) is followed to the file that defines X.
 */
export function exportForwardsRef(file, name, hops = 0) {
  const text = moduleCallsForwardRef(file);
  if (FORWARD_REF.test(text)) return true;
  if (hops >= MAX_HOPS) return null;
  const reexport = /export\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
  for (const m of text.matchAll(reexport)) {
    for (const part of m[1].split(",")) {
      const [src, as] = part.trim().split(/\s+as\s+/).map((x) => x && x.trim());
      if ((as ?? src) !== name) continue;
      const next = resolveImport(m[2], file);
      return next ? exportForwardsRef(next, src, hops + 1) : null;
    }
  }
  if (/export\s*\*\s*from/.test(text)) return null;
  return false;
}

const WRAPPERS = new Set(["memo"]);

function calleeName(callee) {
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" && callee.property.type === "Identifier") return callee.property.name;
  return null;
}

/**
 * true / false / null (unknown) for a local component's initialiser.
 * forwardRef(...) → true; memo(X) → whatever X is; a function → false;
 * any other call (dynamic(), lazy(), a HOC) → null, never reported.
 */
function forwardsRef(init, locals, seen = new Set()) {
  if (!init) return null;
  if (init === "function") return false;
  if (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression") return false;
  if (init.type === "Identifier") {
    if (seen.has(init.name) || !locals.has(init.name)) return null;
    seen.add(init.name);
    return forwardsRef(locals.get(init.name), locals, seen);
  }
  if (init.type === "CallExpression") {
    const name = calleeName(init.callee);
    if (name === "forwardRef") return true;
    if (name && WRAPPERS.has(name)) return forwardsRef(init.arguments[0], locals, seen);
  }
  return null;
}

const refNeedsForwardRef = {
  meta: {
    type: "problem",
    docs: {
      description:
        "ref= on a repo component that does not use forwardRef: dropped under React 18 (tests), a plain prop under React 19 (the site).",
    },
    schema: [],
    messages: {
      missing:
        "`ref` is passed to <{{name}}>, but {{where}} never calls forwardRef. Under React 19 (the site) the ref is a plain prop and a {...rest} spread can replace the component's own ref; under React 18 (vitest) it is dropped, so no test sees it (MEH-4129). Wrap the component in forwardRef.",
    },
  },
  create(context) {
    const filename = context.filename ?? context.getFilename();
    /** @type {Map<string, {source: string, imported: string}>} local name → import */
    const imports = new Map();
    /** @type {Map<string, any>} local component name → its initialiser ("function" for a declaration) */
    const locals = new Map();
    /** @type {any[]} JSX elements that pass ref= to a capitalised component */
    const candidates = [];
    return {
      ImportDeclaration(node) {
        for (const spec of node.specifiers) {
          // `import * as UI` is not followed (`<UI.X ref>` is a member expression, skipped below).
          if (spec.type === "ImportNamespaceSpecifier") continue;
          const imported = spec.type === "ImportDefaultSpecifier" ? "default" : spec.imported.name;
          imports.set(spec.local.name, { source: node.source.value, imported });
        }
      },
      FunctionDeclaration(node) {
        if (node.id && /^[A-Z]/.test(node.id.name)) locals.set(node.id.name, "function");
      },
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || !/^[A-Z]/.test(node.id.name) || !node.init) return;
        locals.set(node.id.name, node.init);
      },
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || !/^[A-Z]/.test(node.name.name)) return;
        const hasRef = node.attributes.some(
          (a) => a.type === "JSXAttribute" && a.name && a.name.name === "ref",
        );
        if (hasRef) candidates.push(node);
      },
      // Decided at the end, so a component declared below its first use is known.
      "Program:exit"() {
        for (const node of candidates) {
          const name = node.name.name;
          if (imports.has(name)) {
            const { source, imported } = imports.get(name);
            const file = resolveImport(source, filename);
            if (file && exportForwardsRef(file, imported) === false) {
              context.report({ node, messageId: "missing", data: { name, where: source } });
            }
          } else if (locals.has(name) && forwardsRef(locals.get(name), locals) === false) {
            context.report({ node, messageId: "missing", data: { name, where: "its definition in this file" } });
          }
        }
      },
    };
  },
};

export default { rules: { "ref-needs-forward-ref": refNeedsForwardRef } };
