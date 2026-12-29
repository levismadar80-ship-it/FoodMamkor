import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import PhoneField from "@/components/ui/PhoneField";
import { AutofillScope } from "@/components/ui/autofill-scope";

const field = () => screen.getByLabelText("טלפון");

describe("ui/PhoneField", () => {
  it("is a named tel field, left to right, with no autofill default", () => {
    render(<PhoneField label="טלפון" />);
    expect(field()).toHaveAttribute("type", "tel");
    expect(field()).toHaveAttribute("inputmode", "tel");
    expect(field()).toHaveAttribute("dir", "ltr");
    expect(field()).not.toHaveAttribute("autocomplete");
  });

  it("follows <AutofillScope>, and the caller's value beats it", () => {
    const { rerender } = render(<AutofillScope><PhoneField label="טלפון" /></AutofillScope>);
    expect(field()).toHaveAttribute("autocomplete", "off");
    rerender(<AutofillScope><PhoneField label="טלפון" autoComplete="tel" /></AutofillScope>);
    expect(field()).toHaveAttribute("autocomplete", "tel");
  });

  it("passes the rest through, the caller's inputMode included", () => {
    render(<PhoneField label="טלפון" inputMode="numeric" error="מספר לא תקין" defaultValue="050" />);
    expect(field()).toHaveAttribute("inputmode", "numeric");
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(field()).toHaveValue("050");
  });
});
