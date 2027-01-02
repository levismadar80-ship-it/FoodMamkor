/**
 * MEH-4467: /privacy §9 promises an email or a notice on the site for a
 * material change. The notice shows until its date, links to both pages, and a
 * change that looks material asks whoever makes it for a decision.
 * Does NOT see: a new use written into the words of an existing line.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import PolicyNotice from "@/components/PolicyNotice";
import { POLICY_NOTICE_UNTIL, policyNoticeShows } from "@/lib/policy-notice";
import en from "../messages/en.json";
import he from "../messages/he.json";

vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
}));

const translator = (locale, messages) => createTranslator({ locale, messages, namespace: "sweep_tail.layout" });

describe("the notice about the terms and the privacy policy", () => {
  it.each([
    ["he", he, "תנאי השימוש", "מדיניות הפרטיות", "תנאי התשלום לבתי עסק", "מה השתנה?"],
    ["en", en, "Terms of Use", "Privacy Policy", "payment terms for businesses", "What changed?"],
  ])(
    "%s: says what changed and links to the pages until its last day",
    (locale, messages, terms, privacy, business, what) => {
      render(<PolicyNotice t={translator(locale, messages)} today={POLICY_NOTICE_UNTIL} />);
      // Closed: one short line that holds no link. The list opens on a press.
      const line = messages.sweep_tail.layout.policy_notice;
      expect(line).not.toMatch(/<(terms|privacy|business)>/);
      expect(line.replaceAll(/<\/?more>/g, "").length).toBeLessThan(65);
      const box = screen.getByRole("group");
      expect(box).not.toHaveAttribute("open");
      fireEvent.click(screen.getByText(what));
      expect(box).toHaveAttribute("open");
      expect(screen.getByRole("link", { name: terms })).toHaveAttribute("href", "/terms");
      expect(screen.getByRole("link", { name: privacy })).toHaveAttribute("href", "/privacy");
      expect(screen.getByRole("link", { name: business })).toHaveAttribute("href", "/terms/business");
    },
  );

  it("is gone the day after", () => {
    const { container } = render(<PolicyNotice t={translator("he", he)} today="2099-01-01" />);
    expect(container).toBeEmptyDOMElement();
    const next = new Date(`${POLICY_NOTICE_UNTIL}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    expect(policyNoticeShows(next.toISOString().slice(0, 10))).toBe(false);
  });
});

describe("a change that looks material", () => {
  const DECIDE =
    "Is this material for people who use the site (a new company that gets data, a new use, less for them)? " +
    "Then write what changed in policy_notice_changes and move POLICY_NOTICE_UNTIL (lib/policy-notice.js). Update this test either way.";

  it("a new terms version", () => {
    const constants = readFileSync(join(__dirname, "../../backend/app/constants.py"), "utf8");
    // 2026-12v13 (assistant-signups, §12): no notice. Sapir 26/12: no users on
    // the site yet; once it grows, a change like this is announced.
    // 2026-12v14 (customer details for a business's assistant, business terms §3): the same.
    // 2026-12v15 (the operator's name): the same.
    // 2026-12v16 (§11.1 names the review link, as the site already worked): nothing new for anyone, no notice.
    // 2026-12v17 (§10.10-10.11, the block after two no-shows, and §5): the same. It
    // says what the site already does.
    // 2026-12v18 (§11.1 names event and workshop sign-ups, as the site already worked): the same.
    expect(constants.match(/^TERMS_VERSION: str = "(.+)"/m)?.[1], DECIDE).toBe("2026-12v18");
  });

  it("a new company or a new kind of data in the privacy policy", () => {
    const { data, third_parties: companies } = he.privacy.sections;
    expect(Object.keys(companies.items).sort(), DECIDE).toEqual([
      "ai_visibility", "anthropic", "clarity", "cloudflare", "cloudinary", "google", "hibp", "infra",
      "meta", "osm", "posthog", "push", "resend", "sentry", "youtube",
    ]);
    expect(Object.keys(data.items).sort(), DECIDE).toEqual([
      "ai_connect", "business", "business_billing", "cookies", "favorites_share", "identity", "location",
      "messages", "orders", "outreach", "payments", "registrations", "technical", "ugc",
    ]);
  });
});
