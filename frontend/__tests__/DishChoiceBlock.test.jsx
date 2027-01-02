// MEH-4572 — the product sheet's choice block for a dish with add-on groups.
// Cells: size 0 / many × group required / optional × one pick / several /
// several of one option × «הוספה» with a group empty / complete, sold-out option.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";
import DishChoiceBlock from "@/components/public/DishChoiceBlock";
import { lineKey } from "@/lib/product-variants";

const bread = {
  id: "g-bread", name: "לחם", min_select: 1, max_select: 1, max_per_option: 1,
  options: [
    { id: "o-white", name: "לבן", price_agorot: 0, in_stock: true, is_default: false },
    { id: "o-dark", name: "מלא", price_agorot: 300, in_stock: true },
  ],
};
const sauce = {
  id: "g-sauce", name: "רטבים", min_select: 0, max_select: 2, max_per_option: 1,
  options: [
    { id: "o-tahini", name: "טחינה", price_agorot: 0, in_stock: true, is_default: true },
    { id: "o-amba", name: "עמבה", price_agorot: 200, in_stock: true },
    { id: "o-harif", name: "חריף", price_agorot: 0, in_stock: false },
  ],
};
const extras = {
  id: "g-extra", name: "תוספות", min_select: 0, max_select: 3, max_per_option: 2,
  options: [{ id: "o-egg", name: "ביצה", price_agorot: 400, in_stock: true }],
};
const dish = {
  id: "p1", name: "כריך", in_stock: true, price_min_agorot: 3000, price_max_agorot: 3000,
  option_groups: [bread, sauce, extras],
};

function renderBlock(orderable = dish, picks = {}) {
  const onChange = vi.fn();
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <DishChoiceBlock product={{ id: orderable.id, name: orderable.name }} orderable={orderable} picks={picks} onChange={onChange} />
    </NextIntlClientProvider>,
  );
  return onChange;
}

describe("DishChoiceBlock", () => {
  it("starts with the defaults picked and the price of one dish", () => {
    renderBlock();
    expect(screen.getByLabelText("טחינה")).toBeChecked();
    // The bread group is still empty, so the button counts it, beside the price.
    expect(screen.getByTestId("dish-add")).toHaveTextContent("נשארה בחירה אחת · 30 ₪");
  });

  it("says «הוספה» once every required pick is made", () => {
    renderBlock();
    fireEvent.click(screen.getByLabelText("מלא"));
    // 30 + 3 for the dark bread
    expect(screen.getByTestId("dish-add")).toHaveTextContent("הוספה להזמנה · 33 ₪");
  });

  it("counts the picks left in Hebrew plural forms, the size included", () => {
    const two = { ...bread, id: "g-two", name: "סלטים", min_select: 2, max_select: 2,
      options: [
        { id: "o-hummus", name: "חומוס", price_agorot: 0, in_stock: true },
        { id: "o-eggplant", name: "חציל", price_agorot: 0, in_stock: true },
      ] };
    const sized = { ...dish, variants: [
      { id: "s-s", name: "קטנה", price_agorot: 3000, in_stock: true },
      { id: "s-l", name: "גדולה", price_agorot: 4000, in_stock: true },
    ], option_groups: [bread, two] };
    renderBlock(sized);
    // size + bread + two salads = 4
    expect(screen.getByTestId("dish-add")).toHaveTextContent(/^נשארו 4 בחירות · /);
    fireEvent.click(screen.getByLabelText("קטנה"));
    fireEvent.click(screen.getByLabelText("מלא"));
    expect(screen.getByTestId("dish-add")).toHaveTextContent(/^נשארו שתי בחירות · /);
    fireEvent.click(screen.getByLabelText("חומוס"));
    expect(screen.getByTestId("dish-add")).toHaveTextContent(/^נשארה בחירה אחת · /);
    fireEvent.click(screen.getByLabelText("חציל"));
    expect(screen.getByTestId("dish-add")).toHaveTextContent(/^הוספה להזמנה · /);
  });

  it("sizes on a percent sale: both prices on the row, and before a pick the button says the lowest", () => {
    const row = (id, name, price, was, in_stock = true) => ({ id, name, price_agorot: price, regular_agorot: was, price_is_estimate: false, in_stock });
    renderBlock({ ...dish, option_groups: [sauce], variants: [row("v0", "אישי", 900, 1000, false), row("v1", "קטן", 1800, 2000), row("v2", "גדול", 3150, 3500)] });
    expect(screen.getByTestId("dish-add")).toHaveTextContent("18 ₪");
    expect(screen.getAllByText("במקום", { exact: false })).toHaveLength(2);
    fireEvent.click(screen.getByLabelText("גדול"));
    expect(screen.getByTestId("dish-add")).toHaveTextContent("31.50 ₪");
  });

  it("marks the empty required group and adds nothing", () => {
    const onChange = renderBlock();
    fireEvent.click(screen.getByTestId("dish-add"));
    expect(onChange).not.toHaveBeenCalled();
    const missing = screen.getByTestId("dish-group-missing");
    expect(missing).toHaveTextContent(he.dish_choice.missing);
    expect(missing.closest("fieldset")).toHaveAttribute("data-group", "g-bread");
  });

  it("adds one line with the sorted option ids and the full price", () => {
    const onChange = renderBlock();
    fireEvent.click(screen.getByLabelText("מלא"));
    fireEvent.click(screen.getByLabelText("עמבה"));
    const egg = within(screen.getAllByTestId("dish-option-stepper")[0]);
    fireEvent.click(egg.getByRole("button", { name: "עוד אחד: ביצה" }));
    fireEvent.click(egg.getByRole("button", { name: "עוד אחד: ביצה" }));
    fireEvent.click(screen.getByRole("button", { name: "עוד מנה" }));
    // 30 + 3 + 2 + 2×4 = 43, twice
    expect(screen.getByTestId("dish-add")).toHaveTextContent("86 ₪");
    fireEvent.click(screen.getByTestId("dish-add"));
    expect(onChange).toHaveBeenCalledWith(lineKey("p1", null, ["o-dark", "o-tahini", "o-amba", "o-egg", "o-egg"]), 2);
    expect(screen.getByTestId("dish-added")).toHaveTextContent("נוספו 2 להזמנה: כריך");
    // back to the defaults for the next dish
    expect(screen.getByLabelText("מלא")).not.toBeChecked();
  });

  it("a press that adds nothing takes away the «נוסף» of the dish before it", () => {
    renderBlock();
    fireEvent.click(screen.getByLabelText("מלא"));
    fireEvent.click(screen.getByTestId("dish-add"));
    expect(screen.getByTestId("dish-added")).toHaveTextContent("כריך");
    fireEvent.click(screen.getByTestId("dish-add"));
    expect(screen.getByTestId("dish-group-missing")).toBeInTheDocument();
    expect(screen.getByTestId("dish-added")).not.toHaveTextContent("כריך");
  });

  it("stops a group at its maximum and keeps a sold-out option off", () => {
    renderBlock();
    fireEvent.click(screen.getByLabelText("עמבה")); // tahini + amba = 2 of 2
    expect(screen.getByLabelText("חריף")).toBeDisabled();
    const sauceRows = screen.getAllByTestId("dish-choice-row").filter((r) => r.textContent.includes("חריף"));
    expect(sauceRows[0]).toHaveTextContent(he.producer.detail.order_cart.sold_out);
  });

  it("asks for a size when there are two, priced per size", () => {
    const sized = {
      ...dish,
      variants: [
        { id: "v-s", name: "קטנה", price_agorot: 3000, in_stock: true },
        { id: "v-l", name: "גדולה", price_agorot: 4000, in_stock: true },
      ],
    };
    const onChange = renderBlock(sized);
    fireEvent.click(screen.getByLabelText("מלא"));
    fireEvent.click(screen.getByTestId("dish-add"));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId("dish-group-missing").closest("fieldset")).toHaveAttribute("data-group", "size");
    fireEvent.click(screen.getByLabelText("גדולה"));
    fireEvent.click(screen.getByTestId("dish-add"));
    expect(onChange).toHaveBeenCalledWith(lineKey("p1", "v-l", ["o-dark", "o-tahini"]), 1);
  });

  it("adds to the same line when the same choice is already in the cart", () => {
    const key = lineKey("p1", null, ["o-white", "o-tahini"]);
    const onChange = renderBlock(dish, { [key]: 3 });
    fireEvent.click(screen.getByLabelText("לבן"));
    fireEvent.click(screen.getByTestId("dish-add"));
    expect(onChange).toHaveBeenCalledWith(key, 4);
  });

  it("says sold out instead of «הוספה» when the dish is out", () => {
    renderBlock({ ...dish, in_stock: false });
    expect(screen.queryByTestId("dish-add")).toBeNull();
    expect(screen.getByTestId("dish-sold-out")).toHaveTextContent(he.producer.detail.order_cart.sold_out);
  });
  it("an optional one-pick group swaps and can be emptied again", () => {
    const side = {
      id: "g-side", name: "תוספת", min_select: 0, max_select: 1, max_per_option: 1,
      options: [
        { id: "o-chips", name: "צ׳יפס", price_agorot: 900, in_stock: true },
        { id: "o-salad", name: "סלט", price_agorot: 700, in_stock: true },
      ],
    };
    renderBlock({ ...dish, option_groups: [side] });
    const chips = screen.getByLabelText("צ׳יפס");
    expect(chips).toHaveAttribute("type", "checkbox");
    fireEvent.click(chips);
    fireEvent.click(screen.getByLabelText("סלט"));
    expect(screen.getByLabelText("צ׳יפס")).not.toBeChecked();
    expect(screen.getByTestId("dish-add")).toHaveTextContent("37 ₪");
    // a mis-tap is undone with one more tap
    fireEvent.click(screen.getByLabelText("סלט"));
    expect(screen.getByLabelText("סלט")).not.toBeChecked();
    expect(screen.getByTestId("dish-add")).toHaveTextContent("30 ₪");
  });

  it("names the option's price to a screen reader and ties the missing note to its group", () => {
    renderBlock();
    expect(screen.getByLabelText("מלא")).toHaveAccessibleDescription("+3\u00A0₪");
    fireEvent.click(screen.getByTestId("dish-add"));
    const group = screen.getByTestId("dish-group-missing").closest("fieldset");
    expect(group).toHaveAccessibleDescription(he.dish_choice.missing);
    expect(document.activeElement).toBe(screen.getByLabelText("לבן"));
  });

  it("moves focus into a required stepper group that is still empty", () => {
    const needEgg = { ...extras, min_select: 1 };
    renderBlock({ ...dish, option_groups: [needEgg] });
    fireEvent.click(screen.getByTestId("dish-add"));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "עוד אחד: ביצה" }));
  });
});
