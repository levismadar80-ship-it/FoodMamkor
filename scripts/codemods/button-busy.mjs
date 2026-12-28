/**
 * button-busy.mjs — `disabled={busy}` → `busy={busy}` on Button, Pressable, IconButton (MEH-4467).
 *
 * Purpose:  a button that only greys while it works does not show that the press
 *           was taken. `busy` greys the whole group and spins the pressed one.
 * Run:      node scripts/codemods/button-busy.mjs [--dry]
 * Changes:  each button that ButtonRowGuard's `silentBusy` finds. In an `a || b`
 *           the busy parts move to `busy`, the rest stays in `disabled`. A part
 *           that mixes both is printed and left for a hand, as is an
 *           `aria-pressed` switch (it may flip at once and need nothing). Safe to run twice.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../frontend");
const { parse } = createRequire(path.join(ROOT, "package.json"))("@babel/parser");
const DRY = process.argv.includes("--dry");
const guard = fs.readFileSync(path.join(ROOT, "__tests__/ButtonRowGuard.test.js"), "utf8");
const BUSY = new RegExp(guard.match(/const BUSY = \/(.*)\/i;/)[1], "i");
const WAY_OUT = new RegExp(guard.match(/const WAY_OUT = \/(.*)\/;/)[1]);
const TAGS = ["Button", "Pressable", "IconButton"];

const files = ["app", "components"].flatMap((d) =>
  fs.readdirSync(path.join(ROOT, d), { recursive: true }).map((f) => path.join(d, f)).filter((f) => /\.jsx?$/.test(f) && !/__tests__|\.test\./.test(f)),
);
const parts = (e) => (e.type === "LogicalExpression" && e.operator === "||" ? [...parts(e.left), ...parts(e.right)] : [e]);
let changed = 0;

for (const file of files) {
  const src = fs.readFileSync(path.join(ROOT, file), "utf8");
  if (!TAGS.some((t) => src.includes(`<${t}`))) continue;
  const text = (n) => src.slice(n.start, n.end);
  const edits = [];
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (n.type === "JSXElement" && TAGS.includes(n.openingElement.name.name)) {
      const attr = (name) => n.openingElement.attributes.find((a) => a.name?.name === name);
      const off = attr("disabled");
      const body = n.children.length ? src.slice(n.children[0].start, n.children.at(-1).end) : "";
      const silent = off && BUSY.test(text(off)) && !attr("loading") && !attr("busy") && !attr("aria-pressed") && !BUSY.test(body.replace(/\(\s*(["'])(?:(?!\1).)*\1/g, "")) && !WAY_OUT.test(body + text(attr("label") ?? { start: 0, end: 0 }));
      if (silent) {
        const all = parts(off.value.expression);
        const busy = all.filter((p) => BUSY.test(text(p)));
        const rest = all.filter((p) => !BUSY.test(text(p)));
        if (busy.some((p) => p.type === "LogicalExpression")) console.log(`by hand: ${file}:${n.loc.start.line} ${text(off)}`);
        else {
          const join = (list) => list.map(text).join(" || ");
          edits.push([off.start, off.end, `busy={${join(busy)}}${rest.length ? ` disabled={${join(rest)}}` : ""}`]);
        }
      }
    }
    for (const k in n) if (k !== "loc") walk(n[k]);
  };
  walk(parse(src, { sourceType: "module", plugins: ["jsx"] }).program);
  if (!edits.length) continue;
  changed += edits.length;
  console.log(`${file}: ${edits.length}`);
  if (DRY) continue;
  let out = src;
  for (const [a, b, to] of edits.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + to + out.slice(b);
  fs.writeFileSync(path.join(ROOT, file), out);
}
console.log(`${changed} buttons${DRY ? " would change" : " changed"}`);
