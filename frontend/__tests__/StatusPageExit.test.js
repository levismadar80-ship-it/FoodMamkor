/**
 * A full-page message has one button, and a side road or a way out is a link
 * under it: `exit` (DESIGN.md «Two buttons, or a button and a link», Sapir
 * 1/1/2027, MEH-4821). `secondary`, a second button of the same size, is only
 * for two answers to one question; each such page is listed here with it.
 */
import { describe, it, expect } from "vitest";
import { elements, sourceFiles } from "./_field-owner";

const TWO_ANSWERS = {
  "app/[locale]/freshness/confirm/ConfirmClient.jsx": "is the page up to date: yes, or edit it",
  "app/[locale]/holiday-hours/confirm/HolidayHoursConfirmClient.jsx": "open on the holiday: yes or no",
  "app/[locale]/not-found.js": "where to go on from here: the home page or the map",
  "app/[locale]/oauth/authorize/OAuthAuthorizeClient.jsx": "let the app in: yes or no",
  "app/[locale]/registration/[token]/CancelRegistrationClient.jsx": "cancel the place: yes, or keep it",
  "app/[locale]/staff-invite/StaffInviteClient.jsx": "a guest signs in or signs up",
};

const uses = sourceFiles().filter(({ src }) => /<StatusPage\b/.test(src)).flatMap(({ file, src }) =>
  elements(src).filter((e) => e.name === "StatusPage").map((e) => ({ file, ...e })));

describe("full-page messages", () => {
  it("are found", () => expect(uses.length).toBeGreaterThan(10));
  it("have a second button only when it is a second answer", () => {
    const pages = [...new Set(uses.filter((u) => u.attrs.secondary).map((u) => u.file))].sort();
    expect(pages, "use exit={…}, or list the page with its question").toEqual(Object.keys(TWO_ANSWERS).sort());
  });
});
