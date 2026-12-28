/**
 * MEH-4605 — one surprise bag's page (/rescue/[offerId]) names its OWN URL as
 * canonical. Before, its metadata had no alternates, so it inherited the
 * layout's — the home page — and every bag told Google it was a copy of /.
 * Like the other Hebrew-content detail pages (MEH-3638): canonical only, no
 * hreflang pair; and the page stays noindex, follow (a bag lives one day).
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key) => key,
  setRequestLocale: () => {},
}));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig()),
  SITE_URL: "https://mehamakor.co.il",
  API_URL: "https://api.example.test",
}));
// The page's client UI is irrelevant to metadata.
vi.mock("@/app/[locale]/rescue/[offerId]/RescueOfferPage", () => ({ default: () => null }));

import { generateMetadata } from "@/app/[locale]/rescue/[offerId]/page";

const meta = (locale, offerId = "42") => generateMetadata({ params: Promise.resolve({ locale, offerId }) });

describe("/rescue/[offerId] metadata", () => {
  it("he → canonical is the bag's own URL, not the home page", async () => {
    const m = await meta("he");
    expect(m.alternates?.canonical).toBe("https://mehamakor.co.il/rescue/42");
  });

  it("en → canonical is the /en URL of the same bag", async () => {
    const m = await meta("en", "abc-7");
    expect(m.alternates?.canonical).toBe("https://mehamakor.co.il/en/rescue/abc-7");
  });

  it("no hreflang pair (the bag's text is Hebrew only, MEH-3638)", async () => {
    const m = await meta("he");
    expect(m.alternates?.languages).toBeUndefined();
  });

  it("stays noindex, follow in both locales", async () => {
    for (const locale of ["he", "en"]) {
      expect((await meta(locale)).robots).toEqual({ index: false, follow: true });
    }
  });
});
