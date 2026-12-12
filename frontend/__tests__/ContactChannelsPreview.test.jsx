import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

// MEH-3999 — the owner's «ערוצי קשר» card shows the public contact card as it
// will look, from the UNSAVED form, and names a link back to Mehamakor in the
// website / order-form field before save. Ariel Power kept switching the
// primary channel and saved her own Mehamakor page as her website.

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
}));
// MEH-3326: the card now also reads the brand-post switch on mount.
vi.mock("@/lib/api", () => ({
  default: {
    put: vi.fn(),
    get: vi.fn(() => Promise.resolve({ data: { on: false, source: null, at: null, queued_post: false } })),
  },
}));
vi.mock("@/lib/contact-tracking", () => ({
  trackContactClick: vi.fn(),
  trackPrimaryCtaClick: vi.fn(),
}));
vi.mock("@/components/WhatsThis", () => ({ default: () => null }));
vi.mock("@/components/PhoneVerifyCard", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/dashboard/edit/cards", () => ({ ViewOnPageLink: () => null }));

import { trackPrimaryCtaClick } from "@/lib/contact-tracking";
import { ContactChannelsCard } from "@/app/[locale]/producer/dashboard/edit/cards/ContactChannelsCard";

const SELF = "https://mehamakor.co.il/he/producer/ariel-power";
const WARNING = "dashboard.producer.contact_channels.own_link_warning";

const profile = (extra = {}) => ({
  id: "b5c1f6f0-0000-4000-8000-000000000001",
  name: "אריאל פאוור",
  status: "approved",
  phone: "0533032350",
  instagram: "ariel_power",
  primary_contact_method: "instagram",
  ...extra,
});

const renderCard = (extra) => render(<ContactChannelsCard profile={profile(extra)} onSave={vi.fn()} />);
const preview = () => screen.getByTestId("contact-preview");
const bigButton = () => within(preview()).getByTestId("primary-contact-button");

describe("ContactChannelsCard — live preview (MEH-3999)", () => {
  it("shows the saved primary channel as the big button", () => {
    renderCard();
    expect(bigButton()).toHaveAttribute("data-method", "instagram");
  });

  it("follows an unsaved radio change", () => {
    renderCard();
    fireEvent.click(screen.getByRole("radio", { name: /channel_whatsapp/ }));
    expect(bigButton()).toHaveAttribute("data-method", "whatsapp");
  });

  it("adds a circle as soon as a channel is typed, and drops the one that became primary", () => {
    renderCard();
    expect(within(preview()).queryByTestId("contact-channel-email")).toBeNull();
    fireEvent.change(screen.getByLabelText("contact_fields.field_email"), {
      target: { value: "hi@ariel.co.il" },
    });
    expect(within(preview()).getByTestId("contact-channel-email")).toBeInTheDocument();
    expect(within(preview()).queryByTestId("contact-channel-instagram")).toBeNull();
  });

  it("is a look, not a working button: the preview is inert", () => {
    renderCard();
    expect(bigButton().closest("[inert]")).not.toBeNull();
  });

  it("the big button has no link and counts no click, even where inert is unsupported", () => {
    renderCard();
    expect(bigButton()).not.toHaveAttribute("href");
    expect(bigButton()).toHaveAttribute("aria-disabled", "true");
    expect(bigButton()).not.toHaveAttribute("target");
    fireEvent.click(bigButton());
    expect(trackPrimaryCtaClick).not.toHaveBeenCalled();
  });
});

describe("ContactChannelsCard — link back to Mehamakor (MEH-3999)", () => {
  it.each(["field_website", "field_external_order"])("%s: a Mehamakor link is named under the field", (label) => {
    renderCard();
    expect(screen.queryByText(WARNING)).toBeNull();
    fireEvent.change(screen.getByLabelText(`contact_fields.${label}`), {
      target: { value: SELF },
    });
    expect(screen.getByText(WARNING)).toBeInTheDocument();
  });

  it("an outside website shows no warning", () => {
    renderCard();
    fireEvent.change(screen.getByLabelText("contact_fields.field_website"), {
      target: { value: "https://ariel-power.co.il" },
    });
    expect(screen.queryByText(WARNING)).toBeNull();
  });
});
