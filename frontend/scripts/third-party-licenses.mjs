#!/usr/bin/env node
// @ts-check
// Module:   third-party-licenses
// Purpose:  Write public/third-party-licenses.txt: the licence text of every
//           open-source library whose code a visitor's browser gets. MIT, BSD
//           and react-leaflet's Hippocratic 2.1 ask that each copy carries it.
// Touches:  frontend/public/third-party-licenses.txt; reads node_modules.
// Does NOT: list build tools or server-only packages. Which libraries those are
//           is a rule written by hand here, so third-party-licenses-build-check.mjs
//           compares the page with the code of the built site, in CI.
// Related:  __tests__/ThirdPartyLicenses.test.js
//           (fails when a library comes in under a licence nobody has read).
// Run:      by itself, from scripts/postinstall.mjs, on every install and build.
//           The file is not in git, so it cannot be out of date.
// History:  MEH-4467 (creation, legal recheck 4.3).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const OUT = path.join(ROOT, "public/third-party-licenses.txt");

/** Direct dependencies whose code never reaches a browser. */
export const NOT_IN_BROWSER = new Set(["server-only"]);
/** Of next's own dependencies only these are separate packages in browser code. */
const NEXT_BROWSER = /^(@swc\/helpers|styled-jsx)$/;
/** Of Sentry's Next.js package only these parts run in the browser. */
const SENTRY_BROWSER = /^@sentry\/(nextjs|react|browser|browser-utils|core|conventions|feedback|replay|replay-canvas)$|^@sentry-internal\//;

/** Libraries that others carry inside their own files, so npm installs no folder
 * for them: Next's compiled copies (each with its licence file) and the screen
 * recorder that @sentry/replay and posthog-js build in. */
const NEXT_COMPILED = ["buffer", "cookie", "path-to-regexp", "process", "react", "react-dom", "react-is", "react-server-dom-turbopack", "scheduler"];
const RRWEB = `This project is forked from rrweb-io/rrweb (https://github.com/rrweb-io/rrweb) under the MIT license:

MIT License

Copyright (c) 2018 Contributors (https://github.com/rrweb-io/rrweb/graphs/contributors) and SmartX Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Our modifications to this project are also released under the MIT license:

Copyright (c) 2023 Functional Software, Inc. dba Sentry

Permission is hereby granted, free of charge, to any person obtaining a copy of this software
and associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** @param {string} file @returns {any} */
const json = (file) => JSON.parse(readFileSync(file, "utf8"));

/** The folder `name` resolves to when required from `from`.
 * @param {string} name @param {string} from @returns {string | null} */
function folderOf(name, from) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const at = path.join(dir, "node_modules", name);
    if (existsSync(path.join(at, "package.json"))) return at;
    if (dir === path.dirname(dir)) return null;
  }
}

/** @param {string} dir @returns {string} */
function licenceText(dir) {
  const file = readdirSync(dir).find((f) => /^licen[cs]e(\.(md|txt))?$/i.test(f));
  return file ? readFileSync(path.join(dir, file), "utf8").replace(/\r\n/g, "\n").trim() : "";
}

/** @returns {{ id: string, licence: string, text: string }[]} */
export function collect() {
  /** @type {Map<string, { id: string, licence: string, text: string }>} */
  const found = new Map();
  /** @param {string} name @param {string} from */
  const visit = (name, from) => {
    if (NOT_IN_BROWSER.has(name) || name.startsWith("@types/")) return;
    if (name.startsWith("@sentry") && !SENTRY_BROWSER.test(name)) return;
    const dir = folderOf(name, from);
    if (!dir) return; // an optional dependency that is not installed
    const pkg = json(path.join(dir, "package.json"));
    const id = `${pkg.name}@${pkg.version}`;
    if (found.has(id)) return;
    const licence = typeof pkg.license === "string" ? pkg.license : (pkg.license?.type ?? "see the text");
    found.set(id, { id, licence, text: licenceText(dir) });
    const part = { next: NEXT_BROWSER, "@sentry/nextjs": SENTRY_BROWSER }[name];
    const only = (/** @type {string} */ dep) => !part || part.test(dep);
    for (const dep of Object.keys(pkg.dependencies ?? {}).filter(only)) visit(dep, dir);
  };
  for (const name of Object.keys(json(path.join(ROOT, "package.json")).dependencies)) visit(name, ROOT);
  const next = path.join(ROOT, "node_modules/next");
  for (const name of NEXT_COMPILED) {
    const id = `${name}@inside-next-${json(path.join(next, "package.json")).version}`;
    found.set(id, { id, licence: "MIT", text: licenceText(path.join(next, "dist/compiled", name)) });
  }
  for (const name of ["@sentry/replay-worker", "@sentry/rrweb", "@sentry/rrweb-snapshot"]) {
    const id = `${name}@inside-sentry-replay`;
    found.set(id, { id, licence: "MIT", text: RRWEB });
  }
  // Code of two open-source components, rewritten in a file of ours.
  for (const name of ["beui-swipe-deck", "kibo-ui-deck"]) {
    found.set(name, { id: name, licence: "MIT", text: readFileSync(path.join(ROOT, "components/ui/SwipeDeck.LICENSE.txt"), "utf8").trim() });
  }
  return [...found.values()].sort((a, b) => a.id.localeCompare(b.id, "en"));
}

function render() {
  /** @type {Map<string, string[]>} */
  const byText = new Map();
  for (const { id, licence, text } of collect()) {
    const key = text || `Licence: ${licence}. The package carries no licence file.`;
    byText.set(key, [...(byText.get(key) ?? []), `${id} (${licence})`]);
  }
  const head = "Open-source software used on mehamakor.co.il, and its licences.\nWritten by frontend/scripts/third-party-licenses.mjs.";
  const line = "=".repeat(72);
  return [head, ...[...byText].map(([text, ids]) => `${line}\n${ids.join("\n")}\n${line}\n\n${text}`)].join("\n\n") + "\n";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(OUT, render());
  console.log(`third-party-licenses: ${collect().length} packages`);
}
