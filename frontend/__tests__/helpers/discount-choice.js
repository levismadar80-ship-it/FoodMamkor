// The choices of the owner's discount form (ProductDiscountField), found by
// their label, as she finds them.
import { fireEvent, screen } from "@testing-library/react";
import he from "@/messages/he.json";

const t = he.settings.products.discount;

/** One choice's radio button. @param {"sale" | "set" | "percent"} kind */
export const discountChoice = (kind) =>
  screen.getByRole("radio", { name: (name) => [t[`${kind}_label`], t[`${kind}_percent_label`]].some((label) => label && name.startsWith(label)) });

/** «להוסיף הנחה», then one of the choices. @param {"sale" | "set" | "percent"} kind */
export function pickDiscount(kind) {
  fireEvent.click(screen.getByTestId("product-discount-open"));
  fireEvent.click(discountChoice(kind));
}
