/**
 * One field per kind of answer (MEH-4821, Sapir 1/1/2027): an email is
 * <EmailField>, a phone is <PhoneField>, and <Input> gives a number its side
 * and its keypad. Before, the same email field had 8 looks and 6 error texts,
 * because each form chose them.
 * Blind spots: a `type` that comes in as a prop, attributes in a spread.
 */
import { describe, it, expect } from "vitest";
import { elements, sourceFiles } from "./_field-owner";

const OWN = {
  "components/ui/EmailField.jsx": "the owner",
  "components/ui/PhoneField.jsx": "the owner",
  "components/Footer.jsx": "the newsletter pill: a field and its button in one shape (ui/FieldAction)",
};
const GALLERY = /^app\/(\[locale\]\/)?dev\//;
const SIDE = /(^|\s)(text-start|text-end|text-left|text-right|rtl:text-right)(\s|$)/;

export function problems(file, src) {
  if (OWN[file] || GALLERY.test(file)) return [];
  return elements(src).flatMap(({ name, line, attrs }) => {
    const at = `${file}:${line}`;
    if (["Input", "input"].includes(name) && ["email", "tel"].includes(attrs.type)) {
      return [`${at} type="${attrs.type}": use ${attrs.type === "email" ? "EmailField" : "PhoneField"}`];
    }
    const typed = ["EmailField", "PhoneField"].includes(name) || (name === "Input" && attrs.type === "number");
    if (!typed) return [];
    const out = [];
    if (attrs.dir) out.push(`${at} dir: the field owns its direction`);
    if (SIDE.test(String(attrs.className ?? ""))) out.push(`${at} text side: the field owns it`);
    if (name !== "Input" && attrs.inputMode) out.push(`${at} inputMode: the field owns its keypad`);
    return out;
  });
}

describe("email, phone and number fields", () => {
  it("come from their one owner, with nothing chosen again", () => {
    const bad = sourceFiles().filter(({ src }) => /<(Input|input|EmailField|PhoneField)\b/.test(src)).flatMap(({ file, src }) => problems(file, src));
    expect(bad).toEqual([]);
  });
  // A new password is components/PasswordInput, an existing one ui/PasswordField.
  const HAND_MADE = /\btype=(?:"password"|\{[^}]*["']password["'])/;
  it("a password field is not made by hand", () => {
    const owners = ["components/PasswordInput.jsx", "components/ui/PasswordField.jsx"];
    const code = (src) => src.split("\n").filter((line) => !line.trimStart().startsWith("*")).join("\n");
    const bad = sourceFiles().filter(({ file, src }) => !owners.includes(file) && !GALLERY.test(file) && HAND_MADE.test(code(src)));
    expect(bad.map(({ file }) => file)).toEqual([]);
    expect('<input type={shown ? "text" : "password"} />').toMatch(HAND_MADE);
  });
  it("sees each way back to the old state", () => {
    const see = (jsx) => problems("components/X.jsx", `export default () => ${jsx};`);
    expect(see('<Input type="email" />')).toHaveLength(1);
    expect(see('<input type="tel" />')).toHaveLength(1);
    expect(see('<EmailField dir="ltr" className="w-full text-start" inputMode="email" />')).toHaveLength(3);
    expect(see('<Input type="number" dir="ltr" />')).toHaveLength(1);
    expect(see('<EmailField value={x} />')).toEqual([]);
  });
});
