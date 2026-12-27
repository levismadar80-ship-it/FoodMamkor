import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { trackPrimaryCtaClick } from "@/lib/contact-tracking";
import PrimaryContactButton from "@/components/PrimaryContactButton";

// MEH-729: keep the real getWhatsAppHref (PrimaryContactButton uses it) via
// importOriginal — the prior mock dropped it.
vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  normalizePhone: (p) => (p ? p.replace(/^0/, "972").replace(/\D/g, "") : ""),
}));

// MEH-2753: label + WhatsApp prefill read `contact_cta.*` — run the real ICU
// translator over the shipped he.json, not a copy of the strings.
vi.mock("next-intl", async (importOriginal) => {
  const orig = await importOriginal();
  const he = (await import("../messages/he.json")).default;
  const t = orig.createTranslator({ locale: "he", messages: he });
  return { ...orig, useTranslations: () => t };
});

// MEH-2999: the button records its own click — every mount site gets it.
vi.mock("@/lib/contact-tracking", () => ({ trackPrimaryCtaClick: vi.fn() }));

vi.mock("@phosphor-icons/react", () => ({
  WhatsappLogo: (props) => <span data-testid="icon-whatsapp" {...props} />,
  Phone: (props) => <span data-testid="icon-phone" {...props} />,
  Globe: (props) => <span data-testid="icon-globe" {...props} />,
  EnvelopeSimple: (props) => <span data-testid="icon-envelope" {...props} />,
  // MEH-296: new primary-channel icons.
  InstagramLogo: (props) => <span data-testid="icon-instagram" {...props} />,
  FacebookLogo: (props) => <span data-testid="icon-facebook" {...props} />,
  Receipt: (props) => <span data-testid="icon-receipt" {...props} />,
  CalendarCheck: (props) => <span data-testid="icon-calendar-check" {...props} />,
}));

const base = {
  name: "חוות השקמה",
  phone: "0501234567",
  website: "havat-hashikma.co.il",
  contact_email: "hello@havat-hashikma.co.il",
};

describe("PrimaryContactButton", () => {
  it("whatsapp variant — green button with WhatsApp icon", () => {
    render(
      <PrimaryContactButton
        producer={{ ...base, primary_contact_method: "whatsapp" }}
      />,
    );
    const btn = screen.getByTestId("primary-contact-button");
    expect(btn).toHaveAttribute("data-method", "whatsapp");
    expect(btn.getAttribute("href")).toContain("wa.me/");
    // MEH-2753: the prefill is the translated greeting, with the business name.
    expect(decodeURIComponent(btn.getAttribute("href"))).toContain("text=היי חוות השקמה, הגעתי דרך מהמקור");
    expect(screen.getByText("שליחת הודעה בוואטסאפ")).toBeInTheDocument();
    expect(screen.getByTestId("icon-whatsapp")).toBeInTheDocument();
  });

  it("phone variant — tel: href", () => {
    render(
      <PrimaryContactButton producer={{ ...base, primary_contact_method: "phone" }} />,
    );
    const btn = screen.getByTestId("primary-contact-button");
    expect(btn).toHaveAttribute("href", "tel:0501234567");
    expect(screen.getByText("התקשרו")).toBeInTheDocument();
  });

  it("website variant — opens in a new tab with rel=noopener", () => {
    render(
      <PrimaryContactButton
        producer={{ ...base, primary_contact_method: "website" }}
      />,
    );
    const btn = screen.getByTestId("primary-contact-button");
    expect(btn).toHaveAttribute("target", "_blank");
    expect(btn.getAttribute("rel")).toContain("noopener");
    expect(screen.getByText("לאתר של בית העסק")).toBeInTheDocument();
  });

  it("email variant — mailto: href", () => {
    render(
      <PrimaryContactButton
        producer={{ ...base, primary_contact_method: "email" }}
      />,
    );
    const btn = screen.getByTestId("primary-contact-button");
    expect(btn).toHaveAttribute("href", "mailto:hello@havat-hashikma.co.il");
    expect(screen.getByText("שליחת מייל")).toBeInTheDocument();
  });

  // MEH-2836: renders nothing only when there is NO contact detail at all;
  // a declared method missing its field falls back (see contactMethod tests).
  it("returns null when there is no contact detail at all", () => {
    const { container } = render(
      <PrimaryContactButton
        producer={{ ...base, phone: null, website: "", contact_email: null, primary_contact_method: "whatsapp" }}
      />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("returns null when producer is null", () => {
    const { container } = render(<PrimaryContactButton producer={null} />);
    expect(container.innerHTML).toBe("");
  });

  // MEH-2999: the recipe page mounted this button with no onClick and recorded
  // nothing; a non-WhatsApp primary unlocked no review. The button now tracks
  // itself, for every channel, and still calls the caller's onClick.
  it.each(["whatsapp", "phone", "facebook", "external_order"])(
    "%s: a click records the channel and still runs the caller's onClick",
    (method) => {
      trackPrimaryCtaClick.mockClear();
      const onClick = vi.fn();
      render(
        <PrimaryContactButton
          producer={{
            ...base,
            id: "p-9",
            facebook: "https://facebook.com/x",
            external_order_form: "https://order.example.com",
            primary_contact_method: method,
          }}
          onClick={onClick}
        />,
      );
      fireEvent.click(screen.getByTestId("primary-contact-button"));
      expect(trackPrimaryCtaClick).toHaveBeenCalledWith("p-9", method);
      expect(onClick).toHaveBeenCalledTimes(1);
    },
  );
});
