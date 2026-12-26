// @ts-check
// MEH-4859: while the request waits, the buyer sees who got it (the owner's
// photo and name). Nothing once the business answered, and nothing when the
// business has no person to show. Rendered with the real he.json.
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

import OrderSentTo from "@/app/[locale]/order/[id]/OrderSentTo";

const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/owner/owner_1.jpg";

/** @param {{ status: string, business: any }} props */
const draw = ({ status, business }) => render(
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    <OrderSentTo status={status} business={business} />
  </NextIntlClientProvider>,
);

describe("OrderSentTo", () => {
  it("names the contact person and shows the owner's photo while pending", () => {
    draw({ status: "pending", business: { name: "משק 24", contact_name: "טל לוי", owner_photo_url: PHOTO } });
    expect(screen.getByTestId("order-sent-to").textContent).toContain("הבקשה הגיעה ישירות אל");
    expect(screen.getByTestId("order-sent-to").textContent).toContain("טל לוי");
    // Decorative: the name is in the sentence, so a photo that fails to load is not an unnamed image.
    const photo = screen.getByTestId("order-sent-to-photo");
    expect(photo.getAttribute("aria-hidden")).toBe("true");
    expect(within(photo).getByRole("presentation", { hidden: true }).getAttribute("src")).toContain("owner_1.jpg");
  });

  it("says «לבית העסק» when there is a photo but no contact name", () => {
    draw({ status: "pending", business: { name: "משק 24", contact_name: "  ", owner_photo_url: PHOTO } });
    expect(screen.getByTestId("order-sent-to").textContent).toBe(he.order_status.sent_to_business);
  });

  it("shows the name without a photo when there is none", () => {
    draw({ status: "pending", business: { name: "משק 24", contact_name: "טל לוי", owner_photo_url: null } });
    expect(screen.getByTestId("order-sent-to").textContent).toContain("טל לוי");
    expect(screen.queryByTestId("order-sent-to-photo")).toBeNull();
  });

  it.each([
    ["the business answered", "confirmed", { name: "משק 24", contact_name: "טל לוי", owner_photo_url: PHOTO }],
    ["no person to show", "pending", { name: "משק 24", contact_name: null, owner_photo_url: null }],
    ["the business read failed", "pending", null],
  ])("draws nothing when %s", (_why, status, business) => {
    draw({ status, business });
    expect(screen.queryByTestId("order-sent-to")).toBeNull();
  });
});
