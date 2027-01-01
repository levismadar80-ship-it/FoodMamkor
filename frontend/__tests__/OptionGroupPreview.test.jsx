// MEH-4821: an add-on group as the customer will choose from it.
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import OptionGroupPreview from "@/components/dashboard/options/OptionGroupPreview";
import { previewGroup } from "@/lib/option-groups";

const row = (key, over) => ({ key, id: null, name: "", price: "", in_stock: true, is_default: false, sizes: {}, ...over });
const DRAFT = { name: "תוספות", rule: "any", min: "0", max: "1", repeat: false, perOption: "2", productIds: [], rows: [row("a", { name: "זיתים", price: "4" }), row("b", { name: "פטריות" })] };
const ui = (draft) => <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}><OptionGroupPreview draft={draft} /></NextIntlClientProvider>;
const preview = () => screen.queryByTestId("option-group-preview");

describe("OptionGroupPreview", () => {
  it.each([
    ["no group name", { ...DRAFT, name: " " }],
    ["no named add-on", { ...DRAFT, rows: [row("a"), row("b")] }],
  ])("nothing with %s", (_, draft) => {
    render(ui(draft));
    expect(preview()).toBeNull();
  });

  it("one, then many: each add-on with its price, a blank row left out", () => {
    const { rerender } = render(ui({ ...DRAFT, rows: [DRAFT.rows[0], row("c")] }));
    expect(preview()).toHaveTextContent("זיתים");
    expect(preview()).toHaveTextContent(/4/);
    expect(preview()).not.toHaveTextContent("פטריות");
    rerender(ui(DRAFT));
    expect(preview()).toHaveTextContent("פטריות");
  });

  it("can be tried, and a changed rule starts the try again", () => {
    const { rerender } = render(ui({ ...DRAFT, rule: "one_required" }));
    expect(preview().querySelector("[inert]")).toBeNull();
    const choices = () => within(preview()).getAllByRole("radio");
    fireEvent.click(choices()[1]);
    expect(choices()[1]).toBeChecked();
    rerender(ui({ ...DRAFT, rule: "one_optional" }));
    expect(preview().querySelector(":checked")).toBeNull();
  });
});

describe("previewGroup", () => {
  it("a number or a price still being typed never breaks it", () => {
    const group = previewGroup({ ...DRAFT, rule: "custom", min: "", max: "", rows: [row("a", { name: "זיתים", price: "4." }), row("b", { name: "תירס", price: "x" })] });
    expect(group).toMatchObject({ min_select: 0, max_select: 1, max_per_option: 1 });
    expect(group.options.map((o) => o.price_agorot)).toEqual([400, 0]);
  });
});
