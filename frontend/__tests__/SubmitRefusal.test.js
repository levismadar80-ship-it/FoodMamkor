/**
 * What a refused business sign-up says (register/producer/submit-refusal.js).
 * MEH-4467: a sign-up the limiter stopped said «connection error, try again»,
 * so pressing again only met the same wall. Found when a browser test that had
 * never run in CI was run for the first time.
 */
import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";

import { submitRefusal } from "@/app/[locale]/register/producer/submit-refusal";
import messages from "@/messages/he.json";

const t = createTranslator({ locale: "he", messages });
const tPassword = createTranslator({ locale: "he", messages, namespace: "auth.passwordValidation" });
const refused = (status, data) =>
  submitRefusal({ isAxiosError: true, response: status ? { status, data } : undefined }, { isUpgrade: false, t, tPassword });

describe("submitRefusal", () => {
  it("a sign-up stopped by the limit says to wait, not that the connection failed", () => {
    expect(refused(429, { error: "Rate limit exceeded" })).toEqual({
      atPassword: false,
      text: messages.error.mapper.rate_limited,
    });
  });

  it("the server's own sentence wins", () => {
    expect(refused(400, { detail: "המייל כבר רשום" }).text).toBe("המייל כבר רשום");
  });

  it("no answer at all: the connection words", () => {
    expect(refused(0).text).toBe(messages.error.mapper.network);
  });
});
