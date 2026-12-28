/**
 * Module:   dialog-one-look (`design-system/dialog-one-look`, local ESLint plugin)
 * Purpose:  The shared window forces one look (Sapir 28/12/2026, MEH-4467):
 *           ui/Dialog draws the heading from `title`, and the buttons of the
 *           window's action row are all the default size.
 * Does NOT: report a `<Dialog {...props}>`, which may carry the title. Blind to
 *           an action row inside a child component (ModalSendRow), and to a
 *           heading written by hand beside `label`.
 * Related:  components/ui/Dialog.jsx, design-system.mjs, eslint-ratchet.mjs.
 */

/** Files another open PR was changing on 28/12/2026, so their windows move after it.
 * The list only shrinks: DesignSystemLintRules.test.js fails on a file that needs it no more. */
export const WAITING = [
  "app/[locale]/admin/reports/page.js",
  "app/[locale]/group-buys/[id]/GroupBuyDetailClient.jsx",
  "app/[locale]/map/components/VisitRoute.jsx",
  "app/[locale]/order/[id]/OrderStatusClient.jsx",
  "app/[locale]/producer/dashboard/group-buys/page.js",
  "components/HostAddCta.jsx",
  "components/public/OrderSheet.jsx",
];

const tag = (el) => (el.openingElement.name.type === "JSXIdentifier" ? el.openingElement.name.name : "");
const has = (node, name) => node.attributes.some((a) => a.type === "JSXAttribute" && a.name.name === name);
const ROWS = new Set(["ActionRow", "DialogFooter"]);

export const dialogOneLook = {
  meta: {
    type: "suggestion",
    docs: { description: "A shared Dialog with its own heading or button sizes" },
    schema: [],
    messages: {
      name: "Give <Dialog> a `title` (it draws the heading) or, for a window with none, a `label`.",
      size: "A button in a window's action row has no `size`: every window's actions are one size.",
    },
  },
  create(context) {
    if (WAITING.some((file) => context.filename.replaceAll("\\", "/").endsWith(`/${file}`))) return {};
    // Another component may be called Dialog; only the shared one draws a title.
    let shared = false;
    // Is the element in an action row that is itself inside a Dialog?
    const inRow = (el) => {
      let row = false;
      for (let up = el.parent; up; up = up.parent) {
        if (up.type !== "JSXElement") continue;
        if (ROWS.has(tag(up))) row = true;
        else if (row && tag(up) === "Dialog") return true;
      }
      return false;
    };
    return {
      ImportDeclaration(node) {
        if (/(?:^|\/)Dialog$/.test(String(node.source.value))) shared = true;
      },
      JSXElement(el) {
        if (!shared) return;
        const open = el.openingElement;
        if (tag(el) === "Dialog" && !has(open, "title") && !has(open, "label") && !open.attributes.some((a) => a.type === "JSXSpreadAttribute")) {
          context.report({ node: open, messageId: "name" });
        }
        if (tag(el) === "Button" && has(open, "size") && inRow(el)) context.report({ node: open, messageId: "size" });
      },
    };
  },
};
