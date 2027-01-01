/**
 * MEH-4821 (Sapir 31/12/2026: «איך אוכפים את זה, יש רשימה לבדוק מולה?»): which
 * button gets an icon, and which one. The rule is docs/DESIGN.md «Icons» ›
 * «When a button gets an icon»; the lists below are its working copy, read by
 * what the button says in Hebrew, so a new button is held to them by itself.
 *
 * Held: every `<Button>`, `<Pressable>`, raw `<button>`, and link that takes
 * `buttonLook()`, whose words come from he.json or are typed in place.
 * Not held: words that arrive as a prop or a variable (nothing to read here),
 * an underlined line of words (a link, it carries no icon), a form's submit
 * button (it finishes, it does not add), and the admin's own screens.
 *
 * Fix a red line by adding the icon it names, in `leadingIcon`. Only a button
 * repeated on every card of a list goes in REPEATED, with what repeats.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import he from "../messages/he.json";

const ROOT = path.resolve(__dirname, "..");

// The words → the icon that says the same thing. The first row that fits wins.
/** @type {[RegExp, string[]][]} */
const NEEDS = [
  [/^(הוספה|להוסיף) (ליומן|תזכורת)/, ["CalendarPlus"]],
  [/למסלול/, ["Path"]],
  [/בוואטסאפ/, ["WhatsappLogo"]],
  [/העוזרת|עוזרת ה-AI|עם AI/, ["Sparkle"]],
  [/^(הורדה|הורדת) /, ["DownloadSimple"]],
  [/^(העתקה|העתקת)( |$)/, ["Copy", "CopyLabel"]],
  [/^(שתפו|שיתוף)( |$)/, ["ShareNetwork"]],
  [/^הדפסה/, ["Printer"]],
  [/^רענון/, ["ArrowsClockwise"]],
  [/^(עדכנו אותי|לעדכן אותי|הודיעו לי|תודיעו לי|קבלת עדכונים)/, ["Bell", "BellRinging"]],
  [/^(לכתוב|כתבו) ביקורת/, ["Star"]],
  [/^להזמין שוב/, ["ArrowCounterClockwise"]],
  [/^(העלאת קובץ|העלאת תפריט)/, ["FileArrowUp"]],
  [/צילום|^צירוף תמונה/, ["Camera"]],
  [/^(הוספת|הוסיפו|להוסיף) (?!תמונות|את העסק)|^עוד טווח/, ["Plus"]],
];

// The words of a button that goes on, goes back or finishes: words are enough.
const NEVER = /^(שמירה|שמירת .+|שמרו|שמרו שינויים|ביטול|בטלו|מחיקה|מחיקת .+|נסו שוב|חזרה|שליחה|שליחת .+|שליחה לבדיקה|לשלוח|כן, .+|אישור|להמשיך|המשך|סיום)$/;
// «שמירה» on a heart is a favourite, not a form; «ביטול» on a phone is the X of a wide screen.
const FREE = ["HeartStraight", "X"];

/** What `<ActionIcon action="…">` draws, as ICONS in components/ActionButton.jsx says. @type {Record<string, string>} */
const ACTION_ICONS = { print: "Printer", download: "DownloadSimple", copy: "Copy", share: "ShareNetwork", calendar: "CalendarPlus", refresh: "ArrowsClockwise", email: "EnvelopeSimple", back: "ArrowRight" };

/** @type {Record<string, string>} */
const REPEATED = {
  "app/[locale]/home/HomeOrderAgain.jsx": "one card per past order; the shelf's title says it once",
};

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return ["admin", "ui"].includes(e.name) || p.endsWith(path.join("[locale]", "dev")) ? [] : walk(p);
  return /\.(jsx?|tsx?)$/.test(e.name) ? [p] : [];
});
const text = (key) => key.split(".").reduce((o, part) => o?.[part], he);

/** Visits every node of a syntax tree. */
function visit(node, fn) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach((n) => visit(n, fn)); return; }
  if (node.type) fn(node);
  for (const [key, value] of Object.entries(node)) if (key !== "loc" && !key.endsWith("Comments")) visit(value, fn);
}

/** Every button of one source: its words, its icons and where it stands. */
export function buttonsOf(source, file = "x.jsx") {
  const ast = parse(source, { sourceType: "module", plugins: ["jsx", "typescript"] });
  const icons = new Set(["CopyLabel"]);
  /** @type {Record<string, Set<string>>} */
  const spaces = {};
  /** @type {Record<string, string>} an icon kept in a variable, `const icon = <Camera />` */
  const kept = {};
  /** `const LOOK = buttonLook(…)`: a link that takes it is a button too */
  const looks = new Set();
  visit(ast.program, (n) => {
    if (n.type === "ImportDeclaration" && /phosphor-icons/.test(n.source.value)) n.specifiers.forEach((s) => icons.add(s.local.name));
    if (n.type !== "VariableDeclarator" || n.id.type !== "Identifier") return;
    if (n.init?.type === "JSXElement" && icons.has(n.init.openingElement.name.name)) kept[n.id.name] = n.init.openingElement.name.name;
    if (n.init?.type === "CallExpression" && n.init.callee.name === "buttonLook") looks.add(n.id.name);
    const call = n.init?.type === "AwaitExpression" ? n.init.argument : n.init;
    if (call?.type !== "CallExpression" || !/^(use|get)Translations$/.test(call.callee.name ?? "")) return;
    const arg = call.arguments[0];
    const space = arg?.type === "StringLiteral" ? arg.value
      : arg?.properties?.find((p) => p.key?.name === "namespace")?.value.value ?? "";
    (spaces[n.id.name] ??= new Set()).add(space);
  });
  const found = [];
  visit(ast.program, (n) => {
    if (n.type !== "JSXElement") return;
    const open = n.openingElement;
    const head = source.slice(open.start, open.end);
    const name = open.name.name ?? "";
    if (!/^(Button|Pressable|button)$/.test(name) && !head.includes("buttonLook(") && !(head.match(/[A-Za-z_$]\w*/g) ?? []).some((w) => looks.has(w))) return;
    const words = new Set();
    const drawn = new Set();
    const slots = open.attributes.filter((a) => /^(leading|trailing)Icon$/.test(a.name?.name ?? ""));
    visit([n.children, slots], (m) => {
      if (m.type === "JSXText" && m.value.trim()) words.add(m.value.trim());
      if (m.type === "JSXOpeningElement" && icons.has(m.name.name)) drawn.add(m.name.name);
      // components/ActionButton.jsx draws the icon of a named action
      if (m.type === "JSXOpeningElement" && m.name.name === "ActionIcon") {
        const drawnFor = ACTION_ICONS[m.attributes.find((x) => x.name?.name === "action")?.value?.value];
        if (drawnFor) drawn.add(drawnFor);
      }
      if (m.type === "Identifier" && Object.hasOwn(kept, m.name)) drawn.add(kept[m.name]);
      const from = m.type === "CallExpression" && spaces[m.callee.name ?? m.callee.object?.name];
      if (!from || !m.arguments[0]) return;
      visit(m.arguments[0], (s) => {
        if (s.type !== "StringLiteral") return;
        for (const space of from) {
          const value = text(space ? `${space}.${s.value}` : s.value);
          if (typeof value === "string") words.add(value);
        }
      });
    });
    found.push({
      file, line: open.loc.start.line, words: [...words], icons: [...drawn],
      link: /\b(?:underline|text-link)\b/.test(head), submit: /type="submit"/.test(head),
    });
  });
  return found;
}

/** What is wrong with one button, or null. */
export function wrongWith({ words, icons, link, submit }) {
  if (words.some((w) => /^[+★] /.test(w))) return "a typed mark: draw it (Plus, Star)";
  if (link) return null;
  for (const w of words) {
    const need = NEEDS.find(([re]) => re.test(w))?.[1];
    if (need && !submit && !need.some((i) => icons.includes(i))) return `«${w}» needs ${need.join(" or ")}`;
    if (!need && NEVER.test(w) && icons.some((i) => !FREE.includes(i))) return `«${w}» takes no icon, it has ${icons.join(", ")}`;
  }
  return null;
}

const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d)));
const all = files.flatMap((f) => buttonsOf(fs.readFileSync(f, "utf8"), path.relative(ROOT, f).split(path.sep).join("/")));

describe("a button's icon says what the button does", () => {
  const one = (jsx) => wrongWith(buttonsOf(`const a = <>${jsx}</>;`)[0]);

  it("controls: each kind of mistake is seen, and a right button passes", () => {
    expect(one("<Button>הוספת מוצר</Button>")).toContain("Plus");
    expect(one("<Button>שתפו</Button>")).toContain("ShareNetwork");
    expect(one("<Pressable>+ הערה</Pressable>")).toContain("typed mark");
    const drawn = (words, icon) => wrongWith(buttonsOf(`import { ${icon} } from "@phosphor-icons/react"; const a = <Button leadingIcon={<${icon} />}>${words}</Button>;`)[0]);
    expect(drawn("שליחה לבדיקה", "PaperPlaneTilt")).toContain("takes no icon");
    expect(drawn("הוספת מוצר", "Star")).toContain("Plus");
    expect(drawn("הוספת מוצר", "Plus")).toBeNull();
    expect(drawn("שמירה", "HeartStraight")).toBeNull();
    expect(wrongWith(buttonsOf('const LOOK = buttonLook("outlined"); const a = <Link className={LOOK}>שתפו</Link>;')[0])).toContain("ShareNetwork");
    expect(one('<Pressable className="underline">שתפו</Pressable>')).toBeNull();
    expect(one('<Pressable className="text-link">שתפו</Pressable>')).toBeNull();
    expect(one('<Button type="submit">הוספת מוצר</Button>')).toBeNull();
  });

  it("controls: the walk reads most of the site's buttons", () => {
    expect(all.length).toBeGreaterThan(600);
    expect(all.filter((b) => b.words.length).length).toBeGreaterThan(500);
    expect(all.some((b) => b.file.endsWith("OrderThanks.jsx") && b.words.includes("לשלוח תודה") && b.icons.includes("HandHeart"))).toBe(true);
  });

  it("every button follows the list in docs/DESIGN.md «Icons»", () => {
    const wrong = all.filter((b) => !(b.file in REPEATED)).flatMap((b) => {
      const why = wrongWith(b);
      return why ? [`${b.file}:${b.line} ${why}`] : [];
    });
    expect(wrong, wrong.join("\n")).toEqual([]);
  });

  it("no exception is left after its button changed", () => {
    for (const file of Object.keys(REPEATED)) expect(all.some((b) => b.file === file && wrongWith(b)), file).toBe(true);
  });
});
