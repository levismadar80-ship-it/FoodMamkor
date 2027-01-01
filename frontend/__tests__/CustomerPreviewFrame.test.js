// MEH-4821 (Sapir 01/01/2027, «בלי כפילויות»): a live preview in an owner's
// form stands in one frame, CustomerPreview, with one title. Three screens had
// drawn their own box with three different titles.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import he from "@/messages/he.json";

const ROOT = path.resolve(__dirname, "..");
const FRAME = "components/dashboard/CustomerPreview.jsx";
const DIRS = ["components", "app/[locale]/producer/dashboard"];

// A whole page or a list of changes, not a part of a form.
const NOT_A_FORM_PREVIEW = [
  "app/[locale]/producer/dashboard/preview/PreviewClient.jsx",
  "app/[locale]/producer/dashboard/orders/preview/OrderPreviewClient.jsx",
  "components/dashboard/BulkPricePanel.jsx",
  // The form of an order she took by phone; it only reads the owner's menu.
  "app/[locale]/producer/dashboard/orders/new/ManualOrderClient.jsx",
  // One mark, one picture or one line beside its own field: a titled box would
  // be bigger than what it holds.
  "components/dashboard/orders/OrderLate.jsx",
  "app/[locale]/producer/dashboard/edit/ReservistOwnedCard.jsx",
  "app/[locale]/producer/dashboard/edit/cards/DeliveryCard.jsx",
  "app/[locale]/producer/dashboard/edit/cards/LogoCard.jsx",
  "app/[locale]/producer/dashboard/offer/PostsCard.jsx",
];

// Near the title in words, and not a title of a preview in a form.
const OTHER_TEXTS = [
  "dashboard.producer.orders.preview_link", // a link to a whole page
  "dashboard.producer.item_preview.link", // the same, for an event or a workshop
  "orders_guide.customer_title", // a guide
  "join.compare_page.gains.menu.scene", // a public page
];

const walk = (dir) =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return walk(rel);
    return /\.jsx?$/.test(e.name) ? [rel] : [];
  });
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/** Dashboard code that marks something as a preview and has no frame. */
const unframed = (src) =>
  /data-testid="[a-z-]*preview"|testId="[a-z-]*preview"|<PreviewModeProvider/.test(src) && !src.includes("@/components/dashboard/CustomerPreview") && !src.includes("@/components/dashboard/ProductPreview");

const texts = (node, at = "") =>
  Object.entries(node).flatMap(([k, v]) => (typeof v === "string" ? [[`${at}${k}`, v]] : texts(v, `${at}${k}.`)));

const saysPreviewTitle = (text) => /^(ככה|כך|איך) (זה|הלקוחות)[^.?]*(ייראה|נראה|יראו|רואים)/.test(text);

describe("one frame for every live preview", () => {
  it("every dashboard file with a preview uses it", () => {
    const files = DIRS.flatMap(walk).filter((f) => f !== FRAME && (f.includes("dashboard")) && !NOT_A_FORM_PREVIEW.includes(f));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => unframed(read(f)))).toEqual([]);
  });

  it("the exceptions still exist", () => {
    for (const f of NOT_A_FORM_PREVIEW) expect(fs.existsSync(path.join(ROOT, f)), f).toBe(true);
  });

  it("catches a preview that draws its own box", () => {
    expect(unframed('<section data-testid="menu-preview"><p>x</p></section>')).toBe(true);
    expect(unframed("<PreviewModeProvider><Row /></PreviewModeProvider>")).toBe(true);
    expect(unframed('import P from "@/components/dashboard/CustomerPreview"; <P testId="menu-preview" />')).toBe(false);
  });

  it("the title is written once in the texts", () => {
    const hits = texts(he).filter(([, text]) => saysPreviewTitle(text)).map(([key]) => key);
    expect(saysPreviewTitle("ככה זה ייראה בחנות שלכם")).toBe(true);
    expect(saysPreviewTitle("כך הלקוחות רואים את זה")).toBe(true);
    expect(hits.filter((key) => key !== "customer_preview.title" && !OTHER_TEXTS.includes(key))).toEqual([]);
    expect(hits).toContain("customer_preview.title");
  });
});
