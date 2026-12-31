// MEH-3218: the switch in the product form and the legal warning.
// Cells of the warning: 0 drinks · one · wine and arak together.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import AlcoholWarning from "@/components/public/AlcoholWarning";
import ProductsSection from "@/components/ProductsSection";

vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const P = he.settings.products;
const F = P.form;
const W = he.producer.detail.sections.products.alcohol_warning;
const wrap = (ui) =>
  render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{ui}</NextIntlClientProvider>);
const alcohol = () => screen.queryByRole("switch", { name: F.alcohol_label });

beforeEach(() => vi.clearAllMocks());

describe("the switch «משקה אלכוהולי»", () => {
  const typeName = async (name) => {
    api.get.mockResolvedValue({ data: [] });
    wrap(<ProductsSection />);
    fireEvent.click(await screen.findByText(P.empty.cta));
    fireEvent.change(screen.getByLabelText(new RegExp(`^${F.name_label}`)), { target: { value: name } });
  };

  it("a plain product: hidden with the other details, and off once they open", async () => {
    await typeName("לחם");
    expect(alcohol()).toBeNull();
    fireEvent.click(screen.getByTestId("product-more-details-toggle"));
    expect(alcohol()).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByText(F.alcohol_strong_label)).toBeNull();
  });

  it("a wine turns it on in view; turning it off keeps the panel open", async () => {
    await typeName("יין אדום");
    expect(alcohol()).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("checkbox", { name: F.alcohol_strong_label })).not.toBeChecked();
    fireEvent.click(alcohol());
    expect(alcohol()).toHaveAttribute("aria-checked", "false");
  });

  it("the save sends what the form showed", async () => {
    const wine = { id: 1, name: "ערק", price_min: 90, contains_alcohol: true, alcohol_strong: true };
    api.get.mockResolvedValue({ data: [wine] });
    api.put.mockResolvedValue({ data: wine });
    wrap(<ProductsSection />);
    fireEvent.click(await screen.findByRole("button", { name: P.card.edit_aria_template.replace("{name}", "ערק") }));
    const strong = screen.getByRole("checkbox", { name: F.alcohol_strong_label });
    expect(strong).toBeChecked();
    fireEvent.click(strong);
    fireEvent.click(screen.getByRole("button", { name: P.save_edit_cta }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1]).toMatchObject({ contains_alcohol: true, alcohol_strong: false });
  });
});

describe("the warning", () => {
  it("nothing when no product is a drink", () => {
    wrap(<AlcoholWarning products={[{ contains_alcohol: false }, {}]} />);
    expect(screen.queryByTestId("alcohol-warning")).toBeNull();
  });

  it("the law's words, once however many wines", () => {
    wrap(<AlcoholWarning products={[{ contains_alcohol: true }, { contains_alcohol: true }]} />);
    expect(screen.getAllByText("אזהרה: מכיל אלכוהול – מומלץ להימנע משתייה מופרזת")).toHaveLength(1);
    expect(screen.queryByText(W.strong)).toBeNull();
  });

  it("wine and arak: both texts", () => {
    wrap(<AlcoholWarning products={[{ contains_alcohol: true }, { contains_alcohol: true, alcohol_strong: true }]} />);
    expect(screen.getByText(W.mild)).toBeInTheDocument();
    expect(screen.getByText("אזהרה: צריכה מופרזת של אלכוהול מסכנת חיים ומזיקה לבריאות!")).toBeInTheDocument();
  });
});
