/**
 * MEH-4821 (Sapir 1/1/2027: «לכפתור חזרה אין סימון בכוונה?»): a way back to
 * another page or step has an arrow; the «חזרה» that only closes a question has
 * none, since it goes nowhere.
 *
 * Held: words that name a target («חזרה לדף הבית»), and a button whose press
 * runs a step back (`back`, `onBack`).
 * Red here: ui/BackLink for a page's own way back, ActionButton action="back"
 * for a step, ui/MarkedText mark="back" inside another button or link.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import he from "../messages/he.json";

const ROOT = path.resolve(__dirname, "..");
const TARGET = /^(חזרה|לחזור) ל/;
const STEP = /onClick=\{(back|onBack|goBack)\}/;
const HOST = /^(Button|Pressable|IconButton|button|Link|LocaleLink|a|ActionButton)$/;
const MARK = /<(ArrowRight|ArrowUp)\b|mark="back"|action="back"/;

/** @param {any} node @param {(n: any, hosts: any[]) => void} fn @param {any[]} hosts */
function visit(node, fn, hosts = []) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach((n) => visit(n, fn, hosts)); return; }
  if (node.type) fn(node, hosts);
  const next = node.type === "JSXElement" && HOST.test(node.openingElement.name.name ?? "") ? [...hosts, node] : hosts;
  for (const [k, v] of Object.entries(node)) if (k !== "loc" && !k.endsWith("omments")) visit(v, fn, next);
}

/** Lines of the ways back with no arrow in one source. @param {string} source */
export function unmarked(source) {
  const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
  /** @type {Record<string, Set<string>>} */
  const spaces = {};
  visit(ast.program, (n) => {
    if (n.type !== "VariableDeclarator") return;
    const call = n.init?.type === "AwaitExpression" ? n.init.argument : n.init;
    if (call?.type !== "CallExpression" || !/^(use|get)Translations$/.test(call.callee.name ?? "")) return;
    const arg = call.arguments[0];
    (spaces[n.id.name] ??= new Set()).add(arg?.value ?? arg?.properties?.find((p) => p.key?.name === "namespace")?.value.value ?? "");
  });
  const lines = new Set();
  const check = (host) => { if (!MARK.test(source.slice(host.start, host.end))) lines.add(host.loc.start.line); };
  visit(ast.program, (n, hosts) => {
    if (n.type === "JSXElement" && HOST.test(n.openingElement.name.name ?? "") && STEP.test(source.slice(n.openingElement.start, n.openingElement.end))) check(n);
    const host = hosts.at(-1);
    if (!host || n.type !== "CallExpression" || !spaces[n.callee.name] || n.arguments[0]?.type !== "StringLiteral") return;
    // The safe answer of a question closes it and goes nowhere.
    if (/data-autofocus|onClick=\{on(Cancel|Close)\}/.test(source.slice(host.openingElement.start, host.openingElement.end))) return;
    // One name can stand for two namespaces in a file: held only when every reading says «back to».
    const words = [...spaces[n.callee.name]]
      .map((space) => [space, n.arguments[0].value].filter(Boolean).join(".").split(".").reduce((o, k) => o?.[k], he))
      .filter((w) => typeof w === "string");
    const step = source.slice(host.openingElement.start, host.openingElement.end).includes("setStep(STEP.");
    if (words.length && words.every((w) => TARGET.test(w) || (step && w === "חזרה"))) check(host);
  });
  return [...lines];
}

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return p.endsWith(path.join("[locale]", "dev")) ? [] : walk(p);
  return /\.jsx?$/.test(e.name) ? [p] : [];
});

describe("a way back to another page or step has an arrow", () => {
  it("controls", () => {
    const t = 'const t = useTranslations("oauth_authorize");';
    expect(unmarked(`${t} const a = <Link href="/">{t("home")}</Link>;`)).toHaveLength(1);
    expect(unmarked(`${t} const a = <Link href="/"><MarkedText mark="back">{t("home")}</MarkedText></Link>;`)).toEqual([]);
    expect(unmarked("const a = <Button onClick={onBack}>x</Button>;")).toHaveLength(1);
    expect(unmarked("const a = <Button onClick={onClose}>x</Button>;")).toEqual([]);
  });

  it("on the whole site", () => {
    const bad = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d))).flatMap((f) =>
      unmarked(fs.readFileSync(f, "utf8")).map((line) => `${path.relative(ROOT, f)}:${line}`));
    expect(bad).toEqual([]);
  }, 60_000); // reads every file in app/ + components/, as CardRadiusGuard does
});
