import { describe, it, expect } from "vitest";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

/**
 * A link from an email or a message that stopped working says one sentence,
 * whatever it was for. On 24/12 seven pages said it in five ways. A new link
 * page adds its title here.
 */
const TITLES = [
  "newsletter_unsubscribe.error_title",
  "order_copies_unsubscribe.error_title",
  "cart_reminder_unsubscribe.error_title",
  "review_request_unsubscribe.error_title",
  "weekly_summary_unsubscribe.error_title",
  "delivery_waitlist_unsubscribe.error_title",
  "delivery_waitlist_host_confirm.error_title",
  "page_freshness.dead_title",
  "claim.invalid.title",
  "owner_invite.invalid.title",
  "order_handover.dead_title",
  "registration.cancel.not_found",
  "staff_invite.invalid_title",
  "draft_preview.invalid.title",
  "auth.passwordRecovery.reset.invalid_link",
];

const read = (messages, path) => path.split(".").reduce((node, key) => node?.[key], messages);

describe("a link that stopped working says the same thing on every page", () => {
  it.each(TITLES)("%s", (path) => {
    expect(read(he, path)).toBe("הקישור הזה כבר לא פעיל");
    expect(read(en, path)).toBe("This link is no longer active");
  });
});
