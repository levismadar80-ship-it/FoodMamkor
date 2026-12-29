/**
 * MEH-4157 review: the business page's WhatsApp button renders on the server
 * (no `document`) for 0, 1 and many pickup points, and the date in the 1-point
 * message follows the page's locale. The shared vitest setup needs jsdom, so
 * this file renders with react-dom/server and removes `document` for each
 * test — a component that reads it during render throws here as on the server.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import PrimaryContactButton from "@/components/PrimaryContactButton";
import he from "../messages/he.json";
import en from "../messages/en.json";

vi.mock("@/lib/contact-tracking", () => ({ trackPrimaryCtaClick: vi.fn() }));

const base = { id: "b1", name: "משק 24", phone: "0501234567", primary_contact_method: "whatsapp" };
const point = (id, days) => ({ id, kind: "pickup", label: `נקודה ${id}`, pickup_days: days });
// The addresses of the links, decoded one by one: the page around them may hold
// a bare «%» (a colour in a class), which is not a URL.
const links = (producer, locale = "he") => {
  const page = renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === "he" ? he : en} timeZone="Asia/Jerusalem">
      <PrimaryContactButton producer={producer} askHandover />
    </NextIntlClientProvider>,
  );
  return [...page.matchAll(/href="([^"]*)"/g)].map(([, href]) => decodeURIComponent(href)).join("\n");
};

beforeEach(() => vi.stubGlobal("document", undefined));
afterEach(() => vi.unstubAllGlobals());

describe("PrimaryContactButton on the server", () => {
  it("control: there is no document here", () => {
    expect(typeof document).toBe("undefined");
  });

  it("0, 1 and many points all render a WhatsApp link", () => {
    expect(links(base)).toContain("wa.me");
    expect(links({ ...base, locations: [point("a", ["שלישי"])] })).toContain("wa.me");
    expect(links({ ...base, locations: [point("a", ["שלישי"]), point("b", ["חמישי"])] })).toContain("wa.me");
  });

  it("one point: the message names the date in the page's language", () => {
    expect(links({ ...base, locations: [point("a", ["שלישי"])] })).toMatch(/לאיסוף ב״.*נקודה a.*״ ביום/);
    expect(links({ ...base, locations: [point("a", ["שלישי"])] }, "en")).toMatch(/Tuesday/);
  });
});
