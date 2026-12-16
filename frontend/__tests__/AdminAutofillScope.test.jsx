import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Input from "@/components/ui/Input";
import { OTHERS_DETAILS_AUTOCOMPLETE } from "@/lib/others-details-autocomplete";

// MEH-4467: every admin screen holds other people's details, so the admin
// layout must put its tree inside an AutofillScope. Rendered, not read as text:
// the real layout renders a real ui/Input as its child.
vi.mock("@/components/i18n/RouteMessagesProvider", () => ({ default: ({ children }) => <>{children}</> }));
vi.mock("@/app/[locale]/admin/AdminLayoutClient", () => ({ default: ({ children }) => <main>{children}</main> }));

import AdminLayout from "@/app/[locale]/admin/layout";

describe("admin layout autofill scope", () => {
  it("gives an email field inside the admin tree the others-details token", () => {
    render(<AdminLayout><Input label="admin-email" type="email" /></AdminLayout>);
    expect(screen.getByLabelText("admin-email")).toHaveAttribute("autocomplete", OTHERS_DETAILS_AUTOCOMPLETE);
  });

  it("the same field outside the admin layout has none", () => {
    render(<Input label="plain-email" type="email" />);
    expect(screen.getByLabelText("plain-email")).not.toHaveAttribute("autocomplete");
  });
});
