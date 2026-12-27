// MEH-4467: the street and the delivery details of an order form.
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import Button from "@/components/ui/Button";
import OrderAddressFields from "@/components/public/OrderAddressFields";
import { ADDRESS_ROOM, fullAddress } from "@/lib/address-line";
import he from "@/messages/he.json";

const T = he.producer.detail.order_sheet;
const SERVER_MAX = 300;

function Harness() {
  const [address, setAddress] = useState("");
  const [details, setDetails] = useState("");
  return (
    <NextIntlClientProvider locale="he" messages={he}>
      <OrderAddressFields address={address} details={details} testId="address" onAddress={setAddress} onDetails={setDetails} />
      <Button>כפתור</Button>
    </NextIntlClientProvider>
  );
}

const type = (id, value) => fireEvent.change(screen.getByTestId(id), { target: { value } });

describe("OrderAddressFields", () => {
  it("a street with no number: a reminder after she moves on, gone when she comes back", () => {
    render(<Harness />);
    const street = screen.getByTestId("address");
    type("address", "הרצל");
    expect(screen.queryByTestId("address-no-number")).toBeNull();
    fireEvent.blur(street, { relatedTarget: screen.getByTestId("address-details") });
    expect(street).toHaveAccessibleDescription(T.address_no_number);
    fireEvent.focus(street);
    expect(screen.queryByTestId("address-no-number")).toBeNull();
  });

  it("a parcel is not left by the door on her word: that example is not offered", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <OrderAddressFields address="" details="" testId="address" parcel onAddress={() => {}} onDetails={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("address-details")).toHaveAccessibleDescription(T.address_details_hint_parcel);
  });

  it("no reminder with a number, with nothing typed, or on the way to a button", () => {
    render(<Harness />);
    const street = screen.getByTestId("address");
    fireEvent.blur(street);
    expect(screen.queryByTestId("address-no-number")).toBeNull();
    type("address", "הרצל");
    fireEvent.blur(street, { relatedTarget: screen.getByRole("button", { name: "כפתור" }) });
    expect(screen.queryByTestId("address-no-number")).toBeNull();
    type("address", "הרצל 5");
    fireEvent.blur(street);
    expect(screen.queryByTestId("address-no-number")).toBeNull();
  });

  it("the details are optional, and the two fields together fit the server's limit", () => {
    render(<Harness />);
    expect(screen.getByTestId("address-details")).not.toBeRequired();
    type("address", "א".repeat(200));
    expect(screen.getByTestId("address-details").maxLength).toBe(ADDRESS_ROOM - 200);
    expect(fullAddress("א".repeat(200), "ב".repeat(ADDRESS_ROOM - 200))).toHaveLength(SERVER_MAX);
  });

  it("one address from both, with no comma to spare", () => {
    expect(fullAddress("הרצל 5, ", " דירה 3 ")).toBe("הרצל 5, דירה 3");
    expect(fullAddress("הרצל 5", "")).toBe("הרצל 5");
    expect(fullAddress(" ", "דירה 3")).toBe("");
  });
});
