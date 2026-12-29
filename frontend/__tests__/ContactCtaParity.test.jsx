import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, within } from "@testing-library/react";

import { buttonLook } from "@/components/ui/button-look";
import PrimaryContactButton from "@/components/PrimaryContactButton";
import StickyContactBar from "@/app/[locale]/producer/[id]/components/StickyContactBar";

// MEH-2813: the button in the contact card and the one in the sticky bar are the
// same button on the same page, and drifted apart once. Sapir, 28/12/2026: one
// calm light green for every channel; the full green is only «להזמנה».

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/lib/contact-tracking", () => ({
  pingWhatsAppBeacon: vi.fn(),
  markWhatsAppClickedLocal: vi.fn(),
}));

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

const base = {
  id: 7,
  name: "חוות השקמה",
  phone: "0501234567",
  website: "https://havat.example",
  contact_email: "hello@havat.example",
  instagram: "havat",
  facebook: "https://facebook.com/havat",
  external_order_form: "https://order.example",
  reservation_url: "https://ontopo.com/havat",
  reviews_count: 0,
};

function renderBoth(method) {
  const producer = { ...base, primary_contact_method: method };
  const inline = render(<PrimaryContactButton producer={producer} />);
  const inlineBtn = within(inline.container).getByTestId("primary-contact-button");
  const sticky = render(<StickyContactBar producer={producer} isVacation={false} isBarVisible />);
  const stickyBtn = within(sticky.container).getByTestId("sticky-primary-cta");
  return { inlineBtn, stickyBtn };
}

const METHODS = ["whatsapp", "phone", "website", "email", "instagram", "facebook", "external_order", "reservation"];

describe("primary contact CTA: one look, on both surfaces and for every channel", () => {
  it.each(METHODS)("%s", (method) => {
    const { inlineBtn, stickyBtn } = renderBoth(method);
    for (const btn of [inlineBtn, stickyBtn]) {
      expect(btn.className).toContain(buttonLook("contact", "lg"));
      expect(btn.className).not.toMatch(/btn-whatsapp|bg-action-primary/);
      expect(btn.querySelector("svg")).not.toBeNull();
    }
  });

  it("the look is opaque: on a phone it floats over photos", () => {
    expect(buttonLook("contact")).not.toMatch(/bg-primary\/\d/);
  });
});
