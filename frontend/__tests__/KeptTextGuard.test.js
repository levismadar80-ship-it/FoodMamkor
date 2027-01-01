/**
 * docs/DESIGN.md «Typed text is never lost»: a window (<Dialog>) with a text
 * field keeps what was typed when it closes, through lib/use-kept-draft.js.
 *
 * A text search over the source, because the rule is about every window there
 * is and the next one written: a new <Dialog> file with a text field fails
 * here until it uses the hook, or is listed below with the reason it need not.
 * What it cannot see: a field drawn by another file inside the window, and a
 * form on a page of its own (FORMS lists those). The behaviour itself is
 * tested in KeptDrafts.test.jsx.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const HOOK = /\buseKeptDraft\(/;
const WINDOW = /<Dialog\b/;
const TEXT_FIELD = /<(Textarea|Input|EmailField|PhoneField|textarea)\b/;

/** Windows that need no draft: file → why. */
const NO_DRAFT = {
  "components/public/OrderSheet.jsx": "has its own drafts (MEH-3640)",
  "components/ReportButton.jsx": "its text lives in the button, which stays on the page",
  "components/CategoryRequestModal.jsx": "stays mounted while closed, so its text stays",
  "components/admin/AdminFeedbackModal.jsx": "admin only, and a tap outside does not close it",
  "app/[locale]/admin/producers/ProducerDecisionModal.jsx": "admin only, and a tap outside does not close it",
  "app/[locale]/admin/producers/DeleteProducerDialog.jsx": "a word typed to confirm",
  "app/[locale]/admin/producers/SlugConfirmDialog.jsx": "one short address, filled in from the page",
  "app/[locale]/admin/approvals/DecisionDialogs.jsx": "its text lives in the queue, one draft for each item, and a tap outside does not close it",
  "app/[locale]/admin/kashrut/page.js": "admin only, and a tap outside does not close it",
  "app/[locale]/admin/name-change-requests/page.js": "admin only, and a tap outside does not close it",
  "components/admin/BillingPayments.jsx": "admin only, and a tap outside does not close it",
  "components/admin/BillingStatementsAdmin.jsx": "admin only, and a tap outside does not close it",
  "app/[locale]/admin/content/page.js": "the fields are on the page, not in the window",
  "app/[locale]/admin/users/page.js": "the field is the page's search",
  "app/[locale]/admin/emails/page.jsx": "the field is the page's search",
  "app/[locale]/admin/reviews/page.jsx": "the field is the page's search",
  "app/[locale]/group-buys/[id]/GroupBuyDetailClient.jsx": "the field is on the page, not in the window",
  "components/ProductsSection.jsx": "the fields are on the page; its two windows only ask to delete or duplicate",
};

/** Long forms on a page of their own. */
const FORMS = ["components/EventForm.jsx", "components/ExperienceForm.jsx", "components/RecipeForm.jsx",
  "app/[locale]/producer/dashboard/group-buys/page.js"];

/** @param {string} dir @param {string[]} out */
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && e.name !== "__tests__") walk(p, out);
    } else if (/\.[jt]sx?$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Comments name the tags too. @param {string} src */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((line) => !line.trimStart().startsWith("//")).join("\n");
/** @param {string} src */
const losesText = (src) => WINDOW.test(code(src)) && TEXT_FIELD.test(code(src)) && !HOOK.test(code(src));

const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d)))
  .map((p) => ({ rel: path.relative(ROOT, p).split(path.sep).join("/"), src: fs.readFileSync(p, "utf8") }));

describe("KeptTextGuard", () => {
  it("self-test: catches a window that loses its text, and nothing else", () => {
    expect(losesText("<Dialog><Textarea /></Dialog>")).toBe(true);
    expect(losesText("useKeptDraft(k, ''); <Dialog><Textarea /></Dialog>")).toBe(false);
    expect(losesText("// useKeptDraft( later\n<Dialog><Input /></Dialog>")).toBe(true);
    expect(losesText("<Dialog><p /></Dialog>")).toBe(false);
    expect(files.length).toBeGreaterThan(200);
  });

  it("every window with a text field keeps the text", () => {
    const bad = files.filter((f) => losesText(f.src) && !(f.rel in NO_DRAFT)).map((f) => f.rel);
    expect(bad, "use useKeptDraft (lib/use-kept-draft.js), see docs/DESIGN.md «Typed text is never lost»").toEqual([]);
  });

  it("no stale line in NO_DRAFT", () => {
    const stale = Object.keys(NO_DRAFT).filter((rel) => !files.some((f) => f.rel === rel && losesText(f.src)));
    expect(stale).toEqual([]);
  });

  it.each(FORMS)("%s keeps the text", (rel) => {
    expect(files.find((f) => f.rel === rel)?.src).toMatch(HOOK);
  });
});
