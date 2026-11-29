// MEH-4007: the product form keeps unit, diet, allergens, storage and days
// behind «פרטים נוספים». Tests of those fields open it first; a product that
// already has a value there opens it by itself (ProductMoreFields.test.jsx).
import { fireEvent, screen } from "@testing-library/react";

export function openMoreDetails() {
  const toggle = screen.getByTestId("product-more-details-toggle");
  if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
}
