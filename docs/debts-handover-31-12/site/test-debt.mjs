#!/usr/bin/env node
/**
 * Purpose:  Rewrite test code that ESLint counts as debt (testing-library/*,
 *           design-system/no-html-anchor, sonarjs/unused-import) into the form
 *           the rule asks for, only where both forms ask the same question.
 * Usage:    node scripts/codemods/test-debt.mjs [--dry] [--only links,ids] [file …]
 *           From anywhere; no files = every test under frontend/__tests__.
 * Safe because: each step matches one closed shape (listed above it) and leaves
 *           everything else alone. A file that fails its tests afterwards is
 *           put back and listed, never edited until it passes.
 * Does NOT: unwrap `await act(async …)`: it also waits for promises, so taking
 *           it off changes when the next line runs.
 * History:  MEH-4467 (Sapir 29/12/2026, shrink the debts by script).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../frontend");
const TESTS = path.join(FRONTEND, "__tests__");
const need = createRequire(path.join(FRONTEND, "package.json"));
const { parse } = need("@babel/parser");
const traverse = need("@babel/traverse").default;

const RTL = "@testing-library/react";
const QUERY = /^(get|query|find)(All)?By(Role|LabelText|PlaceholderText|Text|DisplayValue|AltText|Title|TestId)$/;
const ONE = /^(get|query)By/;

const isMember = (n, name) => n?.type === "MemberExpression" && !n.computed && (!name || n.property.name === name);
const importedFrom = (binding, source) =>
  binding?.kind === "module" && binding.path.parent.source?.value === source ? binding.path.node.imported?.name : null;
/** The React Testing Library name an identifier call uses, or null. */
const rtlName = (p, node) => (node?.type === "Identifier" ? importedFrom(p.scope.getBinding(node.name), RTL) : null);

/** `render(…)` itself, or a call of a helper in this file that returns `render(…)`. */
function isRenderCall(p, node, seen = new Set()) {
  if (node?.type !== "CallExpression" || seen.has(node)) return false;
  seen.add(node);
  if (rtlName(p, node.callee) === "render") return !(node.arguments[1]?.type === "ObjectExpression" && /container|baseElement|queries/.test(JSON.stringify(node.arguments[1].properties.map((x) => x.key?.name))));
  if (node.callee.type !== "Identifier") return false;
  const at = p.scope.getBinding(node.callee.name)?.path;
  const fn = at?.isFunctionDeclaration() ? at : at?.isVariableDeclarator() ? at.get("init") : null;
  if (!fn?.isFunction() || fn.node.async) return false;
  const body = fn.get("body");
  if (!body.isBlockStatement()) return isRenderCall(fn, body.node, seen);
  const last = body.get("body").at(-1);
  return !!last?.isReturnStatement() && isRenderCall(last, last.node.argument, seen);
}

const STEPS = {
  // ({ href, children, …rest }) => <a href={href} {...rest}>{children}</a>, as Link or default of a vi.mock.
  links({ ast, text, file }, edit) {
    const helper = path.relative(path.dirname(file), path.join(TESTS, "helpers/plain-link")).replace(/^(?!\.)/, "./");
    const HREF = /^(href|String\(href\)|typeof href === "string" \? href : ("#"|""|href\?\.pathname|String\(href\)))$/;
    traverse(ast, {
      JSXElement(p) {
        const open = p.node.openingElement;
        if (open.name.name !== "a") return;
        const fn = p.findParent((x) => x.isFunction());
        const prop = fn?.parentPath;
        if (!fn?.isArrowFunctionExpression() || fn.node.async || !prop.isObjectProperty() || !/^(Link|default)$/.test(prop.node.key.name)) return;
        const result = fn.node.body.type === "BlockStatement" ? (fn.node.body.body.length === 1 ? fn.node.body.body[0].argument : null) : fn.node.body;
        if (result !== p.node) return;
        const factory = prop.findParent((x) => x.isFunction());
        const mock = factory?.parentPath;
        if (!mock?.isCallExpression() || !/^vi\.(doMock|mock)$/.test(text.slice(mock.node.callee.start, mock.node.callee.end)) || mock.node.arguments[1] !== factory.node) return;
        if (!/^(@\/i18n\/navigation|next\/link)$/.test(mock.node.arguments[0].value)) return;
        const [param, extra] = fn.node.params;
        if (extra || param?.type !== "ObjectPattern") return;
        const names = param.properties.filter((x) => x.type === "ObjectProperty").map((x) => x.key.name);
        const rest = param.properties.find((x) => x.type === "RestElement")?.argument.name;
        if (names.some((n) => !/^(children|href|prefetch)$/.test(n)) || !names.includes("children")) return;
        for (const attr of open.attributes) {
          if (attr.type === "JSXSpreadAttribute") { if (attr.argument.name !== rest) return; }
          else if (attr.name.name !== "href" || attr.value?.type !== "JSXExpressionContainer" || !HREF.test(text.slice(attr.value.expression.start, attr.value.expression.end).replace(/\s+/g, " "))) return;
        }
        const kids = p.node.children.filter((c) => !(c.type === "JSXText" && !c.value.trim()));
        if (kids.length !== 1 || kids[0].expression?.name !== "children") return;
        edit(fn.node, `(await import("${helper}")).PlainLink`);
        if (!factory.node.async) edit({ start: factory.node.start, end: factory.node.start }, "async ");
      },
    });
  },

  // A query of what render() returned is the same query of the page: screen.
  screen({ ast }, edit, wants) {
    traverse(ast, {
      VariableDeclarator(p) {
        if (!isRenderCall(p, p.node.init)) return;
        const { id } = p.node;
        if (id.type === "ObjectPattern") {
          if (id.properties.some((x) => x.type !== "ObjectProperty" || x.value.type !== "Identifier")) return;
          const queries = id.properties.filter((x) => QUERY.test(x.key.name));
          if (!queries.length) return;
          for (const q of queries) {
            const uses = p.scope.getBinding(q.value.name).referencePaths;
            for (const use of uses) edit(use.node, `screen.${q.key.name}`);
          }
          const kept = id.properties.filter((x) => !queries.includes(x));
          if (kept.length) edit(id, `{ ${kept.map((k) => (k.shorthand ? k.key.name : `${k.key.name}: ${k.value.name}`)).join(", ")} }`);
          else if (p.parent.declarations.length === 1) edit({ start: p.parent.start, end: p.node.init.start }, "");
          wants("screen");
        } else if (id.type === "Identifier") {
          const binding = p.scope.getBinding(id.name);
          if (binding.constantViolations.length) return;
          const queries = binding.referencePaths.filter((u) => isMember(u.parent) && u.parent.object === u.node && QUERY.test(u.parent.property.name));
          for (const use of queries) edit(use.node, "screen");
          if (queries.length) wants("screen");
          if (queries.length && queries.length === binding.referencePaths.length && p.parent.declarations.length === 1)
            edit({ start: p.parent.start, end: p.node.init.start }, "");
        }
      },
    });
  },

  // const r = render(…) → const view = render(…), where nothing else is called view.
  viewName({ ast }, edit) {
    const taken = new Set();
    traverse(ast, {
      VariableDeclarator(p) {
        const { id, init } = p.node;
        if (id.type !== "Identifier" || /^(view|utils)$/.test(id.name) || !isRenderCall(p, init)) return;
        const binding = p.scope.getBinding(id.name);
        const fn = p.getFunctionParent()?.node ?? ast;
        if (binding.constantViolations.length || taken.has(fn)) return;
        let clash = p.scope.hasBinding("view");
        (p.getFunctionParent() ?? p.scope.getProgramParent().path).traverse({ Identifier(q) { if (q.node.name === "view") clash = true; }, JSXIdentifier(q) { if (q.node.name === "view") clash = true; } });
        if (clash) return;
        taken.add(fn);
        edit(id, "view");
        for (const use of binding.referencePaths) {
          const short = use.parentPath.isObjectProperty() && use.parent.shorthand;
          edit(use.node, short ? `${id.name}: view` : "view");
        }
      },
    });
  },

  // await waitFor(() => screen.getByX(…)) → await screen.findByX(…): the library's own definition of findBy.
  findBy({ ast, text }, edit) {
    traverse(ast, {
      CallExpression(p) {
        if (rtlName(p, p.node.callee) !== "waitFor" || p.node.arguments.length !== 1 || !p.parentPath.isAwaitExpression()) return;
        const fn = p.node.arguments[0];
        if (fn.type !== "ArrowFunctionExpression" || fn.async) return;
        let q = fn.body;
        if (q.type === "BlockStatement") {
          if (q.body.length !== 1) return;
          q = q.body[0].type === "ReturnStatement" ? q.body[0].argument : q.body[0].type === "ExpressionStatement" && p.parentPath.parentPath.isExpressionStatement() ? q.body[0].expression : null;
        }
        // expect(screen.getByX(…)).toBeInTheDocument() | .toBeTruthy()
        if (p.parentPath.parentPath.isExpressionStatement() && q?.type === "CallExpression" && !q.arguments.length && isMember(q.callee) && /^(toBeInTheDocument|toBeTruthy|toBeDefined)$/.test(q.callee.property.name) && q.callee.object.type === "CallExpression" && q.callee.object.callee.name === "expect" && q.callee.object.arguments.length === 1) {
          const inner = q.callee.object.arguments[0];
          if (!/^getBy/.test(inner?.callee?.property?.name ?? "") || rtlName(p, inner.callee.object) !== "screen") return;
          edit(p.node, `${text.slice(q.start, inner.start)}await screen.${inner.callee.property.name.replace("get", "find")}${text.slice(inner.callee.end, inner.end)}${text.slice(inner.end, q.end)}`.replace(/^/, ""));
          edit({ start: p.parent.start, end: p.node.start }, "");
          return;
        }
        if (q?.type !== "CallExpression" || !isMember(q.callee) || rtlName(p, q.callee.object) !== "screen" || !/^get(All)?By/.test(q.callee.property.name)) return;
        edit(p.node, `screen.${q.callee.property.name.replace("get", "find")}${text.slice(q.callee.end, q.end)}`);
      },
    });
  },

  // The library unmounts after every test by itself: a lone afterEach(cleanup) does it twice.
  cleanup({ ast, text }, edit) {
    traverse(ast, {
      CallExpression(p) {
        if (p.node.callee.name !== "afterEach" || p.node.arguments.length !== 1 || !p.parentPath.isExpressionStatement()) return;
        const [arg] = p.node.arguments;
        const isCleanup = (n) => rtlName(p, n) === "cleanup";
        const call = arg.body?.type === "BlockStatement" ? (arg.body.body.length === 1 ? arg.body.body[0].expression : null) : arg.body;
        if (!isCleanup(arg) && !(call?.type === "CallExpression" && isCleanup(call.callee))) return;
        const { start, end } = p.parent;
        const from = text.lastIndexOf("\n", start - 1) + 1;
        edit({ start: from, end: text[end] === "\n" ? end + 1 : end }, "");
      },
    });
  },

  // act(() => { fireEvent.x(…); }) with only library calls inside: each already runs in act.
  act({ ast, text }, edit) {
    traverse(ast, {
      CallExpression(p) {
        if (rtlName(p, p.node.callee) !== "act" || !p.parentPath.isExpressionStatement()) return;
        const fn = p.node.arguments[0];
        if (!/Function/.test(fn?.type ?? "") || fn.async) return;
        const inner = fn.body.type === "BlockStatement" ? fn.body.body.map((s) => (s.type === "ExpressionStatement" ? s.expression : null)) : [fn.body];
        const wrapped = (n) => n?.type === "CallExpression" && (rtlName(p, n.callee) === "fireEvent" || rtlName(p, n.callee) === "render" || (isMember(n.callee) && rtlName(p, n.callee.object) === "fireEvent"));
        // more than one event in one act is one batch; apart they are several renders
        if (inner.length !== 1 || !wrapped(inner[0])) return;
        edit(p.parent, `${text.slice(inner[0].start, inner[0].end)};`);
      },
    });
  },

  // x.querySelector('[data-testid="id"]') → the test-id query, on the page or within(x).
  ids({ ast, text }, edit, wants) {
    traverse(ast, {
      CallExpression(p) {
        const { callee, arguments: args } = p.node;
        if (!isMember(callee) || !/^querySelector(All)?$/.test(callee.property.name) || args.length !== 1) return;
        const raw = args[0].type === "StringLiteral" ? args[0].value : null;
        const m = raw?.match(/^\[data-testid=(["']?)([\w-]+)\1\]$/);
        if (!m) return;
        const root = callee.object;
        let on;
        if (root.type === "Identifier" && root.name === "document" && !p.scope.hasBinding("document")) on = "screen";
        else if (isMember(root, "body") && root.object.name === "document") on = "screen";
        else if (root.type === "Identifier") {
          const b = p.scope.getBinding(root.name);
          const from = b?.path;
          if (from?.isVariableDeclarator() && from.node.id.type === "ObjectPattern" && isRenderCall(from, from.node.init) && from.node.id.properties.some((x) => x.key?.name === "container" && x.value.name === root.name)) on = "screen";
          else if (b && !b.constantViolations.length && b.kind !== "param" && isElement(b.path)) on = `within(${root.name})`;
        } else if (isMember(root, "container") && root.object.type === "Identifier") {
          const from = p.scope.getBinding(root.object.name)?.path;
          if (from?.isVariableDeclarator() && isRenderCall(from, from.node.init)) on = "screen";
        } else if (isElementQuery(root)) on = `within(${text.slice(root.start, root.end)})`;
        if (!on) return;
        const all = !!callee.property.name.match(/All$/);
        const parent = p.parentPath;
        const read = (isMember(p.parent) && p.parent.object === p.node) || (parent.isCallExpression() && p.parent.callee !== p.node && ["fireEvent", "within"].includes(p.parent.callee.name ?? p.parent.callee.object?.name));
        edit(p.node, `${on}.${!all && read ? "get" : "query"}${all ? "All" : ""}ByTestId("${m[2]}")`);
        wants(on === "screen" ? "screen" : "within");
      },
    });
  },

  // expect(queryBy…).toBeInTheDocument() → getBy, whose failure prints the page; expect(getBy…).not.… → queryBy.
  presence({ ast }, edit) {
    traverse(ast, {
      CallExpression(p) {
        if (p.node.callee.name !== "expect" || p.node.arguments.length < 1) return;
        const q = p.node.arguments[0];
        const name = q.type === "CallExpression" && (isMember(q.callee) ? q.callee.property.name : null);
        if (!name || !QUERY.test(name) || !ONE.test(name)) return;
        let at = p.parentPath;
        let not = false;
        if (isMember(at.node, "not")) { not = true; at = at.parentPath; }
        if (!isMember(at.node) || !at.parentPath.isCallExpression() || at.parentPath.node.arguments.length) return;
        const says = { toBeInTheDocument: true, toBeTruthy: true, toBeDefined: true, toBeNull: false, toBeFalsy: false }[at.node.property.name];
        if (says === undefined || (at.node.property.name === "toBeDefined" && name.startsWith("query"))) return;
        const present = says !== not;
        if (present && name.startsWith("query")) edit(q.callee.property, name.replace("query", "get"));
        if (!present && name.startsWith("get")) edit(q.callee.property, name.replace("get", "query"));
      },
    });
  },

  // An import nobody reads. A bare `import "x"` and a whole import that would vanish are kept.
  // const { container } = render(…), left behind once every query of it went to `screen`.
  containers({ ast, text }, edit) {
    traverse(ast, {
      VariableDeclaration(p) {
        const [d, more] = p.node.declarations;
        if (more || d.id.type !== "ObjectPattern" || !["CallExpression", "AwaitExpression"].includes(d.init?.type)) return;
        const props = d.id.properties;
        const at = props.findIndex((x) => x.type === "ObjectProperty" && x.key.name === "container" && x.value.name === "container");
        if (at < 0 || props.some((x) => x.type === "RestElement") || p.scope.getBinding("container")?.referenced) return;
        if (props.length === 1) edit({ start: p.node.start, end: d.init.start }, "");
        else edit(d.id, `{ ${props.filter((_, i) => i !== at).map((x) => text.slice(x.start, x.end)).join(", ")} }`);
      },
    });
  },
  imports({ ast, text }, edit) {
    traverse(ast, {
      ImportDeclaration(p) {
        const spec = p.node.specifiers;
        const idle = spec.filter((s) => !p.scope.getBinding(s.local.name).referenced && s.local.name !== "React");
        if (!idle.length) return;
        if (idle.length === spec.length) {
          if (![RTL, "vitest"].includes(p.node.source.value)) return;
          const end = text[p.node.end] === "\n" ? p.node.end + 1 : p.node.end;
          return edit({ start: p.node.start, end }, "");
        }
        const kept = spec.filter((s) => !idle.includes(s));
        if (spec.some((s) => s.type !== "ImportSpecifier")) return;
        const src = text.slice(p.node.source.start, p.node.source.end);
        const wide = text.slice(p.node.start, p.node.end).includes("\n");
        const names = kept.map((s) => text.slice(s.start, s.end));
        if (/\/\/|\/\*/.test(text.slice(p.node.start, p.node.end))) return;
        edit(p.node, wide ? `import {\n  ${names.join(",\n  ")},\n} from ${src};` : `import { ${names.join(", ")} } from ${src};`);
      },
    });
  },
};

const isElementQuery = (n) => n?.type === "CallExpression" && isMember(n.callee) && /^getBy/.test(n.callee.property.name) && QUERY.test(n.callee.property.name);
const isElement = (p) => p.isVariableDeclarator() && p.node.id.type === "Identifier" && (isElementQuery(p.node.init) || (p.node.init?.type === "AwaitExpression" && /^findBy/.test(p.node.init.argument.callee?.property?.name ?? "")));

function addImports(text, names) {
  if (!names.size) return text;
  const ast = parse(text, { sourceType: "module", plugins: ["jsx"] });
  const at = ast.program.body.find((n) => n.type === "ImportDeclaration" && n.source.value === RTL && n.specifiers.every((s) => s.type === "ImportSpecifier"));
  if (!at) return null;
  const have = at.specifiers.map((s) => s.local.name);
  const add = [...names].filter((n) => !have.includes(n));
  if (!add.length) return text;
  const last = at.specifiers.at(-1);
  return `${text.slice(0, last.end)}, ${add.join(", ")}${text.slice(last.end)}`;
}

// A test that renders twice and reads the first of the two: `screen` would see both.
const LEAVE = { "KashrutLabelParity.test.js": ["ids"] };

export function rewrite(text, file, only = Object.keys(STEPS)) {
  const counts = {};
  for (const step of only) {
    if (LEAVE[path.basename(file)]?.includes(step)) continue;
    let ast;
    try { ast = parse(text, { sourceType: "module", plugins: ["jsx"] }); } catch { return { text, counts, unread: true }; }
    const edits = [];
    const names = new Set();
    STEPS[step]({ ast, text, file }, (node, to) => edits.push([node.start, node.end, to]), (n) => names.add(n));
    if (!edits.length) continue;
    edits.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    let next = text;
    let floor = Infinity;
    let done = 0;
    for (const [s, e, to] of edits) {
      if (e > floor) continue; // inside a longer edit: the next run takes it
      next = next.slice(0, s) + to + next.slice(e);
      floor = s;
      done += 1;
    }
    next = addImports(next, names);
    if (next === null) continue;
    text = next;
    counts[step] = done;
  }
  return { text, counts };
}

function main(argv) {
  const dry = argv.includes("--dry");
  const at = argv.indexOf("--only");
  const only = at < 0 ? undefined : argv[at + 1].split(",");
  const named = argv.filter((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1));
  const files = named.length ? named.map((f) => path.resolve(f)) : fs.readdirSync(TESTS, { recursive: true }).filter((f) => /\.test\.jsx?$/.test(f)).map((f) => path.join(TESTS, f));
  const total = {};
  const changed = [];
  for (const file of files.sort()) {
    const before = fs.readFileSync(file, "utf8");
    const { text, counts, unread } = rewrite(before, file, only);
    if (unread) console.error(`not parsed: ${file}`);
    if (text === before) continue;
    for (const [k, v] of Object.entries(counts)) total[k] = (total[k] || 0) + v;
    changed.push(path.relative(FRONTEND, file));
    if (!dry) fs.writeFileSync(file, text);
  }
  console.error(`${changed.length} of ${files.length} files; edits: ${JSON.stringify(total)}`);
  console.log(changed.join("\n"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
