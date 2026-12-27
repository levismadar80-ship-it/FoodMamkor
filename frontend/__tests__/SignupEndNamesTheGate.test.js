/**
 * The end of sign-up lists what is left before a business can be sent for
 * review. The list once left out the location, the first thing the dashboard
 * then asked for (checked 23/12/2026). The items come from the submit gate: a
 * new one with no words here fails.
 */
import { describe, it, expect } from "vitest";
import he from "@/messages/he.json";
import { submissionMissingItems } from "@/lib/submission-gate";

const { next, next_organizer: nextOrganizer } = he.auth.register.producer.success;

/** How each sentence names each item; null = filled in the form itself. */
const BUSINESS = {
  image: "תמונה של העסק",
  product: "מוצר ראשון או סדנה",
  category: null,
  location: "מיקום או אזורי משלוח",
  receiving: "איך הלקוחות מקבלים מכם",
  phone_verified: "אימות מספר הוואטסאפ",
  email_verified: "אימות המייל",
};
const ORGANIZER = {
  image: "תמונה אחת",
  description: "כמה מילים על השוק או האירועים",
  upcoming_event: "אירוע אחד לפחות שעוד לא התקיים",
  phone_verified: "אימות מספר הוואטסאפ",
};

describe.each([
  ["a business", next, BUSINESS, submissionMissingItems({})],
  ["an organizer", nextOrganizer, ORGANIZER, submissionMissingItems({ kind: "organizer" })],
])("the list at the end of sign-up, %s", (_who, sentence, words, missing) => {
  it("covers what the gate asks for, and nothing else", () => {
    expect([...missing].sort()).toEqual(Object.keys(words).sort());
  });

  it.each(missing.filter((item) => words[item]))("names «%s»", (item) => {
    expect(sentence).toContain(words[item]);
  });
});
