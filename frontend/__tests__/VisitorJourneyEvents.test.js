// MEH-4094: the visitor-journey PostHog events — which taps send them, and
// which do not. trackEvent is the seam; its own consent gate is tested in the
// analytics tests, so here it is a spy.
import { describe, it, expect, beforeEach, vi } from "vitest";

const trackEvent = vi.fn();
vi.mock("@/lib/analytics", () => ({ trackEvent: (...a) => trackEvent(...a) }));

import {
  trackContactClick,
  trackPrimaryCtaClick,
  trackChannelClick,
  resendContactClick,
  pingWhatsAppBeacon,
  trackProducerView,
} from "@/lib/contact-tracking";
import { recordContact } from "@/lib/contact-history";
import { setViewer } from "@/lib/viewer";

const DAY = 24 * 60 * 60 * 1000;
const names = () => trackEvent.mock.calls.map((c) => c[0]);
const propsOf = (name) => trackEvent.mock.calls.find((c) => c[0] === name)?.[1];

beforeEach(() => {
  localStorage.clear();
  trackEvent.mockReset();
  setViewer(null); // MEH-4467: a guest whose session was read
  globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true }));
});

describe("contact_clicked", () => {
  it("a phone tap sends it with the channel", () => {
    trackContactClick("p1", "phone");
    expect(propsOf("contact_clicked")).toEqual({ channel: "phone" });
  });

  it("a WhatsApp primary-button tap sends it once", () => {
    trackPrimaryCtaClick("p1", "whatsapp");
    expect(names().filter((n) => n === "contact_clicked")).toHaveLength(1);
    expect(propsOf("contact_clicked")).toEqual({ channel: "whatsapp" });
  });

  it("a WhatsApp tap on an organizer / host page sends it", () => {
    trackChannelClick("org1", "whatsapp");
    expect(propsOf("contact_clicked")).toEqual({ channel: "whatsapp" });
  });

  it("the review form's re-send is not a contact: no event, no new contact time", () => {
    const at = Date.now() - 20 * DAY; // past the window, so a restamp WOULD write a new time
    recordContact("p1", at);
    resendContactClick("p1", "phone");
    pingWhatsAppBeacon("p1");
    expect(names()).not.toContain("contact_clicked");
    expect(JSON.parse(localStorage.getItem("contact_history"))).toEqual([{ id: "p1", at }]);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "/api/producers/p1/contact-click",
      expect.objectContaining({ method: "POST" }),
    );
  });
});

describe("business_page_viewed", () => {
  it("carries the ?from= tag and the entry source, nothing else", () => {
    trackProducerView("p1", "map");
    const props = propsOf("business_page_viewed");
    expect(props.from).toBe("map");
    expect(["none", "internal", "external"]).toContain(props.entry);
    expect(Object.keys(props).sort()).toEqual(["entry", "from"]);
  });

  it("a hand-made ?from= that is not a site tag reads other", () => {
    trackProducerView("p1", "someone@example.com");
    expect(propsOf("business_page_viewed").from).toBe("other");
  });

  it("a business page reached by an in-site route change reads internal", () => {
    const spy = vi
      .spyOn(performance, "getEntriesByType")
      .mockReturnValue([{ name: `${globalThis.location.origin}/he/some-other-page` }]);
    const ref = vi.spyOn(document, "referrer", "get").mockReturnValue("https://www.google.com/");
    trackProducerView("p1", null);
    expect(propsOf("business_page_viewed").entry).toBe("internal");
    spy.mockRestore();
    ref.mockRestore();
  });

  it("no tag reads none", () => {
    trackProducerView("p1", null);
    expect(propsOf("business_page_viewed").from).toBe("none");
  });

  it("a visit from another site reads external", () => {
    const spy = vi.spyOn(document, "referrer", "get").mockReturnValue("https://www.google.com/");
    trackProducerView("p1", null);
    expect(propsOf("business_page_viewed").entry).toBe("external");
    spy.mockRestore();
  });

  it("a visit from this site reads internal", () => {
    const spy = vi.spyOn(document, "referrer", "get").mockReturnValue(`${globalThis.location.origin}/he/map`);
    trackProducerView("p1", null);
    expect(propsOf("business_page_viewed").entry).toBe("internal");
    spy.mockRestore();
  });
});
