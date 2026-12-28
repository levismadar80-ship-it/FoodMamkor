/**
 * Module:   clock (local ESLint plugin)
 * Purpose:  Catch a client component that reads the clock while it renders.
 *           Under Next `cacheComponents` such a component is dropped from the
 *           server HTML and drawn in the browser only: the home page, the
 *           group-buy card and the group-buy row of a business page each lost
 *           their heading that way (MEH-3987), and each was seen only when the
 *           data happened to draw the component.
 * Rules:    `no-clock-in-render` — in a client file, `new Date()`, `Date()` or
 *           `Date.now()` that runs during render: in the body of a component or
 *           a hook, in a useMemo / useState / useReducer initialiser, in a
 *           list callback (`map`, `filter` …) or in a helper of the same file
 *           that render calls. Also a call to a repo function whose `now`
 *           parameter falls back to the clock, when the call leaves it out.
 * Does NOT: look inside an effect, an event handler, a store's snapshot
 *           (useSyncExternalStore) or any other callback: those do not run on
 *           the server. Does NOT follow an alias, a namespace import, a helper
 *           two files away, a fallback written in the body (`now ?? new Date()`
 *           in lib/featured-producer.js), or `israelToday()` (its own selector in
 *           eslint.config.mjs, MEH-3861). A tripwire, not a proof; the page
 *           itself is held by e2e spec 59.
 * Related:  lib/use-israel-today.js `useNow` / `useIsraelToday` (the fix);
 *           eslint-rules/react-runtime.mjs `resolveImport` (shared);
 *           scripts/checks/eslint-ratchet.mjs (gates the `clock/` total).
 * History:  MEH-4100 (creation).
 */

import { readFileSync, statSync } from "node:fs";

import { resolveImport } from "./react-runtime.mjs";

const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);
const RENDER_HOOKS = new Set(["useMemo", "useState", "useReducer"]);
const LIST_METHODS = new Set([
  "map", "filter", "some", "every", "find", "findIndex", "findLast", "reduce", "flatMap", "forEach", "sort", "toSorted",
]);
const RENDER_NAME = /^([A-Z]|use[A-Z])/;
const CLOCK_DEFAULT = /=\s*(new\s+Date\s*\(\s*\)|Date\.now\s*\(\s*\))/;

/** `new Date()`, `Date()` or `Date.now()`; a Date built from a value is fine. */
function isClockRead(node) {
  if (node.arguments.length > 0) return false;
  const { callee } = node;
  if (callee.type === "Identifier") return callee.name === "Date";
  return node.type === "CallExpression" && callee.type === "MemberExpression" && !callee.computed &&
    callee.object.type === "Identifier" && callee.object.name === "Date" && callee.property.name === "now";
}

function calleeName(callee) {
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" && !callee.computed) return callee.property.name;
  return null;
}

/** The name a function is known by in its file, or null. */
function functionName(fn) {
  if (fn.id) return fn.id.name;
  let at = fn.parent;
  // const Card = memo(function () {…}) / forwardRef((props, ref) => …)
  while (at?.type === "CallExpression" && ["memo", "forwardRef"].includes(calleeName(at.callee))) at = at.parent;
  return at?.type === "VariableDeclarator" && at.id.type === "Identifier" ? at.id.name : null;
}

function enclosingFunction(node) {
  let at = node.parent;
  while (at && !FUNCTIONS.has(at.type)) at = at.parent;
  return at ?? null;
}

/** A callback that runs while its parent runs: useMemo(fn), list.map(fn), (() => …)(). */
function runsInline(fn) {
  const call = fn.parent;
  if (call?.type !== "CallExpression") return false;
  if (call.callee === fn) return true;
  const name = calleeName(call.callee);
  if (call.callee.type === "MemberExpression" && LIST_METHODS.has(name)) return call.arguments[0] === fn;
  return RENDER_HOOKS.has(name) && call.arguments.includes(fn);
}

/** Split a parameter list on its top-level commas. */
function splitParams(text) {
  const parts = [];
  let depth = 0;
  let part = "";
  for (const ch of text) {
    if ("([{".includes(ch)) depth += 1;
    if (")]}".includes(ch)) depth -= 1;
    if (ch === "," && depth === 0) { parts.push(part); part = ""; } else part += ch;
  }
  return part.trim() ? [...parts, part] : parts;
}

/** The text between the bracket at `open` and its match. */
function balanced(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    if (text[i] === ")") depth -= 1;
    if (depth === 0) return text.slice(open + 1, i);
  }
  return "";
}

/** @type {Map<string, {mtime: number, found: Map<string, {index: number, key: string | null}>}>} */
const defaultsCache = new Map();

/**
 * The exported functions of `file` with a parameter that falls back to the
 * clock: name → where that parameter sits (`key` when it is an option).
 */
export function clockDefaults(file) {
  const mtime = statSync(file).mtimeMs;
  const hit = defaultsCache.get(file);
  if (hit?.mtime === mtime) return hit.found;
  const text = readFileSync(file, "utf8");
  const found = new Map();
  for (const m of text.matchAll(/export\s+(default\s+)?(?:async\s+)?function\s+(\w+)\s*\(/g)) {
    const params = splitParams(balanced(text, m.index + m[0].length - 1));
    const index = params.findIndex((p) => CLOCK_DEFAULT.test(p));
    if (index < 0) continue;
    const option = params[index].trim().startsWith("{") ? /(\w+)\s*=\s*(?:new\s+Date|Date\.now)/.exec(params[index]) : null;
    found.set(m[1] ? "default" : m[2], { index, key: option ? option[1] : null });
  }
  defaultsCache.set(file, { mtime, found });
  return found;
}

/** The place of a clock default (`now = new Date()`) in `fn`'s own parameters, or null. */
function ownClockDefault(node, fn) {
  const index = fn.params.findIndex((p) => p.range[0] <= node.range[0] && node.range[1] <= p.range[1]);
  if (index < 0) return null;
  const option = node.parent.type === "AssignmentPattern" && node.parent.parent.type === "Property" ? node.parent.parent : null;
  return { index, key: option ? option.key.name : null };
}

/** Does this call leave the clock parameter out? A spread counts as passed. */
function leavesClockOut(node, { index, key }) {
  if (node.arguments.some((a) => a.type === "SpreadElement")) return false;
  const arg = node.arguments[index];
  if (!arg) return true;
  if (key === null || arg.type !== "ObjectExpression") return false;
  return !arg.properties.some((p) => p.type !== "Property" || p.key.name === key || p.key.value === key);
}

const noClockInRender = {
  meta: {
    type: "problem",
    docs: { description: "A client component that reads the clock while it renders" },
    schema: [],
    messages: {
      clock:
        "The clock is read while <{{name}}> renders. With cacheComponents that drops the component from the server HTML (MEH-3987). Use useNow() or useIsraelToday() from lib/use-israel-today.js. In an effect or a handler the clock is fine.",
      fallback:
        "`{{fn}}` falls back to the clock when its `now` is left out, and <{{name}}> calls it while rendering. With cacheComponents that drops the component from the server HTML (MEH-3987). Pass it useNow() from lib/use-israel-today.js.",
    },
  },
  create(context) {
    const filename = context.filename ?? context.getFilename();
    /** @type {Map<string, {source: string, imported: string}>} */
    const imports = new Map();
    /** @type {{node: any, messageId: string, fn?: string}[]} */
    const reads = [];
    /** @type {Map<string, any[]>} function name → the calls to it in this file */
    const calls = new Map();
    let client = false;

    /** The component or hook this node runs in while it renders, or null. */
    function renderedBy(node, seen = new Set()) {
      const fn = enclosingFunction(node);
      if (!fn || seen.has(fn)) return null;
      seen.add(fn);
      const name = functionName(fn);
      if (name && RENDER_NAME.test(name)) return name;
      if (runsInline(fn)) return renderedBy(fn, seen);
      for (const call of name ? calls.get(name) ?? [] : []) {
        const by = renderedBy(call, seen);
        if (by) return by;
      }
      return null;
    }

    /** A helper of this file with `now = new Date()`: its calls that leave `now` out, or null. */
    function callsOnDefault(node) {
      const fn = enclosingFunction(node);
      const fallback = fn && ownClockDefault(node, fn);
      const name = fallback && functionName(fn);
      if (!name || RENDER_NAME.test(name)) return null;
      return { name, calls: (calls.get(name) ?? []).filter((call) => leavesClockOut(call, fallback)) };
    }

    function visitCall(node) {
      if (isClockRead(node)) reads.push({ node, messageId: "clock" });
      if (node.type !== "CallExpression" || node.callee.type !== "Identifier") return;
      const { name } = node.callee;
      calls.set(name, [...(calls.get(name) ?? []), node]);
      reads.push({ node, messageId: "fallback", fn: name });
    }

    return {
      Program(node) {
        client = node.body.some((s) => s.type === "ExpressionStatement" && s.directive === "use client");
      },
      ImportDeclaration(node) {
        const source = node.source.value;
        for (const spec of node.specifiers) {
          if (spec.type === "ImportNamespaceSpecifier") continue;
          const imported = spec.type === "ImportDefaultSpecifier" ? "default" : spec.imported.name;
          imports.set(spec.local.name, { source, imported });
          // A hook from react makes the file a client one even with no directive.
          if (source === "react" && /^use[A-Z]/.test(imported) && imported !== "useId") client = true;
        }
      },
      NewExpression: visitCall,
      CallExpression: visitCall,
      "Program:exit"() {
        if (!client) return;
        for (const { node, messageId, fn } of reads) {
          const own = messageId === "clock" ? callsOnDefault(node) : null;
          if (own) {
            for (const call of own.calls) {
              const by = renderedBy(call);
              if (by) context.report({ node: call, messageId: "fallback", data: { name: by, fn: own.name } });
            }
            continue;
          }
          if (messageId === "fallback") {
            const from = imports.get(fn);
            const file = from && resolveImport(from.source, filename);
            const param = file && clockDefaults(file).get(from.imported);
            if (!param || !leavesClockOut(node, param)) continue;
          }
          const name = renderedBy(node);
          if (name) context.report({ node, messageId, data: { name, fn: fn ?? "" } });
        }
      },
    };
  },
};

export default { meta: { name: "clock" }, rules: { "no-clock-in-render": noClockInRender } };
