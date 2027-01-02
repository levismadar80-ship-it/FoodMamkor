import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";
import en from "@/messages/en.json";
import he from "@/messages/he.json";

// WCAG 2.5.3 Label in Name (axe `label-content-name-mismatch`, serious).
// @axe-core/playwright 4.14 flagged two nodes on /producer/[id] (PR #3927):
//   - FavoriteButton quiet — visible «שמירה», aria-label «הוסיפו למועדפים»
//   - ShareButton quiet    — visible «שיתוף», aria-label «שתפו לינק לעסק»
// A speech-input user says what they SEE; the accessible name has to contain
// it. Real he.json strings, not a fixture copy, so a copy change that
// re-breaks the rule goes red here.

function resolve(ns) {
  let node = he;
  for (const part of (ns || "").split(".").filter(Boolean)) node = node?.[part];
  return node;
}

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key, vars) => {
    let s = resolve(ns)?.[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
    return s;
  },
}));

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
  },
}));
vi.mock("@/lib/toast", () => {
  const showToast = vi.fn();
  showToast.success = vi.fn();
  showToast.error = vi.fn();
  showToast.info = vi.fn();
  return { showToast };
});
vi.mock("@phosphor-icons/react", async (importOriginal) => {
  const Icon = (props) => <span data-testid="icon" {...props} />;
  const names = ["HeartStraight", "ShareNetwork", "X", "Bell", "BellSlash", "Check", "Confetti", "Handbag", "Truck", "CookingPot", "ChatCircle"];
  return { ...(await importOriginal()), ...Object.fromEntries(names.map((n) => [n, Icon])) };
});

import FavoriteButton from "@/components/FavoriteButton";
import ShareButton from "@/components/ShareButton";


function expectLabelInName(btn) {
  const visible = btn.textContent.trim();
  expect(visible.length, "button has visible text").toBeGreaterThan(0);
  const name = btn.getAttribute("aria-label") ?? visible;
  // Starts-with is the WCAG 2.5.3 best practice (and implies contains).
  expect(name.startsWith(visible), `name "${name}" must start with visible "${visible}"`).toBe(true);
}

describe("Label in Name — producer header actions (WCAG 2.5.3)", () => {
  it.each(["quiet", "inline"])("FavoriteButton %s: accessible name starts with the visible label", (variant) => {
    render(<FavoriteButton producerId={1} variant={variant} />);
    const btn = screen.getByRole("button", { pressed: false });
    expectLabelInName(btn);
    // Keeps the descriptive half (e2e locators match /הוסיפו למועדפים/).
    expect(btn.getAttribute("aria-label")).toContain(he.favorites.button.add_aria);
  });

  const subjects = ["business", "event", "experience", "recipe"];
  const cases = ["quiet", "outline", "default"].flatMap((v) => subjects.map((s) => [v, s]));
  it.each(cases)("ShareButton %s / %s: accessible name starts with the visible label", (variant, subject) => {
    render(<ShareButton url="https://x/y" title="חוות השקמה" variant={variant} subject={subject} />);
    const btn = screen.getByRole("button");
    expectLabelInName(btn);
  });

  it("ShareButton keeps the subject in the name (MEH-2465 follow-up)", () => {
    render(<ShareButton url="https://x/e/1" variant="quiet" subject="event" />);
    expect(screen.getByRole("button").getAttribute("aria-label")).toContain(he.share.modal_title_event);
  });
});

// MEH-4467: «שינוי» was announced as «לשינוי המספר». Hebrew glues a preposition
// to the word, so the visible word is inside the name only as part of another
// word, and "click שינוי" finds nothing. Compared here: the controls in CONTROLS
// whose name and visible words are written in place as t("key"), also inside
// a ? b : c and a && b.
// Blind spot: a name or a word that arrives as a prop, a variable or a chosen
// key, and a message with a {placeholder}.
const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(__dirname, "..");
const CONTROLS = new Set(["a", "button", "Link", "Button", "IconButton", "ExternalLink", "Pressable"]);
const words = (s) => ` ${s.replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase()} `;
const message = (messages, id) => id.split(".").reduce((node, part) => node?.[part], messages);

/** `t("key")` → "namespace.key", when `t` is a plain useTranslations("namespace"). */
function messageId(p, node) {
  if (node?.type !== "CallExpression" || node.callee.type !== "Identifier") return null;
  if (node.arguments[0]?.type !== "StringLiteral") return null;
  const bound = p.scope.getBinding(node.callee.name)?.path.node.init;
  const init = bound?.type === "AwaitExpression" ? bound.argument : bound;
  if (!["useTranslations", "getTranslations"].includes(init?.callee?.name)) return null;
  const ns = init.arguments[0];
  if (ns && ns.type !== "StringLiteral") return null;
  return [ns?.value, node.arguments[0].value].filter(Boolean).join(".");
}
/** `aria-hidden`, `aria-hidden="true"` or `aria-hidden={true}`; a value only the browser knows counts as shown. */
const isHidden = (el) => {
  const attr = el.openingElement.attributes.find((a) => a.name?.name === "aria-hidden");
  if (!attr) return false;
  return !attr.value || String(attr.value.value ?? attr.value.expression?.value) === "true";
};
const attribute = (el, name) => el.openingElement.attributes.find((a) => a.name?.name === name)?.value;

/** The message keys a node can draw. */
function visibleIds(p, node) {
  switch (node?.type) {
    case "JSXExpressionContainer":
      return visibleIds(p, node.expression);
    case "ConditionalExpression":
      return [...visibleIds(p, node.consequent), ...visibleIds(p, node.alternate)];
    case "LogicalExpression":
      return visibleIds(p, node.right);
    case "CallExpression": {
      const id = messageId(p, node);
      return id ? [id] : [];
    }
    case "JSXFragment":
      return node.children.flatMap((child) => visibleIds(p, child));
    case "JSXElement":
      if (isHidden(node) || /sr-only/.test(attribute(node, "className")?.value ?? "")) return [];
      return node.children.flatMap((child) => visibleIds(p, child));
    default:
      return [];
  }
}

function namesWithoutTheirWords(src, languages) {
  const hits = [];
  let compared = 0;
  traverse(parse(src, { sourceType: "module", plugins: ["jsx"] }), {
    JSXElement(p) {
      if (!CONTROLS.has(p.node.openingElement.name.name)) return;
      const nameId = messageId(p, attribute(p.node, "aria-label")?.expression);
      if (!nameId) return;
      for (const id of new Set(visibleIds(p, p.node))) {
        for (const messages of languages) {
          const [name, seen] = [message(messages, nameId), message(messages, id)];
          if (!name || !seen || /[{<]/.test(name + seen)) continue;
          compared += 1;
          if (!words(name).includes(words(seen))) hits.push(`"${seen}" is announced as "${name}" (${nameId})`);
        }
      }
    },
  });
  return { hits, compared };
}

describe("a control's name holds the words on it, across the site (WCAG 2.5.3)", () => {
  const SAMPLE = `function A() { const t = useTranslations("x"); return <a aria-label={t("name")}>{t("seen")}</a>; }`;

  it.each([
    ["the word glued to a preposition", "לשינוי המספר", 1],
    ["the word on its own", "שינוי המספר", 0],
  ])("%s", (_case, name, expected) => {
    expect(namesWithoutTheirWords(SAMPLE, [{ x: { name, seen: "שינוי" } }]).hits).toHaveLength(expected);
  });

  it.each([
    ["a Pressable", SAMPLE.replaceAll("a aria", "Pressable aria").replace("</a>", "</Pressable>")],
    ["a word that is there only sometimes", SAMPLE.replace('{t("seen")}', '{busy ? null : <b>{t("seen")}</b>}')],
    ["a word on each side of a choice", SAMPLE.replace('{t("seen")}', '{busy ? t("seen") : t("seen")}')],
    ["a word after a condition", SAMPLE.replace('{t("seen")}', '{busy && t("seen")}')],
    ["a word that is not hidden", SAMPLE.replace('{t("seen")}', '<b aria-hidden={false}>{t("seen")}</b>')],
    ["a server component", SAMPLE.replace("function", "async function").replace("useTranslations", "await getTranslations")],
  ])("reads %s", (_case, src) => {
    expect(namesWithoutTheirWords(src, [{ x: { name: "לשינוי המספר", seen: "שינוי" } }]).hits).toHaveLength(1);
  });

  // Only a name that is a plain call, aria-label={t("…")}, can be compared
  // (messageId), so only those files are parsed. One test for each file: all of
  // them in one test shared one 5 s limit, and a busy runner passed it.
  const files = ["app", "components"]
    .flatMap((dir) =>
      fs
        .readdirSync(path.join(ROOT, dir), { recursive: true })
        .filter((f) => /\.jsx?$/.test(f))
        .map((f) => path.join(dir, f)),
    )
    .map((file) => ({ file, src: fs.readFileSync(path.join(ROOT, file), "utf8") }))
    .filter(({ src }) => /aria-label=\{\s*\w+\(\s*["']/.test(src));
  let comparedInAll = 0;

  it.each(files)("no control in $file is announced without them", ({ src }) => {
    const { hits, compared } = namesWithoutTheirWords(src, [he, en]);
    comparedInAll += compared;
    expect(hits).toEqual([]);
  });

  it("the scan read something", () => {
    // Every file clean could also mean that the scan matched nothing.
    expect(comparedInAll).toBeGreaterThan(0);
  });
});
