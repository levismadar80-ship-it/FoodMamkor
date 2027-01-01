/**
 * MEH-3326 — consent to a post about the business on Mehamakor's Instagram
 * and Facebook: the optional box (register, claim), the owner's switch
 * (dashboard) and the admin's WhatsApp switch. Copy is Sapir's approved text
 * (15/11 box, 09/12 helper line); the tests pin it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import SocialConsentCheckbox from "@/components/SocialConsentCheckbox";
import SocialConsentToggle from "@/components/SocialConsentToggle";
import AdminSocialConsentToggle from "@/components/admin/AdminSocialConsentToggle";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn() } }));

const BOX = "אפשר לפרסם את בית העסק שלי באינסטגרם ובפייסבוק של מהמקור, עם תיוג שלי";
const HELPER =
  "נשתמש בתמונות מהחנות שלכם רק כדי לפרסם את בית העסק שלכם. בסימון אתם מאשרים שהתמונות הן שלכם, או שמותר לכם לפרסם אותן. אפשר לבטל בכל רגע בעריכת החנות.";
const TOGGLE = "פרסום באינסטגרם של מהמקור";

function wrap(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("SocialConsentCheckbox", () => {
  it("shows the approved box and helper, unticked and not required", () => {
    wrap(<SocialConsentCheckbox checked={false} onChange={() => {}} />);
    const box = screen.getByTestId("social-consent-checkbox");
    expect(box).not.toBeChecked();
    expect(box).not.toBeRequired();
    expect(screen.getByRole("checkbox", { name: BOX })).toBe(box);
    expect(screen.getByText(HELPER)).toBeInTheDocument();
    expect(box.getAttribute("aria-describedby")).toBe("social-consent-checkbox-helper");
  });

  it("reports a tick as true and an untick as false", () => {
    const onChange = vi.fn();
    const { rerender } = wrap(<SocialConsentCheckbox checked={false} onChange={onChange} />);
    fireEvent.click(screen.getByTestId("social-consent-checkbox"));
    expect(onChange).toHaveBeenLastCalledWith(true);
    rerender(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <SocialConsentCheckbox checked onChange={onChange} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("social-consent-checkbox"));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });
});

describe("SocialConsentToggle (dashboard)", () => {
  it("holds its row while loading, then shows the saved state", async () => {
    let resolve;
    api.get.mockReturnValue(new Promise((r) => (resolve = r)));
    wrap(<SocialConsentToggle />);
    // jsdom cannot measure height; the class is what reserves the 44px row.
    expect(screen.getByTestId("social-consent-toggle-row")).toHaveClass("min-h-11");
    expect(screen.queryByRole("switch")).toBeNull();
    resolve({ data: { on: true, source: "claim", at: "2026-12-09T10:00:00Z", queued_post: false } });
    const sw = await screen.findByRole("switch", { name: TOGGLE });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(api.get).toHaveBeenCalledWith("/producers/me/social-consent");
  });

  it("turning it off sends { on: false } and shows the server's answer", async () => {
    api.get.mockResolvedValue({ data: { on: true, source: "claim", at: "2026-12-09T10:00:00Z", queued_post: true } });
    api.put.mockResolvedValue({ data: { on: false, source: null, at: null, queued_post: false } });
    wrap(<SocialConsentToggle />);
    const sw = await screen.findByRole("switch", { name: TOGGLE });
    fireEvent.click(sw);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/producers/me/social-consent", { on: false }));
    await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("false"));
  });

  it("a failed read says it did not load, no switch, and «נסו שוב» brings it", async () => {
    // It said «השמירה נכשלה», though nothing was saved, and had no button.
    api.get.mockRejectedValueOnce(new Error("network")).mockResolvedValue({ data: { on: false, source: null, at: null, queued_post: false } });
    wrap(<SocialConsentToggle />);
    expect(await screen.findByText(he.dashboard.producer.section_errors.tools)).toBeInTheDocument();
    expect(screen.queryByRole("switch")).toBeNull();
    fireEvent.click(screen.getByTestId("social-consent-toggle-load-error-retry"));
    expect(await screen.findByRole("switch")).toBeInTheDocument();
  });

  it("shows the approved helper line under the switch, as its description", async () => {
    api.get.mockResolvedValue({ data: { on: false, source: null, at: null, queued_post: false } });
    wrap(<SocialConsentToggle />);
    const sw = await screen.findByRole("switch", { name: TOGGLE });
    expect(document.getElementById(sw.getAttribute("aria-describedby")).textContent).toBe(HELPER);
  });

  it("a failed write puts the switch back and shows the save error", async () => {
    api.get.mockResolvedValue({ data: { on: false, source: null, at: null, queued_post: false } });
    api.put.mockRejectedValue(new Error("network"));
    wrap(<SocialConsentToggle />);
    const sw = await screen.findByRole("switch", { name: TOGGLE });
    fireEvent.click(sw);
    expect(await screen.findByText(he.dashboard.producer.contact_channels.save_error)).toBeInTheDocument();
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });
});

describe("AdminSocialConsentToggle", () => {
  const ID = "42";

  it("off: the hint to tick only after a written yes", () => {
    wrap(<AdminSocialConsentToggle producerId={ID} />);
    expect(screen.getByRole("switch", { name: he.admin.producers.social_consent.label }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(he.admin.producers.social_consent.hint)).toBeInTheDocument();
  });

  it("on: says when and where the consent came from", () => {
    wrap(<AdminSocialConsentToggle producerId={ID} consentAt="2026-12-09T10:00:00Z" source="claim" />);
    expect(screen.getByTestId("admin-social-consent").textContent).toContain("בשיוך העמוד");
  });

  it("a tick records the WhatsApp yes through the admin route", async () => {
    api.put.mockResolvedValue({ data: { on: true, source: "whatsapp_admin", at: "2026-12-09T19:00:00Z", queued_post: false } });
    wrap(<AdminSocialConsentToggle producerId={ID} />);
    fireEvent.click(screen.getByRole("switch", { name: he.admin.producers.social_consent.label }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(`/admin/producers/${ID}/social-consent`, { on: true }));
    expect(await screen.findByText(/בהודעת וואטסאפ/)).toBeInTheDocument();
    expect(showToast.success).toHaveBeenCalled();
  });

  it("a refused write keeps it off and shows the generic error", async () => {
    api.put.mockRejectedValue(new Error("403"));
    wrap(<AdminSocialConsentToggle producerId={ID} />);
    const sw = screen.getByRole("switch", { name: he.admin.producers.social_consent.label });
    fireEvent.click(sw);
    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });
});
