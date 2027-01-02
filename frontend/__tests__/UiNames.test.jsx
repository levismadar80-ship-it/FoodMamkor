/**
 * Names of buttons, tabs and fields are bold on the screen, not quoted
 * (Sapir 31/12/2026). WRITE_UI_NAMES=1 rebuilds the list from the messages.
 */
import fs from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import he from "../messages/he.json";
import { uiNames } from "../components/ui/UiNames";
import { bareName } from "../lib/ui-names";

const FILE = path.resolve(__dirname, "../lib/ui-names.json");
const LEGAL = new Set(["terms", "terms_business", "privacy"]);
// On a screen somewhere, but quoted as a word or as what somebody says.
// What customers ask, as the assistant's prompts quote it.
const SAID = [he, en].flatMap((messages) => Object.values(messages.owner_assistant.prompts)).flatMap((text) => [...text.matchAll(/(?:שואלים|ask) "([^"]+)"/g)].map((found) => bareName(found[1])));
const NOT_NAMES = new Set([...SAID, "מהמקור", "צוות מהמקור", "כשר", "הגעתי דרך מהמקור", "הכול מוכן. לקוחות יכולים להזמין מהחנות שלכם", "Shop", "Business", "description", "מאשרים", "בית העסק ראה את הבקשה", "לא מקבלים הזמנות", "שעות רגילות בחג", "סגור זמנית", "כן", "לא", "The business has seen it", "Not accepting orders", "Regular hours on the holiday", "Temporarily closed", "No", "All set. Customers can order from your shop"]);
// Buttons and fields that no message of ours holds as a label: in our emails, joined from parts, or in Google, Excel and WhatsApp.
const OTHER_NAMES = ["ביטול ההרשמה", "הקבוצות שלי", "להציג רק", "נרשמו באתר", "עליי", "דיוק: מדויק", "שאלו על המוצר", "צור עסק", "כל מי שיש לו את הקישור", "שמירה בשם", "CSV UTF-8", "הוספת יומן", "מכתובת URL", "הודעת פתיחה", "הודעת היעדרות", "הזמנת אוכל", "נגמר", "כתובת לפרטי המוכר", "קישור לתשלום מראש", "זמן משלוח", "איסוף או ביקור אצלכם, בתיאום מראש", "משלוח לאזור שלי", "מק״ט",
  "Save As", "Save as", "Anyone with the link", "Signed up on the site", "Add calendar", "From URL", "Greeting message", "Away message", "Precision: exact", "Ask about this product", "Food ordering", "SKU"];

const texts = (node) => (typeof node === "string" ? [node] : Object.values(node).flatMap(texts));
function build(messages) {
  const labels = new Set(texts(messages).map(bareName));
  const quoted = Object.entries(messages).filter(([ns]) => !LEGAL.has(ns)).flatMap(([, node]) => texts(node))
    .flatMap((text) => [...text.matchAll(/"([^"]+)"|“([^”]+)”/g)].map((m) => bareName(m[1] ?? m[2])));
  return quoted.filter((name) => name && labels.has(name) && !NOT_NAMES.has(name));
}
const html = (node) => render(<p>{node}</p>).container.innerHTML;

describe("names of buttons, tabs and fields", () => {
  it("the list is what the messages quote and also show as a label, and the names from elsewhere", () => {
    const expected = `${JSON.stringify([...new Set([...build(he), ...build(en), ...OTHER_NAMES])].sort(), null, 1)}\n`;
    if (process.env.WRITE_UI_NAMES) fs.writeFileSync(FILE, expected);
    expect(fs.readFileSync(FILE, "utf8"), "run: WRITE_UI_NAMES=1 npx vitest run __tests__/UiNames.test.jsx").toBe(expected);
  });

  it("a name is bold and loses its marks, also after a prefix letter", () => {
    expect(html(uiNames('לוחצים על "שמירה" ב"הגדרות".'))).toBe('<p><span>לוחצים על <strong class="font-semibold">שמירה</strong> ב<strong class="font-semibold">הגדרות</strong>.</span></p>');
  });

  it("a quotation or a product keeps its marks", () => {
    expect(html(uiNames('המוצר "לחם כוסמין" אזל'))).toBe('<p>המוצר "לחם כוסמין" אזל</p>');
  });

  it("a link that is a name loses the marks around it, and the names after it stay whole", () => {
    expect(html(uiNames(['ב"', <a key="a" href="/x">הגדרות</a>, '", בכפתור "שמירה".']))).toBe('<p>ב<a href="/x">הגדרות</a><span>, בכפתור <strong class="font-semibold">שמירה</strong>.</span></p>');
    expect(html(uiNames(['המוצר "', <a key="a" href="/x">לחם כוסמין</a>, '" אזל']))).toBe('<p>המוצר "<a href="/x">לחם כוסמין</a>" אזל</p>');
  });

  it("a stray mark before a name does not take the name's mark", () => {
    expect(html(uiNames('" ואז לוחצים "שמירה".'))).toBe('<p><span>" ואז לוחצים <strong class="font-semibold">שמירה</strong>.</span></p>');
  });

  it("text without a name, an element and nothing come back as they were", () => {
    const element = <b>x</b>;
    expect(uiNames("בלי שמות")).toBe("בלי שמות");
    expect(uiNames(element)).toBe(element);
    expect(uiNames(null)).toBeNull();
    expect(html(uiNames(['ב"הגדרות" ', <a key="a" href="/x">כאן</a>]))).toBe('<p><span>ב<strong class="font-semibold">הגדרות</strong> </span><a href="/x">כאן</a></p>');
  });
});
