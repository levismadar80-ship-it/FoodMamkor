// MEH-4821: the publish form shows the bag as the row customers see, from the
// same fields the POST sends.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import RescueBagPreview from "@/components/dashboard/RescueBagPreview";
import { EMPTY_ITEM } from "@/components/dashboard/RescueItemFields";
import { offerFields, splitItems } from "@/lib/rescue-offer-fields";

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }), useOptionalAuth: () => null }));

const FORM = { qty_total: 5, price: "25", worth: "60", from: "18:00", to: "19:30", cancelMin: 30 };
const BUSINESS = { name: "מאפיית הגליל", images: ["", "https://res.cloudinary.com/demo/image/upload/a.jpg"], city: "חיפה" };
const POINT = { id: "l1", city: "חיפה", address: "הנמל 3" };
const PRODUCTS = [{ id: "p1", name: "עוגת גבינה", price_min: 80, price_max: null, image_url: null }];
const show = (over) => {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
      <RescueBagPreview form={FORM} item={EMPTY_ITEM} itemsText="לחמים, מאפים" products={PRODUCTS} business={BUSINESS} point={POINT} {...over} />
    </NextIntlClientProvider>,
  );
  return screen.queryByTestId("rescue-publish-preview");
};
const text = (el) => el.textContent.replace(/\u00a0/g, " ");

describe("RescueBagPreview", () => {
  it("a bag: the business, what is inside, where, when, how many, and worth against price", () => {
    const shown = text(show());
    for (const part of ["כך זה ייראה ללקוחות", "מאפיית הגליל", "לחמים, מאפים", "הנמל 3", "18:00", "19:30", "5", "60", "25"]) expect(shown).toContain(part);
  });

  it("a worth that is not above the price is not shown", () => {
    show({ form: { ...FORM, worth: "20" } });
    expect(screen.queryByTestId("rescue-row-worth")).toBeNull();
  });

  it.each([
    ["no price", { form: { ...FORM, price: "" } }],
    ["a price that cannot be read", { form: { ...FORM, price: "abc" } }],
    ["no quantity", { form: { ...FORM, qty_total: "" } }],
    ["a product with no name", { item: { ...EMPTY_ITEM, kind: "item" } }],
    ["a business that did not load", { business: null }],
  ])("nothing with %s", (_, over) => {
    expect(show(over)).toBeNull();
  });

  it("a typed 0 is a free bag", () => {
    expect(show({ form: { ...FORM, price: "0", worth: "" } })).not.toBeNull();
  });

  it("a product off her list: its name and regular price, as the server copies them", () => {
    const shown = text(show({ item: { ...EMPTY_ITEM, kind: "item", productId: "p1" } }));
    expect(screen.getByTestId("rescue-row-name")).toHaveTextContent("עוגת גבינה");
    expect(shown).toContain("80");
    expect(shown).not.toContain("לחמים");
  });

  it("a typed product keeps the name and price that were typed", () => {
    const shown = text(show({ item: { ...EMPTY_ITEM, kind: "item", name: "פשטידה", regularPrice: "50" } }));
    expect(screen.getByTestId("rescue-row-name")).toHaveTextContent("פשטידה");
    expect(shown).toContain("50");
  });
});

describe("offerFields", () => {
  it("hours are on the Israel clock, and cancelling ends before pickup", () => {
    expect(offerFields(FORM, "2027-01-03", false)).toEqual({
      date: "2027-01-03", qty_total: 5, price_agorot: 2500, value_min_agorot: 6000,
      pickup_start: "2027-01-03T16:00:00.000Z", pickup_end: "2027-01-03T17:30:00.000Z", cancel_until: "2027-01-03T15:30:00.000Z",
    });
  });

  it("no hour yet does not throw", () => {
    expect(offerFields({ ...FORM, from: "" }, "2027-01-03", false)).toMatchObject({ pickup_start: null, cancel_until: null });
  });

  it("splits the contents", () => {
    expect(splitItems(" לחמים, ,מאפים ")).toEqual(["לחמים", "מאפים"]);
  });
});
