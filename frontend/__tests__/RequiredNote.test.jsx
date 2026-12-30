/**
 * A red star on a field says nothing by itself: the form that draws one says
 * once what it means (components/ui/RequiredNote.jsx). This reads the source,
 * because no single render reaches every form: a new form with a star fails
 * here until it draws the line or is listed with a reason.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import RequiredNote from "@/components/ui/RequiredNote";
import he from "@/messages/he.json";

const FIELDS = "Input|Textarea|Select|PasswordField|DateField|DateTimeField";

const WITHOUT = {
  "one field": [
    "app/[locale]/forgot-password/ForgotPasswordClient.jsx",
    "components/IdentityReauth.jsx",
    "components/ReportButton.jsx",
    "components/BusinessReportDialog.jsx", // one starred field; the email says it may be left empty
    "components/admin/AdminProductRenameButton.jsx",
    "components/dashboard/staff/StaffCard.jsx",
  ],
  "no visible label, so no star": ["app/[locale]/reset-password/ResetPasswordClient.jsx"],
  "part of a form that draws the line": [
    "app/[locale]/register/producer/steps/MarketStandsField.jsx",
    "components/CitySearch.jsx",
    "components/EventPlaceField.jsx",
    "components/FieldHelpLabel.jsx",
    "components/MenuReviewRow.jsx",
    // OrderDestinationForm draws the line; its «מתי לשלוח» select is part of it (Sapir, 27/12/2026: «לאשר את שניהם»).
    "components/dashboard/orders/OrderSendWhenSelect.jsx",
    "components/RegistrationMethodField.jsx",
    "components/RegistrationSessionSelect.jsx",
    "components/group-buy/GroupBuyBulkPriceFields.jsx",
    "components/group-buy/GroupBuyPriceTiersFields.jsx",
    "components/public/OrderAddressFields.jsx",
    "components/public/OrderSheetChoices.jsx",
    "components/public/OrderSheetGift.jsx",
    "components/public/OrderSheetPhone.jsx",
  ],
  "staff screens only": [
    "app/[locale]/admin/kashrut/page.js",
    "app/[locale]/admin/outreach/page.jsx",
    "app/[locale]/admin/social-posts/page.jsx",
    "components/admin/DraftProductsPanel.jsx",
    "components/admin/ProducerForm.jsx",
  ],
  "star only on a rare choice": [
    "app/[locale]/producer/dashboard/edit/cards/OffersCard.jsx",
    "app/[locale]/producer/dashboard/offer/PostsCard.jsx", // the date and hour, drawn only after «במועד אחר»
    "components/ReviewReportMenu.jsx",
    "components/dashboard/CostCalculator.jsx", // drawn only after «לחשב כמה זה עולה לי»
    // Drawn only after «להוסיף הנחה» and a choice; every field there is needed.
    "components/dashboard/ProductMultiBuyField.jsx",
    "components/dashboard/ProductQtyPercentField.jsx",
    "components/dashboard/ProductSaleField.jsx",
  ],
};

/** @param {string} dir @returns {string[]} */
const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (path === "components/ui" || name === "dev") return [];
    if (statSync(path).isDirectory()) return files(path);
    return /\.jsx?$/.test(name) ? [path] : [];
  });

// An opening tag of a labelled field with `required`, or a star written by hand.
const drawsStar = (/** @type {string} */ source) =>
  new RegExp(`<(${FIELDS})\\b(?:(?!\\n\\s*\\/>)[^<])*?\\srequired\\b`).test(source) || source.includes('{" *"}');

describe("the line that explains the red star", () => {
  it("shows the star and the words, and stays out of the screen reader's way", () => {
    render(<NextIntlClientProvider locale="he" messages={he}><RequiredNote /></NextIntlClientProvider>);
    const line = screen.getByTestId("required-note");
    expect(line.textContent).toBe(`* ${he.common.required_note}`);
    expect(line.getAttribute("aria-hidden")).toBe("true");
  });

  it("is drawn by every form with a star, or the file is listed with a reason", () => {
    const listed = Object.values(WITHOUT).flat();
    const stars = [...files("app"), ...files("components")].filter((f) => drawsStar(readFileSync(f, "utf8")));
    expect(stars.length).toBeGreaterThan(20);
    expect(stars.filter((f) => !listed.includes(f) && !readFileSync(f, "utf8").includes("<RequiredNote"))).toEqual([]);
  });
});
