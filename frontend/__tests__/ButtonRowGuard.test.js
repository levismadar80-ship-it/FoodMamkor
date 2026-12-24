/**
 * Buttons that sit next to each other: one width, the action first, one look
 * for «ביטול» (Sapir 24/12/2026, MEH-4467; DESIGN.md «Actions in a row»).
 *
 * On the order page «לבטל את ההזמנה» was half as wide again as «מתאים לי»,
 * because each button was as wide as its own words. ActionRow existed, and 17
 * of about 115 rows used it. This reads every row of two or more <Button>s:
 *  1. the row is <ActionRow>, or it is in OWN_LAYOUT with the reason;
 *  2. a button that backs out («ביטול», «חזרה», «לא, …») is last and outlined;
 *  3. next to it, a button that deletes, removes or stops is red;
 *  4. one filled button at a time (24/12, after a second review);
 *  5. no button says only «אישור» or «בסדר»: it names what happens;
 *  6. a button that greys while a request runs shows it (`busy` or `loading`,
 *     or its words change), whether it is a Button, a Pressable, an IconButton
 *     or a raw <button>. With `busy`
 *     next to it, `loading` on the same state would spin for its press: both
 *     take `busy`. Not checked here.
 *
 * A <Pressable> drawn as a pill or a box counts next to a <Button>.
 *
 * Blind spots: a row whose second action is a <Link>, an <a> or a raw <button>,
 * a row drawn by two components or by .map(), buttons wrapped one by one, a
 * busy state under a name that BUSY does not know, `disabled` in a spread, a field, a switch or a
 * component of its own that only greys, a label that is not a plain t("key") or whose t came in as a prop, and how it
 * looks (Playwright and the screenshots do that).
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
const STACK = "always one under the other, both full width";
const STEP = "back and next around a label";

/** file → why its rows are not an ActionRow. `[why, n]` when it has n such rows; one more fails. */
const OWN_LAYOUT = {
  "app/[locale]/admin/experiences/page.js": TOOLS,
  "app/[locale]/admin/kashrut/page.js": TOOLS,
  "app/[locale]/admin/outreach/page.jsx": TOOLS,
  "app/[locale]/admin/recipes/page.js": TOOLS,
  "app/[locale]/dev/components/page.jsx": ["the component gallery", 2],
  "app/[locale]/register/producer/steps/ConfirmUpgradedStep.jsx": STACK,
  "components/admin/AdminBusinessEventsPanel.jsx": TOOLS,
  "components/admin/AdminBusinessExperiencesPanel.jsx": TOOLS,
  "components/admin/AdminVerifiedPanel.jsx": MIXED,
  "components/admin/OwnerInvitePanel.jsx": MIXED,
  "components/CookieBanner.jsx": "kept as low as it can be on a phone (Sapir 24/12)",
  "components/dashboard/AvailabilityStatusCard.jsx": MIXED,
  "components/dashboard/orders/OrderDestinationsCard.jsx": TOOLS,
  "components/dashboard/orders/OrderMonthCard.jsx": STEP,
  "components/dashboard/RescuePublishForm.jsx": "both take the form's full width",
  "components/dashboard/staff/StaffCard.jsx": TOOLS,
  "components/group-buy/GroupBuyPickupList.jsx": TOOLS,
  "components/dashboard/RescueOrderRow.jsx": TOOLS,
  "components/LocationModal.jsx": "the sheet itself: its X and its button are not a row",
  "components/PersonalMatchSheet.jsx": FOOTER,
  "components/pricing/PricingAiFill.jsx": "two separate steps of a form",
  "components/producer/HolidayHoursRow.jsx": MIXED,
  "components/ProductOrganizer.jsx": MIXED,
  "components/public/CustomRequestSheet.jsx": FOOTER,
  "components/public/OrderSheet.jsx": FOOTER,
  "components/ui/DateField.jsx": "the date picker's own footer",
};
/** Rows whose order or colour is different on purpose: `file «label»`. */
const ON_PURPOSE = {
  "app/[locale]/favorites/FavoritesShare.jsx «להשאיר את השיתוף»": "«להשאיר» stands where «הפסקת השיתוף» just was, so a double tap does not stop the link",
  "app/[locale]/order/[id]/OrderStatusClient.jsx «לבטל ולתקן»": "the order opens again to be fixed",
  "components/ui/DateField.jsx «סגירה»": "the picker is a small panel: clearing the field deletes nothing that was saved",
};

const BACK_OUT = /^(?:ביטול|סגירה|סגרו|בטלו|סגירה בלי שינוי|לא|חזרה)$|^(?:חזרה |לא, |להשאיר )/;
const TAKES_AWAY = /^(?:כן, )?(?:מחיק|מחק|למחוק|להסיר|הסר|הסירי|לבטל|בטלו |ביטול |ניתוק|לנתק|לרוקן|לחסום|לעצור|הפסקת|להפסיק)/;

const message = (key) => {
  const v = key.split(".").reduce((o, k) => o?.[k], he);
  return typeof v === "string" ? v : null;
};
const isEl = (n, name) => n?.type === "JSXElement" && n.openingElement.name.name === name;

const classOf = (n) => n.openingElement.attributes.find((a) => a.name?.name === "className")?.value?.value ?? "";

/** A Pressable with an edge or a fill of its own. */
const isPill = (n) => isEl(n, "Pressable") && /(?:^|\s)(?:border|bg-\S+)(?:\s|$)/.test(classOf(n));

/** The <Button>s that can stand in this row, through `cond && …` and `a ? b : c`. A fragment inside is a row of its own. */
function buttonsOf(node) {
  const found = [];
  const add = (n) => {
    if (!n) return;
    if (isEl(n, "Button") || isPill(n)) found.push(n);
    else if (n.type === "JSXExpressionContainer") add(n.expression);
    else if (n.type === "LogicalExpression") add(n.right);
    else if (n.type === "ConditionalExpression") { add(n.consequent); add(n.alternate); }
  };
  node.children.forEach(add);
  // Two hand-made controls with no Button beside them are something else (tabs, page numbers).
  return found.some((n) => isEl(n, "Button")) ? found : [];
}

/** How many filled buttons can show at once: the two sides of `a ? b : c` never do. */
function filledAtOnce(n, variant) {
  if (!n) return 0;
  if (isEl(n, "Button")) return ["primary", "danger"].includes(variant(n)) ? 1 : 0;
  if (isPill(n)) return /(?:^|\s)bg-(?:primary|accent|danger)(?:-[67]00)?(?:\s|$)/.test(classOf(n)) ? 1 : 0;
  if (n.type === "JSXExpressionContainer") return filledAtOnce(n.expression, variant);
  if (n.type === "LogicalExpression") return filledAtOnce(n.right, variant);
  if (n.type === "ConditionalExpression") return Math.max(filledAtOnce(n.consequent, variant), filledAtOnce(n.alternate, variant));
  return 0;
}

/** Every row of ≥2 buttons in a source: { tag, line, filled, buttons: [{ variant, labels }] }. */
export function buttonRows(src) {
  const program = parse(src, { sourceType: "module", plugins: ["jsx"] }).program;
  // One file often has a `t` per component, each with its own namespace: the
  // innermost function around the call decides.
  const decls = [];
  const collect = (n, fn) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach((x) => collect(x, fn)); return; }
    const inside = /Function/.test(n.type ?? "") ? n : fn;
    if (n.type === "VariableDeclarator" && n.init?.callee?.name === "useTranslations") {
      decls.push({ name: n.id.name, ns: n.init.arguments[0]?.value ?? "", from: fn.start, to: fn.end });
    }
    for (const k in n) if (k !== "loc") collect(n[k], inside);
  };
  collect(program, program);
  const nsAt = (name, pos) => decls.filter((d) => d.name === name && d.from <= pos && pos <= d.to)
    .sort((a, b) => (a.to - a.from) - (b.to - b.from))[0]?.ns;
  const labels = (el) => {
    const body = el.children.length ? src.slice(el.children[0].start, el.children.at(-1).end) : "";
    return [...body.matchAll(/\b(\w+)\(\s*["']([\w.]+)["']/g)]
      .map(([, fn, key]) => { const ns = nsAt(fn, el.start); return message(ns ? `${ns}.${key}` : key); })
      .filter(Boolean);
  };
  const variant = (el) => {
    const attr = el.openingElement.attributes.find((a) => a.name?.name === "variant");
    if (!isEl(el, "Button")) return "by hand";
    if (!attr) return "primary";
    if (attr.value.value) return attr.value.value;
    // `destructive ? "danger" : "primary"`: the row turns red itself.
    return /"danger"/.test(src.slice(attr.start, attr.end)) ? "danger" : "dynamic";
  };
  const rows = [];
  const walk = (n, around) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach((x) => walk(x, around)); return; }
    const tag = n.type === "JSXElement" ? n.openingElement.name.name : around;
    if (n.type === "JSXElement" || n.type === "JSXFragment") {
      const buttons = buttonsOf(n).map((el) => ({ variant: variant(el), labels: labels(el) }));
      const filled = n.children.reduce((sum, c) => sum + filledAtOnce(c, variant), 0);
      if (buttons.length > 1) rows.push({ tag, line: n.loc.start.line, filled, buttons });
    }
    for (const k in n) if (k !== "loc") walk(n[k], tag);
  };
  walk(program);
  return rows;
}

const backsOut = (b) => b.labels.length > 0 && b.labels.every((l) => BACK_OUT.test(l));

/** What is wrong with one row, as text. */
export function rowProblems({ tag, filled, buttons }) {
  const out = [];
  // A text button is a link in looks: it has no edge to be wider or narrower.
  if (tag !== "ActionRow" && buttons.filter((b) => b.variant !== "text").length > 1) out.push("width");
  if (filled > 1) out.push("two filled");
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

/** Labels that name nothing. A key called `approve` is the act itself, next to «דחייה». */
export function bareWords(messages) {
  const out = [];
  const walk = (node, at) => {
    for (const [k, v] of Object.entries(node)) {
      if (v && typeof v === "object") walk(v, `${at}${k}.`);
      else if (k !== "approve" && /^(?:אישור|בסדר|אוקיי|OK)$/.test(v)) out.push(`${at}${k}`);
    }
  };
  walk(messages, "");
  return out;
}

const BUSY = /busy|submitting|saving|sending|deleting|removing|cancell?ing|loading|pending|working|posting|publishing|uploading|creating|updating|confirming|searching|validating/i;
const WAY_OUT = /\(\s*["'](?:close|[\w.]*\.close|[\w.]*cancel|[\w.]*(?<!bring_)back|[\w.]*_no|[\w.]*_dismiss)["']/;
const SENDS = /\b(?:run|save|submit|send|remove|delete)\(/;
const PRESSED_BY_HAND = ["Button", "Pressable", "IconButton", "ShowMore", "GoogleButton", "button"];
/** Switches that flip under the finger, before the server answers: the flip is the sign. */
const FLIPS_AT_ONCE = {
  "components/ProductsSection.jsx": "the star fills at once",
  "components/SaveButton.jsx": "the heart fills at once",
};
/** Buttons that only grey while a request runs, the way out left aside: { line, flips }. */
export function silentBusy(src) {
  const found = [];
  // `const blocked = busy || !ready` greys for the same reason as `busy`.
  const named = new Map([...src.matchAll(/const (\w+) = ([^;\n]+);/g)].map((m) => [m[1], m[2]]));
  const isBusy = (text) => BUSY.test(text) || (text.match(/\w+/g) ?? []).some((w) => BUSY.test(named.get(w) ?? ""));
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (PRESSED_BY_HAND.some((name) => isEl(n, name))) {
      const attr = (name) => n.openingElement.attributes.find((a) => a.name?.name === name);
      const text = (a) => (a ? src.slice(a.start, a.end) : "");
      const body = n.children.length ? src.slice(n.children[0].start, n.children.at(-1).end) : "";
      // t("pending") is a label, not a state that changes the words.
      const changes = BUSY.test(body.replace(/\(\s*(?:"[^"]*"|'[^']*')/g, ""));
      // «ביטול» that sends a request itself (a waiting list) is no way out.
      const wayOut = (WAY_OUT.test(body) || WAY_OUT.test(text(attr("label")))) && !SENDS.test(text(attr("onClick")));
      // On GoogleButton `busy` only greys: another sign-in runs.
      const google = isEl(n, "GoogleButton");
      const shows = attr("loading") || (!google && attr("busy"));
      if (isBusy(text(attr(google ? "busy" : "disabled"))) && !shows && !changes && !wayOut) {
        found.push({ line: n.loc.start.line, flips: Boolean(attr("aria-pressed")) });
      }
    }
    for (const k in n) if (k !== "loc") walk(n[k]);
  };
  walk(parse(src, { sourceType: "module", plugins: ["jsx"] }).program);
  return found;
}

describe("buttons in a row", () => {
  const usedLayout = {};
  const usedPurpose = new Set();
  const usedFlip = new Set();
  const silent = [];
  let rows = 0;
  const hits = [];
  for (const file of sources()) {
    const src = fs.readFileSync(path.join(ROOT, file), "utf8");
    for (const { line, flips } of silentBusy(src)) {
      if (flips && FLIPS_AT_ONCE[file]) usedFlip.add(file);
      else silent.push(`${file}:${line}`);
    }
    for (const row of buttonRows(src)) {
      rows += 1;
      for (const p of rowProblems(row)) {
        const purpose = row.buttons.flatMap((b) => b.labels).map((l) => `${file} «${l}»`).find((k) => ON_PURPOSE[k]);
        if (p === "width" && OWN_LAYOUT[file]) usedLayout[file] = (usedLayout[file] ?? 0) + 1;
        else if (p === "two filled" && file.includes("/dev/")) continue; // the component gallery shows them all
        else if (p !== "width" && purpose) usedPurpose.add(purpose);
        else hits.push(`${file}:${row.line} ${p}: ${row.buttons.map((b) => `${b.variant}«${b.labels[0] ?? "?"}»`).join(" | ")}`);
      }
    }
  }

  it("every row is one width, action first, «ביטול» last and outlined, a removal in red", () => {
    expect(rows).toBeGreaterThan(80);
    expect(hits, "Use components/ui/ActionRow.jsx (DESIGN.md «Actions in a row»)").toEqual([]);
  });

  it("no button says only «אישור» or «בסדר»", () => {
    expect(bareWords(he)).toEqual([]);
    expect(bareWords({ modal: { submit: "אישור", approve: "אישור", save: "שמירה" } })).toEqual(["modal.submit"]);
  });

  it("no button greys without showing that it works", () => {
    expect(silent, "Pass busy={busy} to the button, not disabled={busy}: the pressed one shows a spinner").toEqual([]);
    const btn = (props, body, tag = "Button") => silentBusy(`const x = <${tag} ${props}>${body}</${tag}>;`).length;
    expect(btn("disabled={busy}", '{t("save")}')).toBe(1);
    expect(btn("disabled={busy} loading={busy}", '{t("save")}')).toBe(0);
    expect(btn("busy={busy}", '{t("save")}')).toBe(0);
    expect(btn("disabled={busy}", '{busy ? t("saving") : t("save")}')).toBe(0);
    expect(btn("disabled={busy}", '{t("common.cancel")}')).toBe(0);
    for (const tag of PRESSED_BY_HAND) expect(btn(tag === "GoogleButton" ? "busy={busy}" : "disabled={busy}", '{t("save")}', tag), tag).toBe(1);
    expect(btn("onClick={() => run(cancel)} disabled={busy}", '{t("cancel")}')).toBe(1);
    expect(btn("onClick={() => setOpen(false)} disabled={busy}", '{t("cancel")}')).toBe(0);
    expect(btn("busy={busy} loading={mine}", '{t("save")}', "GoogleButton")).toBe(0);
    expect(silentBusy('const blocked = busy || !ready; const x = <Button disabled={blocked}>{t("save")}</Button>;')).toHaveLength(1);
    expect(silentBusy('const blocked = !ready; const x = <Button disabled={blocked}>{t("save")}</Button>;')).toHaveLength(0);
    expect(btn("disabled={busy}", "{children}", "Switch")).toBe(0);
    for (const state of ["actionLoading === row.id", "resendSending", "isBusy(`block:${id}`)", 'phase === "busy"', "cancelling"]) {
      expect(btn(`disabled={${state}}`, '{t("save")}'), state).toBe(1);
    }
    expect(btn("disabled={busy}", '{t("pending")}')).toBe(1);
    expect(btn('disabled={s === "sending"}', '{s === "sending" ? t("a") : t("b")}')).toBe(0);
    expect(btn('label={t("close")} disabled={busy}', "<X />", "IconButton")).toBe(0);
  });

  it("has no exception that nothing needs any more", () => {
    const allowed = Object.fromEntries(Object.entries(OWN_LAYOUT).map(([f, why]) => [f, Array.isArray(why) ? why[1] : 1]));
    expect(usedLayout).toEqual(allowed);
    expect([...usedFlip].sort()).toEqual(Object.keys(FLIPS_AT_ONCE));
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
    ["two filled", `<ActionRow><Button>{t("a")}</Button>${remove("danger")}</ActionRow>`, ["two filled"]],
    ["one filled or the other", `<ActionRow>{a ? <Button>{t("a")}</Button> : ${remove("danger")}}${cancel("outlined")}</ActionRow>`, []],
    ["behind a condition", `<div>{a && ${remove("danger")}}{b ? ${cancel("outlined")} : null}</div>`, ["width"]],
    ["a hand-made pill beside a button", `<div>${remove("danger")}<Pressable className="px-4 border">{t("cancel")}</Pressable></div>`, ["width"]],
  ])("%s", (_name, jsx, want) => expect(first(jsx)).toEqual(want));

  it("reads each component's own t", () => {
    const [a, b] = buttonRows(`function A(){ const t = useTranslations("ask_first"); return <ActionRow><Button>{t("recipe.confirm")}</Button><Button/></ActionRow>; }
      function B(){ const t = useTranslations("settings.products.delete_confirm"); return <ActionRow><Button/><Button>{t("cancel")}</Button></ActionRow>; }`);
    expect([a.buttons[0].labels, b.buttons[1].labels]).toEqual([["מחיקת המתכון"], ["ביטול"]]);
  });
});
