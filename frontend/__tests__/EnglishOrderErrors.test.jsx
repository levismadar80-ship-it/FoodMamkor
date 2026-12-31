/** MEH-4467: a refusal of the order form reaches a buyer on /en in English,
 * and a buyer on the Hebrew site in the words she had before. */
import { afterEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import ApiErrorCopyBridge from "@/components/ApiErrorCopyBridge";
import { detailToMessage, registerApiErrorResolver } from "@/lib/errors";
import en from "@/messages/en.json";
import he from "@/messages/he.json";

const ORDER_CODES = Object.keys(en.error.api).filter((code) => /^(order|custom_request|restock)_/.test(code));
const PARAMS = { name: "Sourdough", days: 2, start: "12:00", end: "15:00", left: 3, minimum: "120", missing: "35.50", currency: "₪", max: 3, day: "4/1", least: "1 kg", step: "500 g", qty: "750 g" };
const HEBREW = /[֐-׿]/;

const MESSAGES = { en, he };

const say = (locale, detail) => {
  render(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone="Asia/Jerusalem">
      <ApiErrorCopyBridge />
    </NextIntlClientProvider>,
  );
  return detailToMessage(detail);
};

afterEach(() => registerApiErrorResolver(undefined));

describe("order refusals in the buyer's language", () => {
  it.each(ORDER_CODES)("%s has no Hebrew on /en", (code) => {
    const text = say("en", { code, message: "עברית", params: PARAMS });
    expect(text).toBeTruthy();
    expect(text).not.toMatch(HEBREW);
    expect(text).not.toMatch(/[{}]/);
  });

  it.each([
    ["en", 1, "“Sourdough” must be ordered at least 1 day ahead. Please pick a later time or remove it from the order"],
    ["en", 3, "“Sourdough” must be ordered at least 3 days ahead. Please pick a later time or remove it from the order"],
    ["he", 1, "את \"Sourdough\" צריך להזמין לפחות יום אחד מראש. צריך לבחור מועד מאוחר יותר או להסיר אותו מההזמנה"],
    ["he", 2, "את \"Sourdough\" צריך להזמין לפחות יומיים מראש. צריך לבחור מועד מאוחר יותר או להסיר אותו מההזמנה"],
    ["he", 3, "את \"Sourdough\" צריך להזמין לפחות 3 ימים מראש. צריך לבחור מועד מאוחר יותר או להסיר אותו מההזמנה"],
  ])("%s: a product ordered ahead, %#", (...row) => {
    const [locale, days, text] = row;
    expect(say(locale, { code: "order_product_too_soon", message: "", params: { name: "Sourdough", days, ahead: "" } })).toBe(text);
  });

  it("a form check (422) that carries a code is in the page's language, any other keeps its sentence", () => {
    const detail = [
      { type: "coded", msg: he.error.api.order_name_needed, ctx: { code: "order_name_needed", message: he.error.api.order_name_needed, params: {} } },
      { type: "value_error", msg: "Value error, plain" },
    ];
    expect(say("en", detail)).toBe("Please enter a name · plain");
    expect(say("he", detail)).toBe("צריך למלא שם · plain");
  });

  it("the delivery minimum keeps its amounts", () => {
    const detail = { code: "order_delivery_minimum", message: "", params: PARAMS };
    expect(say("en", detail)).toBe("The minimum for a delivery order is ₪120. You need ₪35.50 more.");
  });
});
