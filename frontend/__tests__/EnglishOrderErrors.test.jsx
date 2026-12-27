/** MEH-4467: a refusal of the order form reaches a buyer on /en in English,
 * and a buyer on the Hebrew site in the words she had before. */
import { afterEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import ApiErrorCopyBridge from "@/components/ApiErrorCopyBridge";
import { detailToMessage, registerApiErrorResolver } from "@/lib/errors";
import en from "@/messages/en.json";
import he from "@/messages/he.json";

const ORDER_CODES = Object.keys(en.error.api).filter((code) => code.startsWith("order_"));
const PARAMS = { name: "Sourdough", days: 2, start: "12:00", end: "15:00", left: 3, minimum: "120", missing: "35.50", currency: "₪", max: 3, day: "4/1" };
const HEBREW = /[֐-׿]/;

const say = (locale, messages, detail) => {
  render(
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Jerusalem">
      <ApiErrorCopyBridge />
    </NextIntlClientProvider>,
  );
  return detailToMessage(detail);
};

afterEach(() => registerApiErrorResolver(undefined));

describe("order refusals in the buyer's language", () => {
  it.each(ORDER_CODES)("%s has no Hebrew on /en", (code) => {
    const text = say("en", en, { code, message: "עברית", params: PARAMS });
    expect(text).toBeTruthy();
    expect(text).not.toMatch(HEBREW);
    expect(text).not.toMatch(/[{}]/);
  });

  it.each([
    ["en", en, 1, "“Sourdough” must be ordered at least 1 day ahead. Please pick a later time or remove it from the order"],
    ["en", en, 3, "“Sourdough” must be ordered at least 3 days ahead. Please pick a later time or remove it from the order"],
    ["he", he, 1, "את «Sourdough» צריך להזמין לפחות יום אחד מראש. צריך לבחור מועד מאוחר יותר או להסיר מההזמנה"],
    ["he", he, 2, "את «Sourdough» צריך להזמין לפחות יומיים מראש. צריך לבחור מועד מאוחר יותר או להסיר מההזמנה"],
    ["he", he, 3, "את «Sourdough» צריך להזמין לפחות 3 ימים מראש. צריך לבחור מועד מאוחר יותר או להסיר מההזמנה"],
  ])("%s: a product ordered ahead, %#", (locale, messages, days, text) => {
    expect(say(locale, messages, { code: "order_product_too_soon", message: "", params: { name: "Sourdough", days, ahead: "" } })).toBe(text);
  });

  it("the delivery minimum keeps its amounts", () => {
    const detail = { code: "order_delivery_minimum", message: "", params: PARAMS };
    expect(say("en", en, detail)).toBe("The minimum for a delivery order is ₪120. You need ₪35.50 more.");
  });
});
