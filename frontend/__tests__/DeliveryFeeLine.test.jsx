import { NextIntlClientProvider } from "next-intl";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import DeliveryFeeLine from "@/app/[locale]/producer/[id]/components/DeliveryFeeLine";
import he from "@/messages/he.json";

const show = (producer) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <DeliveryFeeLine producer={{ delivers: true, delivery_fee: null, free_delivery_above: null, delivery_areas: [], ...producer }} />
    </NextIntlClientProvider>,
  );
const line = () => screen.queryByTestId("delivery-fee-line");

describe("DeliveryFeeLine (MEH-4467)", () => {
  it("a fee and a free total", () => {
    show({ delivery_fee: 29, free_delivery_above: 250 });
    expect(line()).toHaveTextContent("משלוח: 29 ₪ · מעל 250 ₪: חינם");
  });
  it("fees that differ by area start with the lowest", () => {
    show({ delivery_areas: [{ delivery_fee: 20 }, { delivery_fee: 50 }] });
    expect(line()).toHaveTextContent("משלוח מ-20 ₪");
  });
  it("free delivery says nothing about a total", () => {
    show({ delivery_fee: 0, free_delivery_above: 250 });
    expect(line()).toHaveTextContent(/^משלוח חינם$/);
  });
  it("an area with a free total of its own: the business's total is left out", () => {
    show({ delivery_fee: 29, free_delivery_above: 500, delivery_areas: [{ free_delivery_above: 250 }] });
    expect(line()).toHaveTextContent(/^משלוח: 29 ₪$/);
  });
  it("a nationwide business's own terms, not its zones'", () => {
    show({ delivery_nationwide: true, delivery_fee: 29, delivery_areas: [{ delivery_fee: 10 }] });
    expect(line()).toHaveTextContent(/^משלוח: 29 ₪$/);
  });
  it("nationwide, and a zone with a free total of its own: no total", () => {
    show({ delivery_nationwide: true, delivery_fee: 29, free_delivery_above: 250, delivery_areas: [{ free_delivery_above: 300 }] });
    expect(line()).toHaveTextContent(/^משלוח: 29 ₪$/);
  });
  it.each([
    ["no fee stated", { free_delivery_above: 300 }],
    ["only some areas state a fee", { delivery_areas: [{ delivery_fee: 25 }, { delivery_fee: null }] }],
    ["no delivery", { delivers: false, delivery_fee: 29 }],
  ])("%s: no line", (_name, producer) => {
    show(producer);
    expect(line()).not.toBeInTheDocument();
  });
});
