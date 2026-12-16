/**
 * MEH-3096 — a centred modal is a <Dialog>, not a hand-built overlay.
 *
 * The modal contract itself (a name, a focus trap, Escape: MEH-3093) is the
 * ESLint rule structural/dialog-contract (eslint-rules/structural.mjs,
 * MEH-3531), which reads the AST instead of the file's text.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(jsx|js)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) out.push(full);
  }
  return out;
}

// MEH-3096 — a centred modal is a <Dialog>, not a hand-built overlay. A class
// string with fixed + inset-0 + items-center (and no items-end, which marks a
// phone bottom sheet) outside the shell is a second copy of it.
const OVERLAY_OWNERS = new Map([
  ["components/ui/Dialog.jsx", "the shell itself"],
  ["components/LoginPromptModal.jsx", "interrupt tier, stacks above ordinary modals"],
  ["components/Lightbox.jsx", "full-bleed image viewer, bg-black/95"],
  ["components/ProductsSection.jsx", "products thread (MEH-3021) owns it; lift when it lands"],
]);

export function centredOverlays(src) {
  const hits = [];
  src.split("\n").forEach((line, i) => {
    for (const m of line.matchAll(/["'`]([^"'`]*)["'`]/g)) {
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
