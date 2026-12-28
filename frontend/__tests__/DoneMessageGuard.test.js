/**
 * MEH-4467 (Sapir 24/12): what a form turns into once it was sent is
 * ui/DoneMessage. A page opened from a mail link is StatusPage, and a line
 * beside a form that stays on screen is ui/InlineMessage.
 *
 * What it catches, when none of the shared components is inside:
 * `if (sent) return <…>`, `sent ? <…> : …` / `sent && <…>` with two texts or
 * more, and the same said the other way round (`!sent ? <form> : <…>`,
 * `if (!sent) return <form>; return <…>`). An InlineMessage counts as the
 * shared part only on its own, not inside a panel with a title and a line.
 * What it cannot see: whether a screen looks right, and a done state with a
 * name outside DONE_NAME / DONE_VALUE (a wizard step in a file of its own).
 *
 * Ratchet: a file in ALLOWED keeps its count at most; a count that drops is
 * lowered here in the same PR.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";

const ROOT = path.resolve(__dirname, "..");
// file → its count, and why it is not a screen.
const ALLOWED = {
  // a banner at the top of a dashboard that stays, not what a form became
  "app/[locale]/producer/dashboard/ChangesRequestedBanner.jsx": 1,
  // one line in the row of a business page, with its own «leave the list» button
  "components/DeliveryWaitlistForm.jsx": 1,
  // one line inside a card that stays
  "components/dashboard/AvailabilityStillRight.jsx": 1,
};

const DONE_NAME = /^(is|did|has|show)?_?(done|sent|submitted|success|succeeded|saved|joined|reported|subscribed|registered|reserved|thanked|completed|finished|requested|emailsent)$/i;
const DONE_VALUE = /^(done|sent|submitted|success|joined|reported|subscribed|registered|reserved|completed|finished|requested|thanks)$/;
const SHARED = new Set(["DoneMessage", "StatusPage", "SentMailScreen"]);
const TEXT_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "PageTitle", "SectionHeading"]);

function visit(node, fn) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) return void node.forEach((n) => visit(n, fn));
  if (typeof node.type !== "string") return;
  fn(node);
  for (const [key, value] of Object.entries(node)) if (key !== "loc") visit(value, fn);
}

/** Does the condition hold when something is done? (`!sent`, `x !== "sent"` do not count.) */
function saysDone(test) {
  if (!test) return false;
  if (test.type === "Identifier") return DONE_NAME.test(test.name);
  if (test.type === "MemberExpression" || test.type === "OptionalMemberExpression") return test.property.type === "Identifier" && DONE_NAME.test(test.property.name);
  if (test.type === "LogicalExpression") return saysDone(test.left) || saysDone(test.right);
  if (test.type === "BinaryExpression" && test.operator === "===") {
    return [test.left, test.right].some((side) => side.type === "StringLiteral" && DONE_VALUE.test(side.value));
  }
  return false;
}

/** The same condition said the other way round: the done screen is the «else». */
function saysNotDone(test) {
  if (test?.type === "UnaryExpression" && test.operator === "!") return saysDone(test.argument);
  if (test?.type === "BinaryExpression" && test.operator === "!==") return saysDone({ ...test, operator: "===" });
  return false;
}

/** A lone line inside a screen that stays may be a small note; a lone line that
 * replaces the whole screen (an early return) is the fault itself. */
function isHandBuilt(drawing, minTexts) {
  let isJsx = false;
  let hasShared = false;
  let hasInline = false;
  let texts = 0;
  visit(drawing, (n) => {
    if (n.type !== "JSXOpeningElement") return;
    isJsx = true;
    if (SHARED.has(n.name.name)) hasShared = true;
    if (n.name.name === "InlineMessage") hasInline = true;
    if (TEXT_TAGS.has(n.name.name)) texts += 1;
  });
  return isJsx && !hasShared && texts >= (hasInline ? 2 : minTexts);
}

function returned(consequent) {
  const body = consequent.type === "BlockStatement" ? consequent.body : [consequent];
  return body.filter((s) => s.type === "ReturnStatement").map((s) => s.argument);
}

export function handBuiltDone(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx", "typescript"] });
  let count = 0;
  visit(ast.program, (n) => {
    if (n.type === "IfStatement" && saysDone(n.test)) count += returned(n.consequent).filter((drawing) => isHandBuilt(drawing, 1)).length;
    if (n.type === "ConditionalExpression" && saysDone(n.test) && isHandBuilt(n.consequent, 2)) count += 1;
    if (n.type === "ConditionalExpression" && saysNotDone(n.test) && isHandBuilt(n.alternate, 2)) count += 1;
    if (n.type === "BlockStatement") {
      const gate = n.body.findIndex((s) => s.type === "IfStatement" && saysNotDone(s.test) && returned(s.consequent).length > 0);
      const last = n.body.at(-1);
      if (gate >= 0 && last.type === "ReturnStatement" && isHandBuilt(last.argument, 2)) count += 1;
    }
    if (n.type === "LogicalExpression" && n.operator === "&&" && saysDone(n.left) && isHandBuilt(n.right, 2)) count += 1;
  });
  return count;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name === "__tests__" ? [] : walk(p);
    return /\.(jsx?|tsx?)$/.test(e.name) && !/\.(test|spec|d)\./.test(e.name) ? [p] : [];
  });
}

const counts = Object.fromEntries(
  ["app", "components"]
    .flatMap((d) => walk(path.join(ROOT, d)))
    .map((p) => [path.relative(ROOT, p).split(path.sep).join("/"), fs.readFileSync(p, "utf8")])
    // Cheap first pass, so only files that could match are parsed.
    .filter(([, src]) => /<(p|h[1-4]|PageTitle|SectionHeading)\b/.test(src) && /done|sent|submitted|success|joined|reported|subscribed|registered|reserved|thank|saved|complet|finish|request/i.test(src))
    .map(([rel, src]) => [rel, handBuiltDone(src)])
    .filter(([, n]) => n > 0),
);

describe("DoneMessageGuard (MEH-4467)", () => {
  it("self-test: sees the three shapes, and only those", () => {
    const panel = "<div><h2>{t('a')}</h2><p>{t('b')}</p></div>";
    expect(handBuiltDone(`function A(){ if (sent) return ${panel}; }`)).toBe(1);
    expect(handBuiltDone(`function A(){ if (status === "success") { return ${panel}; } }`)).toBe(1);
    expect(handBuiltDone(`function A(){ return state.done ? ${panel} : null; }`)).toBe(1);
    expect(handBuiltDone(`function A(){ return isSent && ${panel}; }`)).toBe(1);
    expect(handBuiltDone(`function A(){ if (sent) return <p>{t("b")}</p>; }`)).toBe(1);
    expect(handBuiltDone(`function A(){ return !sent ? <form /> : ${panel}; }`)).toBe(1);
    expect(handBuiltDone(`function A(){ return status !== "sent" ? <form /> : ${panel}; }`)).toBe(1);
    expect(handBuiltDone(`function A(){ if (!sent) return <form />; return ${panel}; }`)).toBe(1);
    expect(handBuiltDone(`function A(){ if (state?.done) return ${panel}; }`)).toBe(1);
    expect(handBuiltDone(`function A(){ return sent ? <div><h2>a</h2><p>b</p><InlineMessage /></div> : null; }`)).toBe(1);
    expect(handBuiltDone(`function A(){ return sent ? <InlineMessage /> : null; }`)).toBe(0);
    expect(handBuiltDone(`function A(){ return !sent && ${panel}; }`)).toBe(0);
    expect(handBuiltDone(`function A(){ return status !== "sent" ? ${panel} : null; }`)).toBe(0);
    expect(handBuiltDone(`function A(){ if (sent) return <DoneMessage title={t("a")} />; }`)).toBe(0);
    expect(handBuiltDone(`function A(){ return saved && <p>{t("saved")}</p>; }`)).toBe(0);
  });

  it("no new hand-built «sent» / «done» screen: use ui/DoneMessage", () => {
    const over = Object.entries(counts).filter(([rel, n]) => n > (ALLOWED[rel] ?? 0)).map(([rel, n]) => `${rel}: ${n}`);
    expect(over).toEqual([]);
  });

  it("ALLOWED is not stale (lower a count when it drops)", () => {
    const stale = Object.entries(ALLOWED).filter(([rel, n]) => (counts[rel] ?? 0) < n).map(([rel]) => rel);
    expect(stale).toEqual([]);
  });
});
