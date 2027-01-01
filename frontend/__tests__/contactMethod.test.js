import { describe, it, expect, vi } from "vitest";

// Mock the utils normalizePhone used by contact-method.
// MEH-729: keep the real getWhatsAppHref (contact-method imports it too) via
// importOriginal — the prior mock dropped it, breaking the whatsapp href test.
vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal()),
  normalizePhone: (p) => (p ? p.replace(/^0/, "972").replace(/\D/g, "") : ""),
}));

import {
  CONTACT_METHODS,
  contactHref,
  getPrimaryMethod,
  getPrimaryContactHref,
  getPrimaryContactLabel,
  isPrimaryExternal,
} from "@/lib/contact-method";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

const base = {
  name: "חוות השקמה",
  phone: "0501234567",
  website: "havat-hashikma.co.il",
  contact_email: "hello@havat-hashikma.co.il",
};

describe("CONTACT_METHODS", () => {
  it("exposes the eight supported methods", () => {
    // MEH-296: instagram/facebook/external_order added to the original four.
    // MEH-4564: the table-booking link.
    expect(CONTACT_METHODS.map((m) => m.key).sort()).toEqual([
      "email",
      "external_order",
      "facebook",
      "instagram",
      "phone",
      "reservation",
      "website",
      "whatsapp",
    ]);
  });
});

describe("getPrimaryMethod", () => {
  it("defaults to whatsapp when missing or unknown", () => {
    expect(getPrimaryMethod({})).toBe("whatsapp");
    expect(getPrimaryMethod({ primary_contact_method: "" })).toBe("whatsapp");
    expect(getPrimaryMethod({ primary_contact_method: "bogus" })).toBe("whatsapp");
  });

  it("returns the selected method", () => {
    expect(getPrimaryMethod({ primary_contact_method: "phone" })).toBe("phone");
    expect(getPrimaryMethod({ primary_contact_method: "website" })).toBe("website");
    expect(getPrimaryMethod({ primary_contact_method: "email" })).toBe("email");
  });
});

describe("getPrimaryContactHref", () => {
  it("returns null for null/undefined producer", () => {
    expect(getPrimaryContactHref(null)).toBe(null);
    expect(getPrimaryContactHref(undefined)).toBe(null);
  });

  it("whatsapp: builds wa.me with the caller's prefilled message", () => {
    const href = getPrimaryContactHref(
      { ...base, primary_contact_method: "whatsapp" },
      "שלום — בדיקה",
    );
    expect(href).toContain("https://wa.me/972501234567");
    expect(href).toContain(`text=${encodeURIComponent("שלום — בדיקה")}`);
  });

  // MEH-2836: «null» now means NO contact detail at all — a declared method
  // missing its field falls back to the next method that has data.
  it("whatsapp: null when no phone and no other contact detail", () => {
    expect(
      getPrimaryContactHref({ ...base, phone: null, website: "", contact_email: null, instagram: null, facebook: null, external_order_form: null, primary_contact_method: "whatsapp" }),
    ).toBe(null);
  });
  it("whatsapp declared, no phone, a website → falls back to the website (MEH-2836)", () => {
    expect(
      getPrimaryContactHref({ ...base, phone: null, contact_email: null, primary_contact_method: "whatsapp" }),
    ).toBe("https://havat-hashikma.co.il");
  });

  it("phone: builds tel:", () => {
    expect(
      getPrimaryContactHref({ ...base, primary_contact_method: "phone" }),
    ).toBe("tel:0501234567");
  });

  it("phone: null when no contact detail at all", () => {
    expect(
      getPrimaryContactHref({ ...base, phone: "", website: "", contact_email: null, instagram: null, facebook: null, external_order_form: null, primary_contact_method: "phone" }),
    ).toBe(null);
  });

  it("website: returns URL as-is when it has a protocol", () => {
    expect(
      getPrimaryContactHref({
        ...base,
        website: "https://example.com",
        primary_contact_method: "website",
      }),
    ).toBe("https://example.com");
  });

  it("website: prepends https:// when missing", () => {
    expect(
      getPrimaryContactHref({ ...base, primary_contact_method: "website" }),
    ).toBe("https://havat-hashikma.co.il");
  });

  it("website: null when no contact detail at all", () => {
    expect(
      getPrimaryContactHref({ ...base, phone: null, website: "", contact_email: null, instagram: null, facebook: null, external_order_form: null, primary_contact_method: "website" }),
    ).toBe(null);
  });

  it("email: builds mailto:", () => {
    expect(
      getPrimaryContactHref({ ...base, primary_contact_method: "email" }),
    ).toBe("mailto:hello@havat-hashikma.co.il");
  });

  it("email: null when no contact detail at all", () => {
    expect(
      getPrimaryContactHref({ ...base, phone: null, website: "", contact_email: null, instagram: null, facebook: null, external_order_form: null, primary_contact_method: "email" }),
    ).toBe(null);
  });
});

// MEH-2753: the label is `contact_cta.<method>` in messages; these run the
// real ICU translator over the shipped he.json / en.json.
const tHe = createTranslator({ locale: "he", messages: he });
const tEn = createTranslator({ locale: "en", messages: en });

describe("getPrimaryContactLabel", () => {
  it("returns the Hebrew label for each method", () => {
    expect(getPrimaryContactLabel({ primary_contact_method: "whatsapp" }, tHe)).toBe(
      "שליחת הודעה בוואטסאפ",
    );
    expect(getPrimaryContactLabel({ primary_contact_method: "phone" }, tHe)).toBe(
      "התקשרו",
    );
    // MEH-3640: both links leave the site, and the label says so.
    expect(getPrimaryContactLabel({ primary_contact_method: "website" }, tHe)).toBe(
      "לאתר של בית העסק",
    );
    // MEH-4147 (Sapir 02/12): «באתר של העסק» only when the form is on the
    // business's website; a form elsewhere is «בטופס העסק».
    expect(
      getPrimaryContactLabel(
        { primary_contact_method: "external_order", website: "https://a.co.il", external_order_form: "https://a.co.il/shop" },
        tHe,
      ),
    ).toBe("להזמנה באתר של בית העסק");
    expect(
      getPrimaryContactLabel(
        { primary_contact_method: "external_order", website: "https://a.co.il", external_order_form: "https://mypips.app/a" },
        tHe,
      ),
    ).toBe("להזמנה בטופס של בית העסק");
    expect(getPrimaryContactLabel({ primary_contact_method: "external_order", external_order_form: "forms.gle/x" }, tHe)).toBe(
      "להזמנה בטופס של בית העסק",
    );
    expect(getPrimaryContactLabel({ primary_contact_method: "email" }, tHe)).toBe(
      "שליחת מייל",
    );
  });

  it("falls back for unknown method", () => {
    expect(getPrimaryContactLabel({}, tHe)).toBe("שליחת הודעה בוואטסאפ"); // default → whatsapp
  });

  it("has a he AND en label for every method, and the en one is English", () => {
    for (const { key } of CONTACT_METHODS) {
      const producer = { primary_contact_method: key };
      expect(getPrimaryContactLabel(producer, tHe), key).toMatch(/[\u0590-\u05FF]/);
      const enLabel = getPrimaryContactLabel(producer, tEn);
      expect(enLabel, key).toBeTruthy();
      expect(enLabel, key).not.toMatch(/[\u0590-\u05FF]/);
    }
  });

  it("the WhatsApp greeting carries the business name in both locales", () => {
    expect(tHe("contact_cta.wa_greeting", { name: "חוות השקמה" })).toBe("היי חוות השקמה, הגעתי דרך מהמקור");
    expect(tEn("contact_cta.wa_greeting", { name: "Shikma Farm" })).toBe("Hi Shikma Farm, I found you on Mehamakor");
  });
});

describe("isPrimaryExternal", () => {
  it("only website opens in a new tab", () => {
    expect(isPrimaryExternal({ primary_contact_method: "website" })).toBe(true);
    expect(isPrimaryExternal({ primary_contact_method: "whatsapp" })).toBe(false);
    expect(isPrimaryExternal({ primary_contact_method: "phone" })).toBe(false);
    expect(isPrimaryExternal({ primary_contact_method: "email" })).toBe(false);
  });
});

// MEH-4147 (Sapir 02/12, ארץ גשור): an order form on the business's own website
// is the same place as «אתר» — one entry on the page, and the button's globe.
import { duplicatesPrimary, orderFormOnWebsite, urlHost } from "@/lib/contact-method";
import { getCtaVariant } from "@/components/ContactCtaVariants";

describe("MEH-4147 order form on the business website", () => {
  const geshur = {
    primary_contact_method: "external_order",
    website: "www.Eretz-Geshur.co.il",
    external_order_form: "https://eretz-geshur.co.il/shop/order",
  };

  it("urlHost drops scheme, www and path, lower-cases", () => {
    expect(urlHost("https://www.Site.co.il/a?b")).toBe("site.co.il");
    expect(urlHost("")).toBeNull();
  });

  it("same host → the website circle duplicates the order-form button", () => {
    expect(orderFormOnWebsite(geshur)).toBe(true);
    expect(duplicatesPrimary("website", geshur)).toBe(true);
    expect(duplicatesPrimary("instagram", geshur)).toBe(false);
  });

  it("website button + order form on that site → the form circle duplicates it", () => {
    expect(duplicatesPrimary("external_order", { ...geshur, primary_contact_method: "website" })).toBe(true);
  });

  it("an order form on another host (forms.gle) is its own place", () => {
    const other = { ...geshur, external_order_form: "forms.gle/abc" };
    expect(orderFormOnWebsite(other)).toBe(false);
    expect(duplicatesPrimary("website", other)).toBe(false);
  });

  it("the order-form button wears the globe only when the form is on the website", () => {
    expect(getCtaVariant("external_order", geshur).Icon).toBe(getCtaVariant("website").Icon);
    const other = { ...geshur, external_order_form: "forms.gle/abc" };
    expect(getCtaVariant("external_order", other).Icon).toBe(getCtaVariant("external_order").Icon);
    expect(getCtaVariant("external_order").Icon).not.toBe(getCtaVariant("website").Icon);
  });
});

// MEH-4147: a website / order form pointing back at Mehamakor is a loop. MEH-3999
// refuses a new one on save; a stored one (Ariel Power on prod, 02/12) is
// dropped at the one href owner, so no surface can render it.
describe("MEH-4147 a link back to Mehamakor is never a contact channel", () => {
  const own = {
    phone: "0501234567",
    primary_contact_method: "website",
    website: "https://mehamakor.co.il/he/ariel-power",
    external_order_form: "staging.mehamakor.online/he/x",
  };
  it("website and order form on a Mehamakor host → no href", () => {
    expect(contactHref("website", own)).toBeNull();
    expect(contactHref("external_order", own)).toBeNull();
  });
  it("a website-primary business whose website is its Mehamakor page falls back", () => {
    expect(getPrimaryMethod(own)).toBe("whatsapp");
  });
  it("an outside site is kept", () => {
    expect(contactHref("website", { website: "magbena.co.il" })).toBe("https://magbena.co.il");
    expect(contactHref("external_order", { external_order_form: "https://mypips.app/x" })).toBe("https://mypips.app/x");
  });
});

// MEH-4564: the table-booking link is a contact channel like the order form.
describe("reservation (MEH-4564)", () => {
  const BOOKING = "https://ontopo.com/he/il/page/123";
  it("builds an https href from the booking link, and none without one", () => {
    expect(contactHref("reservation", { reservation_url: BOOKING })).toBe(BOOKING);
    expect(contactHref("reservation", { reservation_url: "tabitisrael.co.il/x" })).toBe("https://tabitisrael.co.il/x");
    expect(contactHref("reservation", {})).toBeNull();
  });
  it("drops a booking link that points back at Mehamakor", () => {
    expect(contactHref("reservation", { reservation_url: "https://mehamakor.co.il/he/x" })).toBeNull();
  });
  it("the main button reads «להזמנת מקום» when the booking link is the chosen channel", () => {
    const p = { primary_contact_method: "reservation", reservation_url: BOOKING };
    expect(getPrimaryContactLabel(p, tHe)).toBe("להזמנת מקום");
  });
  it("a declared booking button with no link falls back to the WhatsApp number", () => {
    const p = { primary_contact_method: "reservation", phone: "0521234567" };
    expect(getPrimaryContactLabel(p, tHe)).toBe(getPrimaryContactLabel({ primary_contact_method: "whatsapp", phone: "0521234567" }, tHe));
  });
});
