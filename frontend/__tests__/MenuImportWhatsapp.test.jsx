/**
 * MEH-4590 — «ייבוא מקטלוג וואטסאפ», what the page already has, delivery rows,
 * photo and allergens on the review screen. Matrix (5-state rule): 0 / 1 /
 * many rows × panel closed / open; every row already there; a catalog that is
 * all delivery. Names and prices are from a real catalog («ארוחות קטנות»).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import MenuImport from "@/components/MenuImport";
import { DeliveryCard } from "@/app/[locale]/producer/dashboard/edit/cards";
import { suggestAllergens } from "@/lib/allergen-suggest";
import { planDelivery, uniqueDelivery } from "@/lib/menu-delivery";
import { shown } from "./helpers/shown-text";

const W = he.screenshot_import.ways;

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/menu-image", () => ({ shrinkMenuImage: async (f) => f }));
vi.mock("@/lib/prepare-upload", () => ({ prepareUpload: async (f) => f }));

const M = he.settings.products.menu_import;
const S = he.screenshot_import; // MEH-4590: shared with the signup opener
const F = he.settings.products.form;
const D = he.dashboard.producer.delivery;
const t = createTranslator({ locale: "he", messages: he, namespace: "settings.products.menu_import" });
const ID = "3b1f4a52-6f0d-4f3c-9a51-0c1f5d1e7a01";
const row = (name, price = "50.00", extra = {}) => ({ name, description: null, section: null, price_min: price,
  price_max: null, price_unit: "unit", uncertain: [], variants: [], ...extra });
const existing = (name, extra = {}) => ({ id: ID, name, price_min: "45.00", price_max: null, same_name: false, can_update: true, ...extra });
const GEDERA = { name: "משלוח לגדרה", fee: "35", pickup: false, cities: ["גדרה"] };
const PICKUP = { name: "איסוף עצמי מארוחות קטנות", fee: null, pickup: true, cities: [] };
const shot = () => new File(["x"], "s.png", { type: "image/png" });

function mount(props = {}) {
  const p = { productCount: 5, onPublished: vi.fn(), onDelivery: vi.fn(), onOpenDelivery: vi.fn(), ...props };
  render(<NextIntlClientProvider locale="he" messages={he}><MenuImport {...p} /></NextIntlClientProvider>);
  return p;
}

async function read(rows, delivery = []) {
  api.post.mockResolvedValueOnce({ data: { rows, delivery } });
  fireEvent.click(screen.getByTestId("whatsapp-entry"));
  fireEvent.change(screen.getByTestId("whatsapp-file-input"), { target: { files: [shot()] } });
  await screen.findByTestId(rows.length ? "menu-review" : "menu-done");
}
const button = (name) => screen.getByRole("button", { name });
const publish = async (label, answer) => {
  api.post.mockResolvedValueOnce({ data: { updated: 0, skipped_duplicates: [], ...answer } });
  fireEvent.click(button(label));
  await screen.findByTestId("menu-done");
  return api.post.mock.calls.at(-1)[1].products;
};

beforeEach(() => vi.clearAllMocks());

describe("the entry", () => {
  it("closed → open with the WhatsApp steps → Wolt opens in its place, one panel at a time", () => {
    mount();
    const wa = button(new RegExp(`^${W.whatsapp_title}`));
    expect(wa).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(wa);
    const panel = screen.getByTestId("whatsapp-panel");
    expect(panel).toHaveTextContent(S.whatsapp_how);
    expect(within(panel).queryByRole("textbox")).toBeNull(); // no wa.me/c/ link
    fireEvent.click(button(new RegExp(`^${W.wolt_title}`)));
    expect(screen.queryByTestId("whatsapp-panel")).toBeNull();
    expect(wa).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button(new RegExp(`^${W.wolt_title}`)));
    expect(screen.queryByTestId("wolt-panel")).toBeNull();
  });

  it("sends source=whatsapp; the photo note shows, the Wolt price note does not", async () => {
    mount();
    await read([row("קינוחי פירות מנגו")]);
    expect(api.post.mock.calls[0][1].get("source")).toBe("whatsapp");
    expect(screen.getByTestId("whatsapp-notes")).toHaveTextContent(M.photos_note);
    expect(screen.queryByText(M.wolt_prices)).toBeNull();
    expect(screen.queryByTestId("menu-already")).toBeNull();
    expect(screen.queryByTestId("menu-delivery")).toBeNull();
    expect(screen.queryByTestId("menu-row-match")).toBeNull();
  });
});

describe("a product the page already has", () => {
  it("the same name is left out by default, counted at the top, and not sent", async () => {
    const p = mount();
    await read([row("קינוחי פירות מנגו"), row("מארז אלי", null, { existing: existing("מארז אלי", { same_name: true }) })]);
    expect(screen.getByTestId("menu-already")).toHaveTextContent(t("already", { count: 1 }));
    // No price was read for it, and it does not hold the publish back.
    expect(screen.queryByTestId("menu-row-no-price")).toBeNull();
    const sent = await publish(t("publish", { count: 1 }), { created: 1 });
    expect(sent.map((x) => x.name)).toEqual(["קינוחי פירות מנגו"]);
    expect(screen.getByTestId("menu-done")).toHaveTextContent(`${t("done_created", { count: 1 })} ${t("already", { count: 1 })}`);
    expect(p.onPublished).toHaveBeenCalledTimes(1);
    expect(p.onDelivery).not.toHaveBeenCalled();
  });

  it("the owner updates it: her page's name, the new price and update_id go out", async () => {
    mount();
    await read([row("מארז אלי", "350.00", { existing: existing("מארז אלי", { same_name: true, price_min: "320.00" }), section: "מארזים", diet: ["vegan"] })]);
    fireEvent.click(screen.getByRole("radio", { name: M.match_update }));
    expect(screen.queryByTestId("menu-already")).toBeNull();
    expect(screen.queryByTestId("menu-row-diet")).toBeNull(); // an update never sends labels, so none is offered
    const sent = await publish(t("publish_updates", { count: 1 }), { created: 0, updated: 1 });
    expect(sent).toEqual([{ name: "מארז אלי", description: null, price_min: 350, price_max: null, price_unit: "unit", update_id: ID }]);
    expect(screen.getByTestId("menu-done")).toHaveTextContent(t("done_updated", { count: 1 }));
  });

  it("a price far from today's is asked about, and «no» keeps the review open (MEH-4821)", async () => {
    mount();
    await read([row("מארז אלי", "35.00", { existing: existing("מארז אלי", { same_name: true, price_min: "350.00" }) })]);
    fireEvent.click(screen.getByRole("radio", { name: M.match_update }));
    fireEvent.click(button(t("publish_updates", { count: 1 })));
    expect(await screen.findByRole("dialog")).toHaveTextContent("מארז אלי");
    fireEvent.click(screen.getByTestId("price-jump-no"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.post.mock.calls.filter(([url]) => url.endsWith("/publish"))).toEqual([]);
    expect(screen.getByTestId("menu-row-match")).toBeInTheDocument();
  });

  it("a close name is added unless she says it is the same product", async () => {
    mount();
    await read([row("קינוחי פירות - לימון", "48.00", { existing: existing("קינוחי פירות לימון") }), row("קינוחי פירות מנגו")]);
    expect(screen.getByTestId("menu-row-match")).toHaveTextContent("קינוחי פירות לימון");
    expect(screen.getByTestId("menu-row-match")).toHaveTextContent("45");
    expect(button(t("publish", { count: 2 }))).toBeEnabled();
    fireEvent.click(screen.getByRole("radio", { name: M.match_update }));
    const sent = await publish(t("publish_both", { count: 2 }), { created: 1, updated: 1 });
    expect(sent.map((x) => [x.name, x.update_id])).toEqual([["קינוחי פירות לימון", ID], ["קינוחי פירות מנגו", undefined]]);
  });

  it("a product sold in sizes has no update to offer", async () => {
    mount();
    await read([row("שמן זית", "50.00", { existing: existing("שמן זית", { same_name: true, can_update: false }) })]);
    expect(screen.getByTestId("menu-row-match")).toHaveTextContent(M.match_locked);
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("every row is on the page: nothing to publish, only to close; delivery is still offered", async () => {
    const p = mount();
    await read([row("מארז אלי", "350.00", { existing: existing("מארז אלי", { same_name: true }) })], [GEDERA]);
    expect(screen.queryByRole("button", { name: /פרסום/ })).toBeNull();
    fireEvent.click(button(M.close));
    expect(screen.queryByTestId("menu-review")).toBeNull();
    expect(p.onDelivery).toHaveBeenCalledWith([GEDERA]);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("skipped and updated products do not count against the 100", async () => {
    mount({ productCount: 100 });
    await read([row("מארז אלי", "350.00", { existing: existing("מארז אלי", { same_name: true }) })]);
    expect(screen.queryByTestId("menu-cap")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: M.match_update }));
    expect(button(t("publish_updates", { count: 1 }))).toBeEnabled();
  });
});

describe("delivery rows", () => {
  it("are named on the review, are not rows, and go to the host after the publish", async () => {
    const p = mount();
    await read([row("קינוחי פירות מנגו")], [GEDERA, PICKUP]);
    expect(screen.getAllByTestId("menu-row")).toHaveLength(1);
    expect(screen.getByTestId("menu-delivery")).toHaveTextContent(t("delivery_rows", { count: 2 }));
    await publish(t("publish", { count: 1 }), { created: 1 });
    expect(p.onDelivery).toHaveBeenCalledWith([GEDERA, PICKUP]);
    fireEvent.click(button(M.delivery_cta));
    expect(p.onOpenDelivery).toHaveBeenCalledTimes(1);
  });

  it("a catalog that is all delivery: says so, no read-failed line", async () => {
    const p = mount();
    await read([], [GEDERA]);
    expect(screen.getByTestId("menu-done")).toHaveTextContent(M.done_none);
    expect(screen.queryByText(M.failed)).toBeNull();
    expect(p.onDelivery).toHaveBeenCalledWith([GEDERA]);
  });

  it("with no delivery card on the screen, says where delivery is set", async () => {
    mount({ onDelivery: null, onOpenDelivery: null });
    await read([], [GEDERA]);
    expect(screen.getByTestId("menu-done")).toHaveTextContent(shown(M.delivery_where));
    expect(screen.queryByRole("button", { name: M.delivery_cta })).toBeNull();
  });
});

describe("photo and allergens", () => {
  it("a photo is uploaded beside its row and goes out with it; publish waits for it", async () => {
    mount();
    await read([row("קינוחי פירות מנגו"), row("קינוחי פירות פיסטוק")]);
    let done;
    api.post.mockReturnValueOnce(new Promise((r) => { done = r; }));
    const url = "https://res.cloudinary.com/dfzpscjks/image/upload/v1/mehamakor/u/x/a.jpg";
    fireEvent.change(screen.getByLabelText(`${F.image_upload_cta}: קינוחי פירות מנגו`), { target: { files: [shot()] } });
    await waitFor(() => expect(button(t("publish", { count: 2 }))).toBeDisabled());
    done({ data: { url } });
    await waitFor(() => expect(button(t("publish", { count: 2 }))).toBeEnabled());
    const sent = await publish(t("publish", { count: 2 }), { created: 2 });
    expect(sent.map((x) => x.image_url)).toEqual([url, undefined]);
  });

  it("a refused photo says why and the row can still be published", async () => {
    mount();
    await read([row("קינוחי פירות מנגו")]);
    fireEvent.change(screen.getByLabelText(`${F.image_upload_cta}: קינוחי פירות מנגו`),
      { target: { files: [new File(["x"], "a.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByText(he.settings.products.errors.upload_type)).toBeInTheDocument();
    expect(button(t("publish", { count: 1 }))).toBeEnabled();
  });

  it("allergens are offered unticked; only a ticked one that is still in the text is sent", async () => {
    mount();
    await read([row("עוגת פיסטוק", "50.00", { description: "עם שוקולד חלב" }), row("קינוחי פירות מנגו")]);
    const [cake, mango] = screen.getAllByTestId("menu-row");
    expect(within(mango).queryByTestId("menu-row-allergens")).toBeNull();
    const chip = (code) => within(cake).getByRole("button", { name: F[`allergen_${code}`] });
    expect(chip("milk")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(chip("milk"));
    fireEvent.click(chip("tree_nuts"));
    fireEvent.change(within(cake).getByDisplayValue("עם שוקולד חלב"), { target: { value: "" } });
    const sent = await publish(t("publish", { count: 2 }), { created: 2 });
    expect(sent[0].allergens).toEqual(["tree_nuts"]);
    expect(sent[1]).not.toHaveProperty("allergens");
  });

  it.each([
    ["קינוח פיסטוק ושקד", ["tree_nuts"]],
    ["חמאת בוטנים", ["peanuts"]],
    ["עוגה ללא גלוטן וחלב, עם ביצים", ["eggs"]],
    ["gluten free cake with milk", ["milk"]],
    // From live pages: «וללא» negates too, a vegan cheese is no dairy, «(חלבי)» is.
    ["מארז פיקניק טבעוני וללא לקטוז, קישים עם גבינה טבעונית", []],
    ["עוגת טריקולד (חלבי)", ["milk"]],
    ["עוגה לא חלבית", []],
    ["פירות העונה", []],
  ])("suggests from «%s»", (text, codes) => {
    expect([...suggestAllergens(text)].sort()).toEqual([...codes].sort());
  });
});

describe("the delivery card takes the catalog's rows", () => {
  const profile = { offers_delivery: false, has_physical_location: true, delivery_areas: [], delivery_zones: [], locations: [] };
  const card = (rows, p = {}) => render(
    <NextIntlClientProvider locale="he" messages={he}>
      <DeliveryCard profile={{ ...profile, ...p }} onSave={vi.fn()} catalog={{ id: 1, rows }} />
    </NextIntlClientProvider>,
  );

  it("adds each new area with its fee to the form, and saves only on «שמירה»", async () => {
    card([{ name: "משלוח לרחובות / יבנה", fee: "60", cities: ["רחובות", "יבנה"] }, GEDERA, PICKUP, { name: "משלוח ישובי גדרות", fee: "50", cities: [] }]);
    const box = screen.getByTestId("delivery-catalog");
    expect(box).toHaveTextContent(shown(D.catalog_pickup));
    expect(box).toHaveTextContent(shown(D.catalog_unknown));
    fireEvent.click(within(box).getByRole("button", { name: D.catalog_add }));
    expect(screen.getByTestId("delivery-catalog-added")).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    api.put.mockResolvedValueOnce({ data: {} });
    fireEvent.click(button(D.save_cta));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const body = api.put.mock.calls[0][1];
    expect(body.offers_delivery).toBe(true);
    expect(body.delivery_areas.map((a) => a.city)).toEqual(["רחובות", "יבנה", "גדרה"]);
    expect(body.delivery_zones.map((z) => [z.cities, z.delivery_fee])).toEqual([[["רחובות", "יבנה"], 60], [["גדרה"], 35]]);
  });

  it("no rows: no box; rows that are all there already: no add button", () => {
    const { unmount } = card([PICKUP]);
    expect(screen.queryByRole("button", { name: D.catalog_add })).toBeNull();
    unmount();
    card([GEDERA], { offers_delivery: true, delivery_areas: [{ city: "גדרה" }], delivery_zones: [{ name: "דרום", cities: ["גדרה"], delivery_fee: 20 }] });
    expect(screen.getByTestId("delivery-catalog")).toHaveTextContent(D.catalog_known);
    expect(screen.queryByRole("button", { name: D.catalog_add })).toBeNull();
  });

  it("a town in two rows goes to the first; the same row from two reads is one", () => {
    expect(planDelivery([GEDERA, { name: "משלוח לגדרה ויבנה", fee: "50", cities: ["גדרה", "יבנה"] }], []).map((r) => r.add))
      .toEqual([["גדרה"], ["יבנה"]]);
    expect(uniqueDelivery([GEDERA, PICKUP, { ...GEDERA, name: "משלוח  לגדרה" }])).toEqual([GEDERA, PICKUP]);
  });
});
