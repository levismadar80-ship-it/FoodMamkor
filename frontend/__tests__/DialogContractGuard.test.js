/**
 * MEH-3093 — every modal dialog keeps the same contract.
 *
 * An element with aria-modal="true" must
 *  1. have an accessible name (aria-label or aria-labelledby on it),
 *  2. live in a file that traps focus and returns it — hooks/useDialogFocus,
 *     or its own Tab handler (FilterSheet, Lightbox and friends predate it),
 *  3. live in a file that closes on Escape.
 * 13/11: 13 dialogs let Tab walk out to the page behind, 5 ignored Escape.
 * MEH-3096: a <Dialog> from components/ui carries 2 and 3 itself, so a use of
 * it only has to name the dialog (labelledBy or label).
 * MEH-4467: a <Dialog> someone types in opens from the bottom on a phone
 * (mobileSheet), next to the keyboard and the thumb; a yes/no question stays in
 * the middle. Blind spot: a field inside a component this list does not name.
 * A file-level check for 2 and 3 is deliberate: the handler sits in an effect
 * or on the element, never at a fixed AST spot.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";

const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(__dirname, "..");

export function dialogIssues(src) {
  if (!src.includes("aria-modal") && !src.includes("<Dialog")) return [];
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  const trap = /useDialogFocus\(|key\s*[!=]==\s*"Tab"|"Tab"\s*[!=]==/.test(src);
  const esc = /"Escape"|useDialogEscape\(/.test(src);
  const hits = [];
  traverse(ast, {
    JSXOpeningElement(p) {
      const attrs = p.node.attributes.filter((a) => a.type === "JSXAttribute");
      if (p.node.name.type === "JSXIdentifier" && p.node.name.name === "Dialog") {
        if (!attrs.some((a) => a.name.name === "labelledBy" || a.name.name === "label")) hits.push(`name@${p.node.loc.start.line}`);
        return;
      }
      const modal = attrs.find((a) => a.name.name === "aria-modal");
      if (!modal) return;
      const v = modal.value;
      const isTrue = v?.type === "StringLiteral" ? v.value === "true" : v?.expression?.value === true;
      if (!isTrue) return;
      const line = p.node.loc.start.line;
      if (!attrs.some((a) => a.name.name === "aria-label" || a.name.name === "aria-labelledby")) hits.push(`name@${line}`);
      if (!trap) hits.push(`focus@${line}`);
      if (!esc) hits.push(`escape@${line}`);
    },
  });
  return hits;
}

const FIELDS = new Set(["Input", "Textarea", "Select", "DateField", "EmailField", "PhoneField", "NoteField", "CitySearch", "DecisionForm", "PasswordInput", "input", "textarea", "select"]);

/** Lines of a <Dialog> that holds a field (or whatever its caller hands it) and is no phone sheet. */
export function typedDialogsNotSheets(src) {
  if (!src.includes("<Dialog")) return [];
  const hits = [];
  traverse(parse(src, { sourceType: "module", plugins: ["jsx"] }), {
    JSXElement(p) {
      const { name, attributes } = p.node.openingElement;
      if (name.name !== "Dialog" || attributes.some((a) => a.name?.name === "mobileSheet")) return;
      let typed = false;
      p.traverse({
        JSXOpeningElement(c) { if (FIELDS.has(c.node.name.name)) typed = true; },
        JSXExpressionContainer(c) { if (c.node.expression.name === "children") typed = true; },
      });
      if (typed) hits.push(p.node.loc.start.line);
    },
  });
  return hits;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(jsx|js)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) out.push(full);
  }
  return out;
}

/**
 * MEH-4467: names that keep `document.activeElement` and get .focus() later: on an
 * iPhone a tapped button is not the active element (lib/opener.js knows it).
 * Blind spot: a value passed through another variable or a prop.
 */
export function openersFromActiveElement(src) {
  const pieces = src.replace(/\/\*\*?[^*]*\*\//g, "").split("document.activeElement");
  const kept = pieces.slice(1).flatMap((after, i) => {
    const before = pieces[i].trimEnd().replace(/\($/, "").trimEnd();
    if (!before.endsWith("=") || !/^\)?;/.test(after)) return [];
    return before.slice(0, -1).trimEnd().split(/[^\w.]/).slice(-1).filter(Boolean);
  });
  return kept.filter((name) => new RegExp(`(?<![\\w.])${name.replaceAll(".", "\\.")}(\\?\\.|\\.)focus\\b`).test(src));
}

describe("MEH-3093 — modal dialog contract", () => {
  it("the focus goes back to what was pressed, not to document.activeElement (MEH-4467)", () => {
    // the shapes useDialogFocus.js, ProducerHeader.jsx and clipboard.js had
    expect(openersFromActiveElement("const trigger = document.activeElement;\ntrigger.focus();")).toEqual(["trigger"]);
    expect(openersFromActiveElement("a.current = document.activeElement;\na.current?.focus?.();")).toEqual(["a.current"]);
    expect(openersFromActiveElement("const p = /** @type {any} */ (document.activeElement);\np?.focus();")).toEqual(["p"]);
    // read, not kept to focus later
    expect(openersFromActiveElement("const active = document.activeElement;\nif (active) el.focus();")).toEqual([]);
    const files = ["app", "components", "hooks", "lib"].flatMap((d) => walk(path.join(ROOT, d)));
    expect(files.length, "corpus control").toBeGreaterThan(500);
    const offenders = files.flatMap((f) => openersFromActiveElement(fs.readFileSync(f, "utf8")).map((n) => `${path.relative(ROOT, f)}: ${n}`));
    expect(offenders).toEqual([]);
  }, 60_000);

  it("self-test", () => {
    // anchored to the pre-MEH-3093 ReportButton.jsx dialog: named, no trap, no Escape
    expect(dialogIssues('const a = <div role="dialog" aria-modal="true" aria-labelledby="t" />;')).toEqual(["focus@1", "escape@1"]);
    expect(dialogIssues('useDialogFocus(r, o); if (e.key === "Escape") x();\nconst a = <div role="dialog" aria-modal="true" />;')).toEqual(["name@2"]);
    expect(dialogIssues('useDialogFocus(r, o); if (e.key === "Escape") x();\nconst a = <div aria-modal="true" aria-label="x" />;')).toEqual([]);
    expect(dialogIssues('const a = <div role="dialog" aria-modal="false" aria-label="x" />;')).toEqual([]);
    // a shared <Dialog> needs only its name
    expect(dialogIssues("const a = <Dialog onClose={c}>x</Dialog>;")).toEqual(["name@1"]);
    expect(dialogIssues('const a = <Dialog labelledBy="t" onClose={c}>x</Dialog>;')).toEqual([]);
    // real files, read from disk: ReportButton.jsx (a <Dialog> user) and the
    // shell itself keep the contract
    const user = fs.readFileSync(path.join(ROOT, "components/ReportButton.jsx"), "utf8");
    expect(user).toContain("<Dialog");
    expect(dialogIssues(user)).toEqual([]);
    expect(dialogIssues(user.replace('labelledBy="report-dialog-title"', ""))[0]).toMatch(/^name@/);
    const real = fs.readFileSync(path.join(ROOT, "components/ui/Dialog.jsx"), "utf8");
    expect(dialogIssues(real)).toEqual([]);
    // ...and stripped of its hooks it reds exactly on the two missing halves
    const stripped = real.replace(/useDialogFocus\([^)]*\);/g, "").replace(/useDialogEscape\([^;]*\);/g, "");
    expect(dialogIssues(stripped).map((h) => h.split("@")[0])).toEqual(["focus", "escape"]);
  });

  it("a dialog with a field is a phone sheet; a question is not", () => {
    expect(typedDialogsNotSheets('const a = <Dialog label="x"><Textarea /></Dialog>;')).toEqual([1]);
    expect(typedDialogsNotSheets('const a = <Dialog label="x"><p>{children}</p></Dialog>;')).toEqual([1]);
    expect(typedDialogsNotSheets('const a = <Dialog mobileSheet label="x"><Textarea /></Dialog>;')).toEqual([]);
    expect(typedDialogsNotSheets('const a = <Dialog label="x"><ActionRow /></Dialog>;')).toEqual([]);
    const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d))).filter((f) => !f.endsWith(path.join("ui", "Dialog.jsx")));
    const offenders = files.flatMap((f) => typedDialogsNotSheets(fs.readFileSync(f, "utf8")).map((line) => `${path.relative(ROOT, f)}:${line}`));
    expect(offenders).toEqual([]);
  });

  it("every modal dialog in app/ and components/ keeps the contract", () => {
    const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d)));
    let dialogs = 0;
    const offenders = [];
    for (const f of files) {
      const rel = path.relative(ROOT, f).split(path.sep).join("/");
      const src = fs.readFileSync(f, "utf8");
      dialogs += (src.match(/aria-modal="true"|<Dialog\b/g) || []).length;
      const hits = dialogIssues(src);
      if (hits.length) offenders.push(`${rel}: ${hits.join(", ")}`);
    }
    expect(dialogs, "corpus control: the walker sees modal dialogs").toBeGreaterThan(20);
    expect(offenders).toEqual([]);
  }, 60_000); // walks every file in app/ + components/; timed out at 5 s on a loaded CI shard
});

// MEH-3096 — a centred modal is a <Dialog>, not a hand-built overlay. A class
// string with fixed + inset-0 + items-center (and no items-end, which marks a
// phone bottom sheet) outside the shell is a second copy of it.
const OVERLAY_OWNERS = new Map([
  ["components/ui/Dialog.jsx", "the shell itself"],
  ["components/Lightbox.jsx", "full-bleed image viewer, bg-black/95"],
]);

export function centredOverlays(src) {
  const hits = [];
  src.split("\n").forEach((line, i) => {
    // SCRIM (ui/surface-look.js) is «fixed inset-0» and the veil.
    for (const m of line.replace("${SCRIM}", "fixed inset-0").matchAll(/["'`]([^"'`]*)["'`]/g)) {
      const c = ` ${m[1]} `;
      if (/\sfixed\s/.test(c) && /\sinset-0\s/.test(c) && /\sitems-center\s/.test(c) && !/\sitems-end\s/.test(c)) hits.push(i + 1);
    }
  });
  return hits;
}

describe("MEH-3096 — centred modals use ui/Dialog", () => {
  it("self-test", () => {
    // anchored to the pre-MEH-3096 admin/kashrut approve overlay
    expect(centredOverlays('<div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4">')).toEqual([1]);
    // a phone bottom sheet that centres from sm: up is not a centred modal
    expect(centredOverlays('<div className="fixed inset-0 flex items-end sm:items-center">')).toEqual([]);
    expect(centredOverlays('<div className="fixed bottom-0 inset-x-0 flex items-center">')).toEqual([]);
    const shell = fs.readFileSync(path.join(ROOT, "components/ui/Dialog.jsx"), "utf8");
    expect(centredOverlays(shell).length).toBe(1);
  });

  it("no centred overlay outside the shell and its named owners", () => {
    const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d)));
    let owners = 0;
    const offenders = [];
    for (const f of files) {
      const rel = path.relative(ROOT, f).split(path.sep).join("/");
      const hits = centredOverlays(fs.readFileSync(f, "utf8"));
      if (!hits.length) continue;
      if (OVERLAY_OWNERS.has(rel)) owners += 1;
      else offenders.push(`${rel}:${hits.join(",")}`);
    }
    // corpus control: every named owner still has its overlay (a stale entry reds)
    expect(owners).toBe(OVERLAY_OWNERS.size);
    expect(offenders).toEqual([]);
  }, 60_000); // walks every file in app/ + components/; timed out at 5 s on a loaded CI shard
});

/**
 * MEH-4821 (Sapir 2/1/2027): on a phone a window opens from the bottom, and nine
 * of them drew it by hand: three grounds, two corner sizes, some floating, and
 * six that did not close on a pull. The guard above let them through: it looks
 * for a box in the middle. A new one is <Dialog mobileSheet>.
 * Cannot see: a panel placed by a class built in another file.
 */
// Their inside is their own, so they take only the frame: PHONE_SHEET and
// SheetHandle of ui/phone-sheet.jsx, with no ground, corner or handle of theirs.
const FRAME_ONLY = {
  "components/ChatWidget.jsx": "the assistant leaves the page lit and pressable",
  "components/owner-assistant/OwnerAssistantPanel.jsx": "the same, for the owner",
  "components/FilterSheet.jsx": "title and buttons stand still; from lg a panel under its button",
  "components/public/ProductSheet.jsx": "the photo reaches the edges; pages between products",
  "components/ui/Popover.jsx": "the bubble, which is a sheet on a phone",
};
/** They take a piece of the frame: the corners of a sheet that is not a window of this kind. */
const OTHER_SHEETS = {
  "components/MapBottomSheet.jsx": "the map's list: part of the page, with three heights",
  "components/HeaderSearchSheet.jsx": "search comes down from the top, above the keyboard",
};

/** Lines that draw a panel on the bottom edge: a class string, or an inline style with `bottom`. */
export function bottomWindows(src) {
  const hits = [];
  src.split("\n").forEach((line, i) => {
    if (/^\s*(\*|\/\/|\/\*|\{\/\*)/.test(line)) return;
    for (const m of line.matchAll(/["'`]([^"'`]*)["'`]/g)) {
      const has = (re) => m[1].split(/\s+/).some((c) => re.test(c));
      if (!has(/^fixed$/)) continue;
      const onEdge = has(/^-?bottom-/) && has(/^inset-x-/);
      const panel = has(/^(enter-(sheet|popover)|rounded-t-|max-h-)/);
      if ((onEdge && panel) || (has(/^inset-0$/) && has(/^items-end$/))) hits.push(i + 1);
    }
    if (/position: ["']fixed["']/.test(line) && /role="dialog"/.test(src) && /\bbottom:/.test(src)) hits.push(i + 1);
  });
  return hits;
}

describe("MEH-4821 — a phone window opens from ui/Dialog mobileSheet", () => {
  it("self-test", () => {
    // the account sheet, the alerts panel and the product sheet as they were on 2/1/2027
    expect(bottomWindows('<div className="vv-pin enter-popover fixed inset-x-4 bottom-[calc(1px)] z-modal rounded-xl">')).toEqual([1]);
    expect(bottomWindows('<div className="fixed inset-x-0 bottom-0 rounded-t-xl bg-background">')).toEqual([1]);
    expect(bottomWindows('<div className="fixed inset-0 flex items-end justify-center">')).toEqual([1]);
    expect(bottomWindows('const s = {\n position: "fixed",\n bottom: 0 };\n<div role="dialog" style={s} />')).toEqual([2]);
    // a bar is not a window, and a box in the middle is the guard above
    expect(bottomWindows('<div className="fixed bottom-0 inset-x-0 flex justify-center">')).toEqual([]);
    expect(bottomWindows('<div className="fixed inset-0 flex items-center">')).toEqual([]);
  });

  it("no new one, and a file that moved leaves the list", () => {
    const found = ["app", "components"]
      .flatMap((d) => walk(path.join(ROOT, d)))
      .filter((f) => bottomWindows(fs.readFileSync(f, "utf8")).length > 0)
      .map((f) => path.relative(ROOT, f).split(path.sep).join("/"))
      .sort();
    expect(found.filter((f) => !(f in FRAME_ONLY))).toEqual([]);
  }, 60_000);

  const users = ["app", "components"]
    .flatMap((d) => walk(path.join(ROOT, d)))
    .filter((f) => /from "@\/components\/ui\/phone-sheet"|import \{[^}]*\bPHONE_SHEET_TOP\b/.test(fs.readFileSync(f, "utf8")))
    .map((f) => path.relative(ROOT, f).split(path.sep).join("/"));

  it("the frame is taken whole, and only by a window with a reason", () => {
    expect(users.sort()).toEqual([...Object.keys(FRAME_ONLY), ...Object.keys(OTHER_SHEETS), "components/ui/Dialog.jsx"].sort());
    for (const f of users.filter((u) => !(u in OTHER_SHEETS))) {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      expect(src, f).toMatch(/\$\{PHONE_SHEET\}/);
      expect(src, f).toMatch(/<SheetHandle\b/);
      // a handle of its own (the 44x5 line)
      expect(src, f).not.toMatch(/h-\[5px\]/);
    }
  });
});
