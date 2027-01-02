/**
 * MEH-3060 — a back link is <BackLink>, everywhere.
 *
 * Before: hand-rolled back links with four looks (muted, underlined, plain,
 * with or without an arrow), an arrow typed into the copy ("→ חזרה…") that
 * screen readers read aloud and that cannot flip per locale, and one icon
 * (GuideArticle) that pointed FORWARD in Hebrew. components/ui/BackLink owns
 * the arrow, its direction, the focus ring and the colour.
 *
 * Two checks:
 *   1. a <Link>/<a> whose text is t("…back…") is a hand-rolled back link;
 *   2. a back-label message value carries no typed arrow.
 *   3. one label names one place (MEH-4467): «חזרה לשיתוף» led to the
 *      dashboard's first page from two screens that borrowed the QR card's
 *      label, whose words had changed since.
 *   4. a back label says where it leads («חזרה להזמנות»), as Shopify asks of
 *      its own: never «הזמנות» or «חזרה» alone (Sapir 01/01/2027);
 *   5. a button that steps back with its own arrow is <BackLink onClick>.
 * Blind spot: a back link whose key does not start with "back"; for 3, a
 * href or a namespace that is not written as a string.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";

const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(__dirname, "..");
const BACK_KEY = /(?:^|\.)back(?:_[a-z_]+)?$/;

// Owned by #4422 (event/experience back row) on 13/11 — lift when it lands.
const EXEMPT_FILES = new Set([
  "app/[locale]/events/[id]/EventDetailClient.jsx",
  "app/[locale]/experiences/[id]/ExperienceDetailClient.jsx",
]);
const EXEMPT_KEYS = new Set([
]);

export function handRolledBackLinks(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  const hits = [];
  traverse(ast, {
    JSXElement(p) {
      const name = p.node.openingElement.name.name;
      if (name !== "Link" && name !== "a") return;
      // A link dressed as a button (green fill or outline) is an ACTION that
      // happens to go home — ActionShapeGuard owns its shape, not this guard.
      const value = p.node.openingElement.attributes.find((a) => a.name?.name === "className")?.value;
      if (value?.type === "JSXExpressionContainer" && /^\{`?(?:\$\{)?buttonLook\((?:\)|"(?:primary|outlined|secondary|onDark|danger)")/.test(src.slice(value.start, value.end))) return;
      const cls = value?.value ?? "";
      if (/(?:^|\s)(?:bg|border)-primary(?:-dark)?(?:\s|$)/.test(cls)) return;
      p.traverse({
        CallExpression(c) {
          const callee = c.node.callee;
          const arg = c.node.arguments[0];
          if (callee.type === "Identifier" && /^t/.test(callee.name) && arg?.type === "StringLiteral" && BACK_KEY.test(arg.value)) {
            hits.push(`${name}(${arg.value})@${p.node.loc.start.line}`);
          }
        },
      });
    },
  });
  return hits;
}

function arrowedBackLabels(messages, prefix = "", exempt = EXEMPT_KEYS) {
  const out = [];
  for (const [k, v] of Object.entries(messages)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") out.push(...arrowedBackLabels(v, key, exempt));
    else if (typeof v === "string" && BACK_KEY.test(key) && /^\s*[→←]|[→←]\s*$/.test(v) && !exempt.has(key)) out.push(`${key}: ${v}`);
  }
  return out;
}

/** Every back link written with a plain href: [label text, href]. */
export function backTargets(src, messages) {
  const names = Object.fromEntries([...src.matchAll(/const (\w+) = (?:await )?(?:use|get)Translations\("([\w.]*)"\)/g)].map((m) => [m[1], m[2]]));
  const links = src.matchAll(/(?:back=\{\{\s*|<BackLink\b[^>]*?)href(?::\s*|=)"([^"]+)"[^>]*?label(?::\s*|=\{)(\w+)\("([\w.]+)"/g);
  return [...links].flatMap(([, href, t, key]) => {
    const text = `${names[t]}.${key}`.split(".").reduce((node, part) => node?.[part], messages);
    return typeof text === "string" ? [[text, href]] : [];
  });
}

/** Buttons that draw the back arrow themselves. */
export function handMadeBackButtons(src) {
  const hits = [];
  traverse(parse(src, { sourceType: "module", plugins: ["jsx"] }), {
    JSXElement(p) {
      if (p.node.openingElement.name.name !== "ArrowRight") return;
      const button = p.findParent((up) => up.isJSXElement() && ["Pressable", "button"].includes(up.node.openingElement.name.name));
      const text = button && src.slice(button.node.start, button.node.end);
      if (text && /\bltr:rotate-180\b/.test(text) && /\bt\w*\("[\w.]*back\w*"/.test(text)) hits.push(button.node.loc.start.line);
    },
  });
  return hits;
}

/** Labels that lead to more than one place. */
function labelsWithTwoTargets(pairs) {
  const places = new Map();
  for (const [text, href] of pairs) places.set(text, (places.get(text) ?? new Set()).add(href));
  return [...places].filter(([, hrefs]) => hrefs.size > 1).map(([text, hrefs]) => `${text}: ${[...hrefs].join(" , ")}`);
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (!full.endsWith(`${path.sep}ui`)) walk(full, out); }
    else if (/\.(jsx|js)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) out.push(full);
  }
  return out;
}

describe("MEH-3060 — back links are <BackLink>", () => {
  it("self-test: hand-rolled shapes red, BackLink and buttons don't", () => {
    // anchored to the pre-MEH-3060 admin/producers/new/page.js:24 shape
    const before = 'const X = () => <Link href="/admin?tab=producers" className="text-sm text-muted">{t("common.back")}</Link>;';
    expect(handRolledBackLinks(before)).toEqual(["Link(common.back)@1"]);
    expect(handRolledBackLinks('const X = () => <a href="/">{t("back_to_list")}</a>;')).toEqual(["a(back_to_list)@1"]);
    expect(handRolledBackLinks('const X = () => <BackLink href="/" label={t("back")} />;')).toEqual([]);
    expect(handRolledBackLinks('const X = () => <button onClick={f}>{t("back")}</button>;')).toEqual([]);
    // an action-styled link (RegisterClient email_sent «חזרה לדף הראשי») is an action, not a back link
    expect(handRolledBackLinks('const X = () => <Link href="/" className="block border-2 border-primary-dark text-primary-dark">{t("back_home")}</Link>;')).toEqual([]);
    expect(handRolledBackLinks('const X = () => <Link href="/" className={buttonLook()}>{t("back_cta")}</Link>;')).toEqual([]);
    // a text or ghost look is still a hand-made back link
    expect(handRolledBackLinks('const X = () => <Link href="/" className={buttonLook("text")}>{t("back_cta")}</Link>;')).toEqual(["Link(back_cta)@1"]);
    expect(handRolledBackLinks('const X = () => <Link href="/" className={look}>{t("back_cta")}</Link>;')).toEqual(["Link(back_cta)@1"]);
    expect(handRolledBackLinks('const X = () => <Link href="/">{t("background_title")}</Link>;')).toEqual([]);
    expect(arrowedBackLabels({ recipes: { edit: { back: "→ חזרה למתכונים" } } })).toEqual(["recipes.edit.back: → חזרה למתכונים"]);
    expect(arrowedBackLabels({ recipes: { edit: { back: "חזרה למתכונים" } } })).toEqual([]);
  });

  it("no hand-rolled back link in app/ or components/", () => {
    const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d)));
    expect(files.length, "corpus control").toBeGreaterThan(200);
    const offenders = [];
    for (const f of files) {
      const rel = path.relative(ROOT, f).split(path.sep).join("/");
      if (EXEMPT_FILES.has(rel)) continue;
      const hits = handRolledBackLinks(fs.readFileSync(f, "utf8"));
      if (hits.length) offenders.push(`${rel}: ${hits.join(", ")}`);
    }
    expect(offenders).toEqual([]);
    const stale = [...EXEMPT_FILES].filter((rel) => handRolledBackLinks(fs.readFileSync(path.join(ROOT, rel), "utf8")).length === 0);
    expect(stale, "EXEMPT_FILES with nothing left to exempt: delete the entry").toEqual([]);
  }, 60_000);

  it("a back label names the place it leads to: one label, one place", () => {
    const messages = JSON.parse(fs.readFileSync(path.join(ROOT, "messages", "he.json"), "utf8"));
    const borrowed = 'const tQr = useTranslations("qr_card"); <DashboardPage back={{ href: "/producer/dashboard", label: tQr("back") }} />';
    const own = 'const t = useTranslations("qr_card"); <BackLink href="/producer/dashboard/share" label={t("back")} />';
    expect(labelsWithTwoTargets([borrowed, own].flatMap((src) => backTargets(src, messages)))).toHaveLength(1);
    const pairs = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d))).flatMap((f) => backTargets(fs.readFileSync(f, "utf8"), messages));
    expect(pairs.length, "corpus control").toBeGreaterThan(20);
    expect(labelsWithTwoTargets(pairs)).toEqual([]);
  });

  it("a back label says where it leads", () => {
    const messages = JSON.parse(fs.readFileSync(path.join(ROOT, "messages", "he.json"), "utf8"));
    const named = (/** @type {string} */ text) => /^חזרה ל\S/.test(text);
    expect(["הזמנות", "חזרה", "חזרה להזמנות"].map(named)).toEqual([false, false, true]);
    const pairs = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d))).flatMap((f) => backTargets(fs.readFileSync(f, "utf8"), messages));
    expect(pairs.filter(([text]) => !named(text))).toEqual([]);
  });

  it("no button draws its own back arrow", () => {
    const own = 'const X = () => <Pressable onClick={f}><ArrowRight className="ltr:rotate-180" />{tAcc("hub_back")}</Pressable>;';
    expect(handMadeBackButtons(own)).toEqual([1]);
    expect(handMadeBackButtons('const X = () => <BackLink onClick={f} label={tAcc("hub_back")} />;')).toEqual([]);
    const offenders = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d))).flatMap((f) => handMadeBackButtons(fs.readFileSync(f, "utf8")).map((line) => `${path.relative(ROOT, f)}:${line}`));
    expect(offenders).toEqual([]);
  }, 60_000);

  it("no back label carries a typed arrow (BackLink draws it)", () => {
    for (const lang of ["he", "en"]) {
      const messages = JSON.parse(fs.readFileSync(path.join(ROOT, "messages", `${lang}.json`), "utf8"));
      expect(arrowedBackLabels(messages), lang).toEqual([]);
    }
    const he = JSON.parse(fs.readFileSync(path.join(ROOT, "messages", "he.json"), "utf8"));
    const arrowed = arrowedBackLabels(he, "", new Set()).map((hit) => hit.split(":")[0]);
    expect([...EXEMPT_KEYS].filter((key) => !arrowed.includes(key)), "EXEMPT_KEYS with no arrow left: delete the entry").toEqual([]);
  });
});

describe("Public browsing has no generic history back row", () => {
  it("leaves history to the browser, not a second control in app chrome", () => {
    const sources = ["app", "components"].flatMap((dir) => walk(path.join(ROOT, dir)));
    const offenders = sources
      .filter((file) => /\bHistoryBackLink\b|\b(?:window\.)?history\.back\s*\(|\brouter\.back\s*\(|data-history-back-only/.test(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
  });
});
