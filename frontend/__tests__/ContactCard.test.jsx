import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";


// MEH-1146 chunk A — the editorial contact card: exactly one primary CTA,
// ready-made question links that lead with the dynamic city delivery question
// (fix 11), and a quiet secondary-channel icon row that excludes the primary
// method. MEH-1334 chunk 1: the status line moved to the header meta line and
// the tertiary follow/share row moved to the header quiet-actions row — this
// suite now guards their ABSENCE here (one home per element).

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key, vars) => {
    const full = ns ? `${ns}.${key}` : key;
    const map = {
      "producer.detail.contact_card.status_open": "פתוח להזמנות",
      "producer.detail.contact_card.aria.whatsapp": "וואטסאפ",
      "producer.detail.contact_card.aria.phone": "התקשרו",
      "producer.detail.contact_card.aria.instagram": "אינסטגרם",
      "producer.detail.contact_card.aria.website": "אתר",
      "producer.detail.contact_card.aria.email": "מייל",
      "producer.detail.contact_card.aria.facebook": "פייסבוק",
      "producer.detail.contact_card.aria.external_order": "טופס הזמנות",
      "producer.detail.contact_card.aria.whatsapp_channel": "ערוץ וואטסאפ",
      "producer.detail.contact_card.aria.whatsapp_group_chat": "קבוצת וואטסאפ",
      "whatsapp.question_chips.ask_us": "שאלו אותנו",
      "whatsapp.question_chips.delivery_to_my_area": "אפשר משלוח לאזור שלי?",
      // MEH-1233 B2: ל attaches directly to the city, no maqaf ("לזכרון", not "ל-זכרון").
      "whatsapp.question_chips.delivery_to_city": `אפשר משלוח ל${vars?.city ?? ""}?`,
      "whatsapp.question_chips.greeting_template": `שלום ${vars?.name ?? ""}, ${vars?.q ?? ""}`,
    };
    return map[full] ?? full;
  },
}));

// Keep the real getWhatsAppHref (PrimaryContactButton + WhatsAppQuestionChips
// use it) and force a deterministic normalizePhone.
vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  normalizePhone: (p) => (p ? p.replace(/^0/, "972").replace(/\D/g, "") : ""),
}));

vi.mock("@/lib/contact-tracking", () => ({
  markWhatsAppClickedLocal: vi.fn(),
  pingWhatsAppBeacon: vi.fn(),
  trackContactClick: vi.fn(),
  trackPrimaryCtaClick: vi.fn(),
}));

// Phosphor icons → inert spans (aria-label lives on the anchor, not the icon).
vi.mock("@phosphor-icons/react", () => {
  const Stub = () => <span />;
  return {
    DotsThree: Stub, CaretUp: Stub, // design pass 09/12: the «עוד» circle
    EnvelopeSimple: Stub,
    FacebookLogo: Stub,
    TiktokLogo: Stub,
    Globe: Stub,
    InstagramLogo: Stub,
    Phone: Stub,
    Receipt: Stub,
    CalendarCheck: Stub,
    WhatsappLogo: Stub,
    Megaphone: Stub, // MEH-3585: the WhatsApp channel / group icons (module-scope in CHANNELS)
    UsersThree: Stub,
    // MEH-1168 P1 / MEH-1302: stubs from when WhatsAppQuestionChips was a
    // child of the card (it left in MEH-3460); harmless, kept for any reuse.
    ChatCircle: Stub,
    // MEH-1302: the same child now renders answer-first disclosures with a
    // CaretDown toggle — stub it too or the real child errors on an undefined
    // element type.
    CaretDown: Stub,
  };
});

import ContactCard from "@/app/[locale]/producer/[id]/components/ContactCard";
// MEH-1426: the mocked helpers, imported to assert the primary-CTA gating.
import { trackContactClick, trackPrimaryCtaClick } from "@/lib/contact-tracking";

const base = {
  id: 7,
  name: "חוות השקמה",
  city: "זכרון יעקב",
  phone: "0501234567",
  instagram: "@shikma",
  website: "havat-hashikma.co.il",
  contact_email: "hi@shikma.co.il",
  primary_contact_method: "whatsapp",
};

// Opens «עוד» when the card collapsed its channels (design pass 09/12), so
// a test about one channel sees every channel the card offers.
const openAllChannels = () => {
  const more = screen.queryByTestId("contact-channels-more");
  if (more) fireEvent.click(more);
};
const render1 = (extra = {}) => {
  const r = render(<ContactCard producer={{ ...base, ...extra }} isVacation={false} />);
  openAllChannels();
  return r;
};

describe("ContactCard (MEH-1146 chunk A · MEH-1334 chunk 1)", () => {
  it("renders exactly one primary CTA", () => {
    render1();
    expect(screen.getAllByTestId("primary-contact-button")).toHaveLength(1);
  });

  // MEH-1334: the status line's ONE home is the header meta line — the card
  // must not render it in any availability state (one green per page).
  it("does not render the status line (moved to the header, MEH-1334)", () => {
    const { unmount } = render1();
    expect(screen.queryByText("פתוח להזמנות")).not.toBeInTheDocument();
    unmount();
    render1({ availability_state: "full_this_week" });
    expect(screen.queryByText("פתוח להזמנות")).not.toBeInTheDocument();
  });

  // MEH-3460 (Sapir 20/11): «שאלות נפוצות» left the card for its own page
  // section (ProducerSections). The card keeps the button and the icons.
  it("does not render the ready-made questions any more", () => {
    render1({ custom_questions: ["ש1", "ש2"], payment_info: { methods: ["bit"], timing: null, note: null } });
    // control: the card itself rendered
    expect(screen.getAllByTestId("primary-contact-button")).toHaveLength(1);
    expect(screen.queryByTestId("question-chips")).not.toBeInTheDocument();
    expect(screen.queryByTestId("question-link")).not.toBeInTheDocument();
  });

  it("quiet icon row includes secondary channels but excludes the primary method", () => {
    // primary = whatsapp → phone/instagram/website/email icons all present
    render1();
    expect(screen.getByLabelText("התקשרו")).toBeInTheDocument();
    expect(screen.getByLabelText("אינסטגרם")).toBeInTheDocument();
    expect(screen.getByLabelText("אתר")).toBeInTheDocument();
    expect(screen.getByLabelText("מייל")).toBeInTheDocument();
  });

  it("excludes the primary-method channel from the icon row (website primary)", () => {
    render1({ primary_contact_method: "website" });
    // website is now the CTA → its icon must not duplicate in the row
    expect(screen.queryByLabelText("אתר")).not.toBeInTheDocument();
    // but phone/instagram/email remain
    expect(screen.getByLabelText("התקשרו")).toBeInTheDocument();
  });

  // MEH-4147 (Sapir 02/12): WhatsApp lived only in the big button, so moving
  // the button to the website made WhatsApp vanish from the page (מגבנא).
  it("keeps WhatsApp as a row channel when the main button is the website", () => {
    render1({ primary_contact_method: "website" });
    const wa = screen.getByTestId("contact-channel-whatsapp");
    expect(wa).toHaveAttribute("aria-label", "וואטסאפ");
    expect(wa.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/972501234567/);
  });

  it("keeps WhatsApp as a row channel when the main button is the phone", () => {
    render1({ primary_contact_method: "phone" });
    expect(screen.getByTestId("contact-channel-whatsapp")).toBeInTheDocument();
  });

  // MEH-4147 review: /contact-click 422s "whatsapp" (its own beacon endpoint),
  // so the circle must route like the WhatsApp button.
  it("a WhatsApp circle click goes to the WhatsApp tracker, not contact-click", () => {
    trackPrimaryCtaClick.mockClear();
    trackContactClick.mockClear();
    render1({ primary_contact_method: "website" });
    fireEvent.click(screen.getByTestId("contact-channel-whatsapp"));
    expect(trackPrimaryCtaClick).toHaveBeenCalledWith(7, "whatsapp");
    expect(trackContactClick).not.toHaveBeenCalled();
  });

  // MEH-4147 (ארץ גשור): order-form button on the business's own site → no
  // second «אתר» circle; an order form elsewhere keeps the circle.
  it("drops the «אתר» circle when the order-form button is on the same website", () => {
    render1({ primary_contact_method: "external_order", website: "shikma.co.il", external_order_form: "https://www.shikma.co.il/order" });
    expect(screen.getByTestId("contact-channel-instagram")).toBeInTheDocument(); // control
    expect(screen.queryByTestId("contact-channel-website")).not.toBeInTheDocument();
  });

  it("keeps the «אתר» circle when the order form is on another host", () => {
    render1({ primary_contact_method: "external_order", website: "shikma.co.il", external_order_form: "forms.gle/abc" });
    expect(screen.getByTestId("contact-channel-website")).toBeInTheDocument();
  });

  it("shows no WhatsApp circle when WhatsApp is the main button (no duplicate)", () => {
    render1();
    // control: the row itself rendered
    expect(screen.getByTestId("contact-channel-phone")).toBeInTheDocument();
    expect(screen.queryByTestId("contact-channel-whatsapp")).not.toBeInTheDocument();
  });

  it("shows no WhatsApp circle without a phone number", () => {
    render1({ primary_contact_method: "website", phone: "" });
    // control: other channels still render
    expect(screen.getByTestId("contact-channel-instagram")).toBeInTheDocument();
    expect(screen.queryByTestId("contact-channel-whatsapp")).not.toBeInTheDocument();
  });

  // MEH-1334: follow + share moved to the header quiet-actions row — the card
  // must not mount them anymore (one home per action).
  it("does not render follow/share in the card (moved to the header, MEH-1334)", () => {
    render1();
    expect(screen.queryByTestId("follow-button")).not.toBeInTheDocument();
    expect(screen.queryByTestId("share-button")).not.toBeInTheDocument();
  });

  // MEH-1334 chunk 2: desktop phone tap reveals the number inline, no dial.
  it("reveals the phone number inline on desktop instead of dialing", () => {
    const prev = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: true, // desktop (min-width: 1024px)
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    try {
      render1();
      expect(screen.queryByTestId("revealed-phone")).not.toBeInTheDocument();
      fireEvent.click(screen.getByLabelText("התקשרו"));
      const revealed = screen.getByTestId("revealed-phone");
      expect(revealed).toHaveAttribute("href", "tel:0501234567");
      // MEH-1583: dir="ltr" moved off the row onto the number span — on the
      // row it dragged the phone icon to the visual end in RTL. The digits are
      // still direction-locked, one level down.
      expect(revealed.querySelector("span[dir='ltr']")).toHaveTextContent("0501234567");
    } finally {
      window.matchMedia = prev;
    }
  });

  // MEH-1426: the WhatsApp-gate invariant — a WhatsApp primary CTA attributes
  // AND unlocks; a non-WhatsApp primary does neither (previously it unlocked
  // unconditionally, letting a phone/website primary open the review form on a
  // click that never created an attributed WA row).
  // MEH-2999: the primary button records its own click, every channel
  // (PrimaryContactButton → trackPrimaryCtaClick). The old "non-WhatsApp fires
  // NEITHER" case encoded the bug: a website/phone customer could never review.
  it.each(["whatsapp", "website"])("%s primary CTA records the click on that channel", (method) => {
    trackPrimaryCtaClick.mockClear();
    render1({ primary_contact_method: method });
    fireEvent.click(screen.getByTestId("primary-contact-button"));
    expect(trackPrimaryCtaClick).toHaveBeenCalledTimes(1);
    expect(trackPrimaryCtaClick).toHaveBeenCalledWith(base.id, method);
  });
});

// Design pass 09/12: past one row of four, the card shows three channels and
// a fourth «עוד» circle that opens the rest in place.
describe("ContactCard — «עוד» past four channels", () => {
  const circles = () => screen.queryAllByTestId(/^contact-channel-/);
  const raw = (extra = {}) =>
    render(<ContactCard producer={{ ...base, ...extra }} isVacation={false} />);

  it("no channel: no row, no «עוד»", () => {
    raw({ instagram: null, website: null, contact_email: null });
    expect(circles()).toHaveLength(0);
    expect(screen.queryByTestId("contact-channels-more")).not.toBeInTheDocument();
  });

  it("many channels, closed: the first three in CHANNELS order, then «עוד» by its name", () => {
    raw({ facebook: "facebook.com/shikma", external_order_form: "forms.gle/abc" });
    expect(circles().map((el) => el.dataset.testid)).toEqual([
      "contact-channel-phone",
      "contact-channel-instagram",
      "contact-channel-website",
    ]);
    expect(screen.getByRole("button", { name: "producer.detail.contact_card.more_aria" })).toBeInTheDocument();
  });

  it("one channel: the single row, no «עוד»", () => {
    raw({ instagram: null, website: null, contact_email: null, phone: "0501234567", primary_contact_method: "phone" });
    expect(screen.queryByTestId("contact-channels-more")).not.toBeInTheDocument();
  });

  it("four channels: all four circles, no «עוד»", () => {
    raw(); // phone, instagram, website, email (WhatsApp is the button)
    expect(circles()).toHaveLength(4);
    expect(screen.queryByTestId("contact-channels-more")).not.toBeInTheDocument();
  });

  it("keeps a single toggle that opens, collapses and reopens the extra channels", () => {
    raw({ facebook: "facebook.com/shikma" });
    expect(circles().map((el) => el.dataset.testid)).toEqual([
      "contact-channel-phone",
      "contact-channel-instagram",
      "contact-channel-website",
    ]);
    const more = screen.getByTestId("contact-channels-more");
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(circles()).toHaveLength(5);
    expect(screen.getByTestId("contact-channel-facebook")).toBeInTheDocument();
    expect(screen.getByTestId("contact-channels-more")).toBe(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(more).toHaveAccessibleName("producer.detail.contact_card.less_aria");
    const extra = screen.getByTestId("contact-channels-extra");
    expect(more).toHaveAttribute("aria-controls", extra.id);
    expect(within(extra).getByTestId("contact-channel-facebook")).toBeInTheDocument();
    more.focus();
    fireEvent.click(more);
    expect(circles()).toHaveLength(3);
    expect(screen.queryByTestId("contact-channel-facebook")).not.toBeInTheDocument();
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(more).toHaveFocus();
    fireEvent.click(more);
    expect(circles()).toHaveLength(5);
  });
});
