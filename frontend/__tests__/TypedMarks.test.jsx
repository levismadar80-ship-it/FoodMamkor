/**
 * MEH-4467 (Sapir 30/12/2026): a symbol is drawn, never typed. 26 links ended
 * in a typed «←» while others drew the arrow, so the two looked different, a
 * screen reader said «left arrow», and the typed one cannot flip per locale.
 * The words live in the messages; ui/MarkedText draws the symbol.
 */
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import MarkedText from "@/components/ui/MarkedText";
import he from "@/messages/he.json";
import en from "@/messages/en.json";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";

const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(__dirname, "..");

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.jsx?$/.test(entry.name) ? [full] : [];
  });
}

/** Lines whose own text starts or ends with a typed mark. */
function typedInCode(src) {
  if (!/[←→✓]/.test(src)) return [];
  const hits = [];
  const look = (node, text) => {
    if (typed(text)) hits.push(node.loc.start.line);
  };
  traverse(parse(src, { sourceType: "module", plugins: ["jsx"] }), {
    StringLiteral: ({ node }) => look(node, node.value),
    TemplateElement: ({ node }) => look(node, node.value.raw),
    JSXText: ({ node }) => look(node, node.value),
  });
  return hits;
}

const flat = (node, path = "") =>
  typeof node === "string" ? [[path, node]]
    : Object.entries(node ?? {}).flatMap(([k, v]) => flat(v, path ? `${path}.${k}` : k));

// Admin screens are Sapir's own; the sign-in and joining buttons lose their
// arrow in PR 8433. A path inside another app («קישורים ← הוספה») is a sentence.
const LEFT = /^(?:admin\.|auth\.login\.register_cta$|auth\.register\.producer\.actions\.(?:next|submit)$)/;
const typed = (text) => /^\s*[←→✓]|[←→✓]\s*$|\{[←→✓]|[←→✓]\}/.test(text);

describe("typed symbols", () => {
  it("control: the matcher sees a start, an end and a plural branch, not a path", () => {
    expect(["→ הקודם", "הבא ←", "נשמר ✓", "{n, plural, one {✓ סל} other {סלים}}", "{n, plural, one {לסל ←} other {x}}"].map(typed))
      .toEqual([true, true, true, true, true]);
    expect(typed("בדף העסק: הוספת כפתור ← הדבקת הקישור.")).toBe(false);
  });

  it.each([["he", he], ["en", en]])("no message of %s starts or ends with one", (_, messages) => {
    expect(flat(messages).filter(([key, text]) => !LEFT.test(key) && typed(text)).map(([key]) => key)).toEqual([]);
  });

  it("no text in the code is one either", () => {
    // The map pin is a string of HTML; IconScaleGuard's admin screens are out as above.
    const PIN = "components/MapComponent.jsx";
    const files = ["app", "components"].flatMap((dir) => walk(path.join(ROOT, dir)))
      .filter((file) => !/[\\/]admin[\\/]/.test(file) && !file.endsWith(PIN));
    expect(files.length, "corpus control").toBeGreaterThan(300);
    const offenders = files.flatMap((file) => typedInCode(fs.readFileSync(file, "utf8")).map((hit) => `${path.relative(ROOT, file)}:${hit}`));
    expect(offenders, "use ui/MarkedText").toEqual([]);
  }, 60_000);

  it("control: a typed mark in JSX text, a string and a template is seen, a comment is not", () => {
    expect(typedInCode('// ✓ fine\nconst X = () => <a title={`✓ ${t("paid")}`}>{"הבא ←"}<b>→</b></a>;')).toHaveLength(3);
  });

  it.each([["next", "להרשמה\u00a0"], ["back", "\u00a0להרשמה"], ["done", "\u00a0להרשמה"]])("%s draws one hidden symbol beside the words", (mark, text) => {
    const { container } = render(<MarkedText mark={mark}>להרשמה</MarkedText>);
    const icons = container.querySelectorAll("svg");
    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveAttribute("aria-hidden", "true");
    expect(container.textContent).toBe(text);
  });
});
