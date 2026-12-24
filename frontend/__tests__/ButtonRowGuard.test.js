/**
 * Buttons that sit next to each other: one width, the action first, one look
 * for «ביטול» (Sapir 24/12/2026, MEH-4467; DESIGN.md «Actions in a row»).
 *
 * On the order page «לבטל את ההזמנה» was half as wide again as «מתאים לי»,
 * because each button was as wide as its own words. ActionRow existed, and 17
 * of about 115 rows used it. This reads every row of two or more <Button>s:
 *  1. the row is <ActionRow>, or it is in OWN_LAYOUT with the reason;
 *  2. a button that backs out («ביטול», «חזרה», «לא, …») is last and outlined;
 *  3. next to it, a button that deletes, removes or stops is red.
 *
 * Blind spots: a row whose second action is a <Link> or an <a>, a raw <button>,
 * a row drawn by two components, a label that is not a plain t("key"), and
 * how it looks (Playwright and the screenshots do that).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import he from "@/messages/he.json";

const ROOT = path.resolve(__dirname, "..");
const TOOLS = "small tools beside one row of a list";
const FOOTER = "a sheet's stuck footer: one under the other would cover the form on a phone";
const MIXED = "a wrapping row that also holds fields or links";
const STEP = "back and next around a label";

/** file → why its row is not an ActionRow. */
const OWN_LAYOUT = {
  "app/[locale]/admin/experiences/page.js": TOOLS,
  "app/[locale]/admin/recipes/page.js": TOOLS,
  "app/[locale]/dev/components/page.jsx": "the component gallery",
  "components/admin/AdminBusinessEventsPanel.jsx": TOOLS,
  "components/admin/AdminBusinessExperiencesPanel.jsx": TOOLS,
  "components/admin/AdminBusinessPostsPanel.jsx": TOOLS,
  "components/admin/AdminVerifiedPanel.jsx": MIXED,
  "components/admin/OwnerInvitePanel.jsx": MIXED,
  "components/CookieBanner.jsx": "kept as low as it can be on a phone (Sapir 24/12)",
  "components/dashboard/AvailabilityStatusCard.jsx": MIXED,
  "components/dashboard/orders/OrderDestinationsCard.jsx": TOOLS,
  "components/dashboard/orders/OrderMonthCard.jsx": STEP,
  "components/dashboard/RescuePublishForm.jsx": "both take the form's full width",
  "components/dashboard/staff/StaffCard.jsx": TOOLS,
  "components/group-buy/GroupBuyPickupList.jsx": TOOLS,
  "components/PersonalMatchSheet.jsx": FOOTER,
  "components/pricing/PricingAiFill.jsx": "two separate steps of a form",
  "components/producer/HolidayHoursRow.jsx": MIXED,
  "components/ProductOrganizer.jsx": MIXED,
  "components/public/CustomRequestSheet.jsx": FOOTER,
  "components/public/OrderSheet.jsx": FOOTER,
  "components/ui/DateField.jsx": "the date picker's own footer",
};
/** Rows whose order or colour is different on purpose: `file` or `file «label»`. */
const ON_PURPOSE = {
  "app/[locale]/favorites/FavoritesShare.jsx": "«להשאיר» stands where «הפסקת השיתוף» just was, so a double tap does not stop the link",
  "app/[locale]/order/[id]/OrderStatusClient.jsx «לבטל ולתקן»": "the order opens again to be fixed",
};

const BACK_OUT = /^(?:ביטול|בטלו|חזרה(?: .*)?|סגירה בלי שינוי|לא|לא, .*|להשאיר .*)$/;
const TAKES_AWAY = /^(?:כן, )?(?:מחיק|מחק|למחוק|להסיר|הסר|הסירי|לבטל|בטלו |ביטול |ניתוק|לנתק|לרוקן|לחסום|לעצור|הפסקת|להפסיק)/;

const message = (key) => {
  const v = key.split(".").reduce((o, k) => o?.[k], he);
  return typeof v === "string" ? v : null;
};
const isEl = (n, name) => n?.type === "JSXElement" && n.openingElement.name.name === name;

/** The <Button>s that can stand in this row, through `cond && …` and `a ? b : c`. A fragment inside is a row of its own. */
function buttonsOf(node) {
  const found = [];
  const add = (n) => {
    if (!n) return;
    if (isEl(n, "Button")) found.push(n);
    else if (n.type === "JSXExpressionContainer") add(n.expression);
    else if (n.type === "LogicalExpression") add(n.right);
    else if (n.type === "ConditionalExpression") { add(n.consequent); add(n.alternate); }
  };
  node.children.forEach(add);
  return found;
}

/** Every row of ≥2 buttons in a source: { tag, line, buttons: [{ variant, labels }] }. */
export function buttonRows(src) {
  const ns = {};
  for (const m of src.matchAll(/(\w+)\s*=\s*useTranslations\(\s*["']([^"']+)["']\s*\)/g)) ns[m[1]] = m[2];
  const labels = (el) => {
    const body = el.children.length ? src.slice(el.children[0].start, el.children.at(-1).end) : "";
    return [...body.matchAll(/\b(\w+)\(\s*["']([\w.]+)["']/g)]
      .map(([, fn, key]) => message(ns[fn] ? `${ns[fn]}.${key}` : key))
      .filter(Boolean);
  };
  const variant = (el) => {
    const attr = el.openingElement.attributes.find((a) => a.name?.name === "variant");
    return attr ? (attr.value.value ?? "dynamic") : "primary";
  };
  const rows = [];
  const walk = (n, around) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach((x) => walk(x, around)); return; }
    const tag = n.type === "JSXElement" ? n.openingElement.name.name : around;
    if (n.type === "JSXElement" || n.type === "JSXFragment") {
      const buttons = buttonsOf(n).map((el) => ({ variant: variant(el), labels: labels(el) }));
      if (buttons.length > 1) rows.push({ tag, line: n.loc.start.line, buttons });
    }
    for (const k in n) if (k !== "loc") walk(n[k], tag);
  };
  walk(parse(src, { sourceType: "module", plugins: ["jsx"] }).program);
  return rows;
}

const backsOut = (b) => b.labels.length > 0 && b.labels.every((l) => BACK_OUT.test(l));

/** What is wrong with one row, as text. */
export function rowProblems({ tag, buttons }) {
  const out = [];
  // A text button is a link in looks: it has no edge to be wider or narrower.
  if (tag !== "ActionRow" && buttons.filter((b) => b.variant !== "text").length > 1) out.push("width");
  const at = buttons.findIndex(backsOut);
  if (at === -1) return out;
  if (at !== buttons.length - 1) out.push("order");
  if (tag === "ActionRow" && buttons[at].variant !== "outlined") out.push("back-out look");
  for (const b of buttons) {
    const taking = b !== buttons[at] && b.labels.find((l) => TAKES_AWAY.test(l));
    if (taking && b.variant !== "danger") out.push(`not red «${taking}»`);
  }
  return out;
}

function sources() {
  const files = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${f.name}`;
      if (f.isDirectory()) walk(rel);
      else if (/\.jsx?$/.test(f.name)) files.push(rel);
    }
  };
  ["app", "components", "lib"].forEach(walk);
  return files;
}

describe("buttons in a row", () => {
  const usedLayout = new Set();
  const usedPurpose = new Set();
  let rows = 0;
  const hits = [];
  for (const file of sources()) {
    for (const row of buttonRows(fs.readFileSync(path.join(ROOT, file), "utf8"))) {
      rows += 1;
      for (const p of rowProblems(row)) {
        const label = p.match(/«.*»/)?.[0];
        if (p === "width" && OWN_LAYOUT[file]) usedLayout.add(file);
        else if (ON_PURPOSE[file]) usedPurpose.add(file);
        else if (label && ON_PURPOSE[`${file} ${label}`]) usedPurpose.add(`${file} ${label}`);
        else hits.push(`${file}:${row.line} ${p}: ${row.buttons.map((b) => `${b.variant}«${b.labels[0] ?? "?"}»`).join(" | ")}`);
      }
    }
  }

  it("every row is one width, action first, «ביטול» last and outlined, a removal in red", () => {
    expect(rows).toBeGreaterThan(80);
    expect(hits, "Use components/ui/ActionRow.jsx (DESIGN.md «Actions in a row»)").toEqual([]);
  });

  it("has no exception that nothing needs any more", () => {
    expect(Object.keys(OWN_LAYOUT).filter((f) => !usedLayout.has(f))).toEqual([]);
    expect(Object.keys(ON_PURPOSE).filter((f) => !usedPurpose.has(f))).toEqual([]);
  });

  const first = (jsx) => rowProblems(buttonRows(`const t = useTranslations("settings.products.delete_confirm"); const tAsk = useTranslations("ask_first"); const x = ${jsx};`)[0]);
  const cancel = (v) => `<Button variant="${v}">{t("cancel")}</Button>`;
  const remove = (v) => `<Button variant="${v}">{tAsk("recipe.confirm")}</Button>`;
  it.each([
    ["a right row", `<ActionRow>${remove("danger")}${cancel("outlined")}</ActionRow>`, []],
    ["a plain div", `<div>${remove("danger")}${cancel("outlined")}</div>`, ["width"]],
    ["cancel first", `<ActionRow>${cancel("outlined")}${remove("danger")}</ActionRow>`, ["order"]],
    ["cancel as a ghost", `<ActionRow>${remove("danger")}${cancel("ghost")}</ActionRow>`, ["back-out look"]],
    ["a removal in green", `<ActionRow>${remove("primary")}${cancel("outlined")}</ActionRow>`, ["not red «מחיקת המתכון»"]],
    ["behind a condition", `<div>{a && ${remove("danger")}}{b ? ${cancel("outlined")} : null}</div>`, ["width"]],
  ])("%s", (_name, jsx, want) => expect(first(jsx)).toEqual(want));
});
