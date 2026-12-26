// @ts-check
/**
 * MEH-3180: the consent to emailed receipts is recorded by version
 * (billing_receipt_details.consent_version). This list is what each version
 * said, so a sentence that changes without a new version fails here. Never edit
 * a row: add one, and set RECEIPT_CONSENT_VERSION in backend/app/pricing.py.
 */
import { expect, it } from "vitest";
import SHARED from "../lib/server-constants.json";
import en from "../messages/en.json";
import he from "../messages/he.json";

/** @type {Record<string, { he: string, en: string }>} */
const WORDS = {
  "2026-12-24": {
    he: "אנחנו מסכימים לקבל ממהמקור קבלות במייל, כמסמך ממוחשב ולא על נייר.",
    en: "We agree to get receipts from Mehamakor by email, as a computerized document and not on paper.",
  },
};

it("the sentence on the screen is the one its version names", () => {
  expect({
    he: he.dashboard.producer.billing.receipts.consent,
    en: en.dashboard.producer.billing.receipts.consent,
  }).toEqual(WORDS[SHARED.receipt_consent_version]);
});
