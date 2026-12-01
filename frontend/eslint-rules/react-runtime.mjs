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
 * Blind spot: the check is per module — a file that calls `forwardRef(` for
 *           one export passes for all its exports. Accepted: one component per
 *           file is the repo's shape.
 * Related:  components/FadeInSection.jsx (the incident), components/ui/IconButton.jsx:45
 *           (the forwardRef pattern), MEH-1522 (the full React 19 migration).
 * Retire:   when MEH-1522 moves vitest to React 19 (approved 01/12/2026), the
 *           tests see `ref` as the site does; this rule then pushes toward the
 *           forwardRef API React 19 deprecates. Remove it in that PR.
 * History:  MEH-4133 (creation, 01/12/2026).
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const FRONTEND_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EXTENSIONS = [".jsx", ".js", ".tsx", ".ts"];
const FORWARD_REF = /\bforwardRef\s*\(/;

/** @type {Map<string, boolean>} file → module calls forwardRef( */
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
  if (!forwardRefCache.has(file)) {
    forwardRefCache.set(file, existsSync(file) && FORWARD_REF.test(readFileSync(file, "utf8")));
  }
  return forwardRefCache.get(file);
}

/** A local `const X = forwardRef(...)` / `memo(forwardRef(...))`. */
function isForwardRefInit(init) {
  let node = init;
  while (node && node.type === "CallExpression") {
    const callee = node.callee;
    const name = callee.type === "Identifier" ? callee.name : callee.property && callee.property.name;
    if (name === "forwardRef") return true;
    node = node.arguments[0];
  }
  return false;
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
    /** @type {Map<string, string>} local name → import source */
    const imports = new Map();
    /** @type {Map<string, boolean>} local component name → is forwardRef */
    const locals = new Map();
    /** @type {any[]} JSX elements that pass ref= to a capitalised component */
    const candidates = [];
    return {
      ImportDeclaration(node) {
        for (const spec of node.specifiers) imports.set(spec.local.name, node.source.value);
      },
      FunctionDeclaration(node) {
        if (node.id && /^[A-Z]/.test(node.id.name)) locals.set(node.id.name, false);
      },
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || !/^[A-Z]/.test(node.id.name) || !node.init) return;
        const init = node.init;
        if (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression") {
          locals.set(node.id.name, false);
        } else if (init.type === "CallExpression") {
          locals.set(node.id.name, isForwardRefInit(init));
        }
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
            const file = resolveImport(imports.get(name), filename);
            if (file && !moduleCallsForwardRef(file)) {
              context.report({ node, messageId: "missing", data: { name, where: imports.get(name) } });
            }
          } else if (locals.get(name) === false) {
            context.report({ node, messageId: "missing", data: { name, where: "its definition in this file" } });
          }
        }
      },
    };
  },
};

export default { rules: { "ref-needs-forward-ref": refNeedsForwardRef } };
