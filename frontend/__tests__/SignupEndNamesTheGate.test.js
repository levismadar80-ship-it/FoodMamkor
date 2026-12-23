/**
 * The end of sign-up lists what is left before a business can be sent for
 * review. The list once left out the location, the first thing the dashboard
 * then asked for (checked 23/12/2026). The items come from the submit gate: a
 * new one with no words here fails.
 */
import { describe, it, expect } from "vitest";
import he from "@/messages/he.json";
import { submissionMissingItems } from "@/lib/submission-gate";

const sentence = he.auth.register.producer.success.next;

/** How the sentence names each item; null = filled in the form itself. */
const WORDS = {
  image: "תמונה של העסק",
  product: "מוצר ראשון",
  category: null,
  location: "מיקום או אזורי משלוח",
  phone_verified: "אימות מספר הוואטסאפ",
  email_verified: "אימות המייל",
};

describe("the list at the end of sign-up", () => {
  const missing = submissionMissingItems({});

  it("covers what the gate asks for", () => {
    expect([...missing].sort()).toEqual(Object.keys(WORDS).sort());
  });

  it.each(missing.filter((item) => WORDS[item]))("names «%s»", (item) => {
    expect(sentence).toContain(WORDS[item]);
  });
});
