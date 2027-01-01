/**
 * MEH-4821 (Sapir 1/1/2027: one improved look for print, share, add, edit and
 * every other action button). An action's icon is drawn on a button only by
 * components/ui/ActionButton.jsx, so the same action looks the same on each screen.
 *
 * Red here: use ActionButton, AddButton or RowAction. A new row in OTHER_LOOK
 * needs the reason this button is not one of them.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";

const ROOT = path.resolve(__dirname, "..");
const ACTION_ICONS = new Set(["Printer", "DownloadSimple", "Copy", "CopySimple", "ShareNetwork", "CalendarPlus", "ArrowsClockwise", "Plus", "Trash", "PencilSimple"]);

/** @type {Record<string, string>} file → why its button is another look */
const OTHER_LOOK = {
  "app/[locale]/admin/reviews/page.jsx": "an admin table: delete is a word among other words in the row",
  "app/[locale]/events/EventsClient.jsx": "a link of words to the page where an event is added",
  "app/[locale]/favorites/FavoritesShare.jsx": "moves with that page's own branch (MEH-4821, the windows)",
  "components/PhotoField.jsx": "stands on a photo",
  "components/ProductGroupIconPicker.jsx": "a tile that shows the chosen icon",
  "components/ProductsSection.jsx": "the screen's one filled button",
  "components/ReviewPhotoPicker.jsx": "a tile in a row of photos",
  "components/ShareButton.jsx": "stands on a photo",
  "components/admin/AdminReviewReply.jsx": "an admin table: delete is a word among other words in the row",
  "components/dashboard/ManageRowActions.jsx": "one of three links of words in a row",
  "components/producer/BillingReceipts.jsx": "a link of words that opens the receipt",
  "components/public/OrderStepper.jsx": "a quantity button, beside its own plus and minus",
  "components/public/RowOrderControl.jsx": "a quantity button on a product photo",
};

const BUTTON = /^(Button|Pressable|IconButton|button|a|label|Link|LocaleLink|ExternalLink|HostAddCta)$/;

/** Every action icon drawn inside a button of one source. */
export function drawnByHand(source) {
  const found = [];
  const names = new Map();
  const visit = (n, inButton) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach((x) => visit(x, inButton)); return; }
    if (n.type === "ImportDeclaration" && /phosphor-icons/.test(n.source.value)) {
      for (const s of n.specifiers) names.set(s.local.name, s.imported?.name ?? s.local.name);
    }
    if (n.type === "JSXElement") {
      const name = n.openingElement.name.name ?? "";
      if (inButton && ACTION_ICONS.has(names.get(name))) found.push(`${names.get(name)} at line ${n.loc.start.line}`);
      if (BUTTON.test(name)) inButton = true;
    }
    for (const [k, v] of Object.entries(n)) if (k !== "loc" && !k.endsWith("omments")) visit(v, inButton);
  };
  visit(parse(source, { sourceType: "module", plugins: ["jsx"] }).program, false);
  return found;
}

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return p.endsWith(path.join("[locale]", "dev")) ? [] : walk(p);
  return p.endsWith(".jsx") ? [p] : [];
});

describe("an action's icon is drawn on a button in one place", () => {
  it("controls: an icon by hand is seen, one from ActionButton is not", () => {
    const head = 'import { Plus as Add, Star } from "@phosphor-icons/react";';
    expect(drawnByHand(`${head} const a = <Button leadingIcon={<Add />}>x</Button>;`)).toHaveLength(1);
    expect(drawnByHand(`${head} const a = <p><Add /></p>;`)).toEqual([]);
    expect(drawnByHand(`${head} const a = <Button><Star /></Button>;`)).toEqual([]);
    expect(drawnByHand("const a = <AddButton>x</AddButton>;")).toEqual([]);
  });

  const byFile = Object.fromEntries(["app", "components"].flatMap((d) => walk(path.join(ROOT, d)))
    .map((f) => [path.relative(ROOT, f).split(path.sep).join("/"), drawnByHand(fs.readFileSync(f, "utf8"))])
    .filter(([file, hits]) => hits.length && file !== "components/ui/ActionButton.jsx"));

  it("no other file draws one", () => {
    expect(Object.fromEntries(Object.entries(byFile).filter(([file]) => !OTHER_LOOK[file]))).toEqual({});
  });

  it("every exception still has its button", () => {
    expect(Object.keys(OTHER_LOOK).filter((file) => !byFile[file])).toEqual([]);
  });
});
