/**
 * MEH-2461 — /organizers/[slug] (server component).
 * 5-state rule: 0 / 1 / many upcoming events. Contract mirrored from the
 * business slug page (MEH-1754): only a 404 becomes notFound(); any other
 * failure throws (5xx, never a de-indexing soft 404).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const fetchMock = vi.fn();
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (...a) => fetchMock(...a) }));
vi.mock("@/lib/env", () => ({ API_URL: "https://api.test", SITE_URL: "https://site.test" }));
const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound: () => notFoundMock() }));
const setRequestLocaleMock = vi.fn();
vi.mock("next-intl/server", () => ({
  getTranslations: async ({ namespace }) => (k) => `${namespace}.${k}`,
  setRequestLocale: (l) => setRequestLocaleMock(l),
}));
const captureMessage = vi.fn();
vi.mock("@sentry/nextjs", () => ({
  captureMessage: (...a) => captureMessage(...a),
  captureException: vi.fn(),
}));
// MEH-2475: OwnerCard (shared with the business page) reads next-intl's hook.
// MEH-2547: the event rows are EventEntryRow, which reads useLocale.
vi.mock("next-intl", async (importOriginal) => ({
  // MEH-3348: the page now builds JSON-LD through lib/seo, which needs the
  // real createTranslator.
  ...(await importOriginal()),
  useTranslations: (namespace) => (k) => `${namespace}.${k}`,
  useLocale: () => "he",
}));
vi.mock("@/components/ImageWithFallback", () => ({
  // eslint-disable-next-line @next/next/no-img-element -- test stub
  default: ({ src, alt }) => <img src={src} alt={alt} />,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import OrganizerPage, { generateMetadata } from "@/app/[locale]/organizers/[slug]/page";

// MEH-2559: the heart needs AuthProvider; its behaviour is SaveButton.test.jsx's.
vi.mock("@/components/SaveButton", () => ({ default: () => null }));

const ORG = {
  id: "o-1",
  name: "שוק גלם",
  slug: "gelem",
  description: "שוק יצרנים נודד",
  city: "חיפה",
  images: [],
  phone: "0521234567",
  instagram: "@gelem",
  website: null,
  facebook: null,
  upcoming_events: [],
};
const ev = (id, date) => ({
  id,
  title: `שוק ${id}`,
  event_date: date,
  city: "חיפה",
  owner_kind: "organizer",
  owner_slug: "gelem",
});

function respond(status, body) {
  fetchMock.mockResolvedValue({
    status,
    ok: status >= 200 && status < 300,
    statusText: String(status),
    json: async () => body,
  });
}

async function renderPage(slug = "gelem") {
  const ui = await OrganizerPage({ params: Promise.resolve({ slug, locale: "he" }) });
  render(ui);
}

beforeEach(() => vi.clearAllMocks());

describe("MEH-2461 organizer page", () => {
  it("MEH-3348: one JSON-LD script (Organization + BreadcrumbList), outside <main>", async () => {
    respond(200, ORG);
    const ui = await OrganizerPage({ params: Promise.resolve({ slug: "gelem", locale: "he" }) });
    const { container } = render(ui);
    const scripts = container.querySelectorAll('script[type="application/ld+json"]');
    expect(scripts).toHaveLength(1);
    const types = JSON.parse(scripts[0].textContent)["@graph"].map((n) => n["@type"]);
    expect(types).toEqual(["Organization", "BreadcrumbList"]);
    // The script must not sit inside <main>: its space-y-8 rule would push
    // the masthead down by one gap.
    const main = screen.getByTestId("organizer-page");
    expect(main.querySelector("script")).toBeNull();
    expect(main.firstElementChild.tagName).toBe("HEADER");
  });

  it("0 events: profile + the approved empty copy, no event list", async () => {
    respond(200, ORG);
    await renderPage();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("שוק גלם");
    expect(screen.getByTestId("organizer-events-empty").textContent).toBe("organizers.page.empty");
    expect(screen.queryByTestId("organizer-events")).not.toBeInTheDocument();
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.test/organizers/gelem");
  });

  it("1 event: one row linking to the event page, no empty copy", async () => {
    respond(200, { ...ORG, upcoming_events: [ev("e1", "2026-11-10")] });
    await renderPage();
    const rows = screen.getAllByTestId("organizer-event");
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector("a").getAttribute("href")).toBe("/events/e1");
    // MEH-2547: the /events date-rail row, minus the «who» line — every row
    // here is this organizer's.
    expect(rows[0].textContent).toContain("שוק e1");
    expect(rows[0].textContent).not.toContain("organizer_line");
    expect(screen.queryByTestId("organizer-events-empty")).not.toBeInTheDocument();
  });

  it("MEH-2619: an event with an end time shows only its start «09:30» in an LTR isolate", async () => {
    respond(200, {
      ...ORG,
      upcoming_events: [{ ...ev("e1", "2026-11-07"), event_time: "09:30:00", end_time: "15:00:00" }],
    });
    await renderPage();
    const start = screen.getByText("09:30");
    expect(start.getAttribute("dir")).toBe("ltr");
    expect(screen.queryByText(/15:00/)).not.toBeInTheDocument();
  });

  it("many events: rendered in the order the API returns (soonest first)", async () => {
    respond(200, {
      ...ORG,
      upcoming_events: [ev("e1", "2026-11-01"), ev("e2", "2026-11-08"), ev("e3", "2026-12-01")],
    });
    await renderPage();
    expect(screen.getAllByTestId("organizer-event").map((li) => li.querySelector("a").getAttribute("href"))).toEqual([
      "/events/e1",
      "/events/e2",
      "/events/e3",
    ]);
  });

  it("MEH-3459: contacts are the business page's ContactCard — WhatsApp button, Instagram circle, nothing unfilled", async () => {
    respond(200, ORG);
    await renderPage();
    expect(screen.getByTestId("contact-card")).toBeInTheDocument();
    const primary = screen.getByTestId("primary-contact-button");
    expect(primary.getAttribute("data-method")).toBe("whatsapp");
    expect(primary.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/972521234567/);
    expect(screen.getByTestId("contact-channel-instagram").getAttribute("href")).toBe(
      "https://instagram.com/gelem",
    );
    // the business card's call circle — the same number, a distinct action
    expect(screen.getByTestId("contact-channel-phone").getAttribute("href")).toBe("tel:0521234567");
    expect(screen.queryByTestId("contact-channel-website")).not.toBeInTheDocument();
    expect(screen.queryByTestId("contact-channel-facebook")).not.toBeInTheDocument();
    // MEH-3459: no ready-made questions — they ask a business about delivery / ordering
    expect(screen.queryByTestId("question-chips")).not.toBeInTheDocument();
  });

  it("MEH-3459: 0 channels → no contact card at all (no empty white frame)", async () => {
    respond(200, { ...ORG, phone: null, instagram: null });
    await renderPage();
    expect(screen.queryByTestId("contact-card")).not.toBeInTheDocument();
  });

  it("MEH-3459: 1 secondary channel → one value row, not a lone circle (MEH-2775)", async () => {
    respond(200, { ...ORG, phone: null, primary_contact_method: "instagram", instagram: "@gelem", website: "gelem.co.il" });
    await renderPage();
    expect(screen.getByTestId("primary-contact-button").getAttribute("data-method")).toBe("instagram");
    const row = screen.getByTestId("contact-single-row");
    expect(row.getAttribute("href")).toMatch(/^https:\/\/gelem\.co\.il/);
    expect(row.textContent).toContain("gelem.co.il");
  });

  it("404 from the API → notFound()", async () => {
    respond(404, { detail: "מארגן לא נמצא" });
    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it("5xx from the API → throws (not a soft 404)", async () => {
    respond(503, {});
    await expect(renderPage()).rejects.toThrow(/organizer lookup failed: 503/);
    expect(notFoundMock).not.toHaveBeenCalled();
  });

  it("a protocol-less website / facebook becomes an https link (review #3712 F6)", async () => {
    respond(200, { ...ORG, website: "gelem.co.il", facebook: "  https://facebook.com/gelem " });
    await renderPage();
    expect(screen.getByTestId("contact-channel-website").getAttribute("href")).toMatch(
      /^https:\/\/gelem\.co\.il/,
    );
    expect(screen.getByTestId("contact-channel-facebook").getAttribute("href")).toBe(
      "https://facebook.com/gelem",
    );
  });

  it("sets the request locale (static rendering, review #3712 F8)", async () => {
    respond(200, ORG);
    await renderPage();
    expect(setRequestLocaleMock).toHaveBeenCalledWith("he");
  });

  it("Rule 19: a contract-breaking payload is reported and still renders (review #3712 F4)", async () => {
    respond(200, { ...ORG, slug: undefined });
    await renderPage();
    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(captureMessage.mock.calls[0][0]).toBe("SSR payload failed schema validation");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("שוק גלם");
  });

  it("control: a valid payload reports nothing", async () => {
    respond(200, { ...ORG, upcoming_events: [ev("e1", "2026-11-10")] });
    await renderPage();
    expect(captureMessage).not.toHaveBeenCalled();
  });

  it("MEH-2468/3892: a row shows the event's own photo, else the organizer's photo (cover only when it is the only one)", async () => {
    respond(200, {
      ...ORG,
      images: ["https://res.cloudinary.com/x/image/upload/org.jpg"],
      upcoming_events: [
        { ...ev("e1", "2026-11-01"), image_url: "https://res.cloudinary.com/x/image/upload/a.jpg" },
        { ...ev("e2", "2026-11-08"), owner_image_url: "https://res.cloudinary.com/x/image/upload/org.jpg" },
      ],
    });
    await renderPage();
    const thumbs = screen.getAllByTestId("event-row-image");
    expect(thumbs.map((el) => el.getAttribute("data-kind"))).toEqual(["event", "owner"]);
    expect(thumbs[0].style.backgroundImage).toContain("a.jpg");
    expect(thumbs[1].style.backgroundImage).toContain("org.jpg");
    expect(screen.queryByTestId("event-row-owner-initial")).toBeNull();
  });

  it("with several photos, each photo-less row shows the photo the API picked for it, not a browser pick from the gallery", async () => {
    // Production 08/12: rows rotated the gallery here while the event page
    // showed the cover. The row now shows the event's owner_image_url, the
    // same value its event page reads.
    const U = (n) => `https://res.cloudinary.com/x/image/upload/${n}.jpg`;
    respond(200, {
      ...ORG,
      images: [U("cover"), U("p2"), U("p3")],
      upcoming_events: [
        { ...ev("e1", "2026-11-07"), owner_image_url: U("p3") },
        { ...ev("e2", "2026-11-14"), owner_image_url: U("p2") },
      ],
    });
    await renderPage();
    const thumbs = screen.getAllByTestId("event-row-image");
    expect(thumbs[0].style.backgroundImage).toContain("p3.jpg");
    expect(thumbs[1].style.backgroundImage).toContain("p2.jpg");
  });

  it("MEH-3892: an organizer with no photos keeps the category tile", async () => {
    respond(200, { ...ORG, images: [], upcoming_events: [ev("e1", "2026-11-01")] });
    await renderPage();
    expect(screen.getByTestId("event-row-image")).toHaveAttribute("data-kind", "category");
  });

  it("MEH-2547: masthead — the first photo as a cover, the initial in a round avatar", async () => {
    respond(200, { ...ORG, images: ["https://res.cloudinary.com/x/image/upload/org.jpg"] });
    await renderPage();
    expect(screen.getByTestId("organizer-cover").getAttribute("src")).toContain("org.jpg");
    // Decorative next to the h1 — a repeated name would be read twice.
    expect(screen.getByTestId("organizer-cover").getAttribute("alt")).toBe("");
    // MEH-4605: the cover carries its size (16:9 at the delivered 1100).
    expect(screen.getByTestId("organizer-cover").getAttribute("width")).toBe("1100");
    expect(screen.getByTestId("organizer-cover").getAttribute("height")).toBe("619");
    expect(screen.queryByTestId("organizer-cover-band")).toBeNull();
    expect(screen.getByTestId("organizer-avatar").textContent).toBe("ש");
  });

  it("MEH-2547: no photo → a green band instead of a cover, avatar still there", async () => {
    respond(200, ORG);
    await renderPage();
    expect(screen.queryByTestId("organizer-cover")).toBeNull();
    expect(screen.getByTestId("organizer-cover-band")).toBeTruthy();
    expect(screen.getByTestId("organizer-avatar").textContent).toBe("ש");
  });

  it("MEH-2547: a blank name → no empty avatar circle", async () => {
    respond(200, { ...ORG, name: "  " });
    await renderPage();
    expect(screen.queryByTestId("organizer-avatar")).toBeNull();
  });

  it("MEH-3340: a percent-encoded Hebrew slug (as Next hands it over) loads the page, not a 404", async () => {
    const hebrew = "פרדס-בית-הראשונים-קטיף-עצמי";
    respond(200, { ...ORG, slug: hebrew, images: ["https://res.cloudinary.com/x/image/upload/v1/a.jpg"] });
    await renderPage(encodeURIComponent(hebrew));
    expect(notFoundMock).not.toHaveBeenCalled();
    // the backend gets the slug encoded once, not twice (%25D7…)
    expect(fetchMock.mock.calls[0][0]).toBe(`https://api.test/organizers/${encodeURIComponent(hebrew)}`);
    expect(screen.getByTestId("organizer-cover")).toBeTruthy();
  });

  it("MEH-3340: metadata for a percent-encoded Hebrew slug — no 404, canonical stays encoded like the business page", async () => {
    const hebrew = "פרדס-בית-הראשונים-קטיף-עצמי";
    respond(200, { ...ORG, slug: hebrew, name: "פרדס" });
    const meta = await generateMetadata({ params: Promise.resolve({ slug: encodeURIComponent(hebrew), locale: "he" }) });
    expect(notFoundMock).not.toHaveBeenCalled();
    expect(meta.alternates.canonical).toContain(`/organizers/${encodeURIComponent(hebrew)}`);
  });

  it("a scanner-shaped slug never reaches the API", async () => {
    await expect(renderPage("wp-admin.php")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // ── MEH-2475: what the organizer fills in the dashboard reaches the page ──

  it("MEH-2475: the owner story renders under the organizer heading; absent when empty", async () => {
    respond(200, { ...ORG, owner_bio: "התחלנו בחצר של סבתא", contact_name: "נועה" });
    await renderPage();
    const card = screen.getByTestId("owner-card");
    expect(card.textContent).toContain("organizers.page.owner_heading");
    expect(card.textContent).toContain("התחלנו בחצר של סבתא");
  });

  it("MEH-2475: no owner story → no owner card", async () => {
    respond(200, ORG);
    await renderPage();
    expect(screen.queryByTestId("owner-card")).not.toBeInTheDocument();
  });

  it("MEH-2475: the preferred channel is the big button; email / group / form appear only when filled", async () => {
    respond(200, {
      ...ORG,
      primary_contact_method: "email",
      contact_email: "market@example.com",
      whatsapp_group: "https://chat.whatsapp.com/AbC",
      external_order_form: "forms.example.com/stand",
    });
    await renderPage();
    const primary = screen.getByTestId("primary-contact-button");
    expect(primary.getAttribute("href")).toBe("mailto:market@example.com");
    // never twice: the primary channel has no circle of its own
    expect(screen.queryByTestId("contact-channel-email")).not.toBeInTheDocument();
    // Past four channels the card shows three and «עוד» (business-page pass,
    // 10/12); every channel is one tap away, none is dropped.
    fireEvent.click(screen.getByTestId("contact-channels-more"));
    expect(screen.getByTestId("contact-channel-whatsapp_group")).toBeInTheDocument();
    expect(screen.getByTestId("contact-channel-external_order").getAttribute("href")).toBe(
      "https://forms.example.com/stand",
    );
  });

  // MEH-4147 (Sapir 02/12): moving the main button off WhatsApp no longer
  // removes WhatsApp — a mobile number keeps it as a circle beside the others.
  it("MEH-2475 · MEH-4147: phone as the preferred channel → a call button, WhatsApp as a circle", async () => {
    respond(200, { ...ORG, primary_contact_method: "phone" });
    await renderPage();
    const call = screen.getByTestId("primary-contact-button");
    expect(call.getAttribute("href")).toBe("tel:0521234567");
    expect(call.getAttribute("target")).toBeNull();
    expect(screen.queryByTestId("contact-channel-phone")).not.toBeInTheDocument();
    expect(screen.getByTestId("contact-channel-whatsapp").getAttribute("href")).toMatch(
      /^https:\/\/wa\.me\/972521234567/,
    );
  });

  it("MEH-2988: a website primary keeps the business button's referral rules", async () => {
    respond(200, { ...ORG, primary_contact_method: "website", website: "gelem.co.il" });
    await renderPage();
    const site = screen.getByTestId("primary-contact-button");
    expect(site.getAttribute("href")).toMatch(/^https:\/\/gelem\.co\.il\/?\?.*utm_source=/);
    expect(site.getAttribute("target")).toBe("_blank");
    expect(site.getAttribute("rel")).toBe("noopener");
  });

  it("MEH-2991: a tap on a channel is counted for the organizer", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    respond(200, ORG);
    await renderPage();
    fireEvent.click(screen.getByTestId("contact-channel-instagram"));
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/producers/o-1/contact-click",
      expect.objectContaining({ body: JSON.stringify({ method: "instagram" }) }),
    );
    fetchSpy.mockRestore();
  });

  it("MEH-2475: the founding year shows as a quiet «since» line only when set", async () => {
    respond(200, { ...ORG, established_year: 2015 });
    await renderPage();
    expect(screen.getByTestId("organizer-since").textContent).toContain("2015");
  });

  // MEH-3005: «חזרה» as on the event / workshop pages (HistoryBackLink). The
  // page has no breadcrumb, so this is its only way back. Both cells of the
  // link's one condition: a page of ours behind this one, or not.
  describe("MEH-3005 back link", () => {
    const setCanGoBack = (value) =>
      Object.defineProperty(window, "navigation", { value: { canGoBack: value }, configurable: true });
    // jsdom has no Navigation API: drop the stub so no later test inherits it.
    afterEach(() => {
      delete window.navigation;
    });

    it("arrival from inside the site → the back link sits above the name", async () => {
      setCanGoBack(true);
      respond(200, ORG);
      await renderPage();
      const back = screen.getByTestId("history-back");
      const h1 = screen.getByRole("heading", { level: 1 });
      expect(back.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getByTestId("organizer-cover-band").compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("with a cover photo → the back link still sits between the cover and the name", async () => {
      setCanGoBack(true);
      respond(200, { ...ORG, images: ["https://res.cloudinary.com/x/image/upload/org.jpg"] });
      await renderPage();
      const back = screen.getByTestId("history-back");
      expect(screen.getByTestId("organizer-cover").compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(back.compareDocumentPosition(screen.getByRole("heading", { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("direct arrival (WhatsApp, Google) → no back link", async () => {
      setCanGoBack(false);
      respond(200, ORG);
      await renderPage();
      expect(screen.queryByTestId("history-back")).toBeNull();
      // control: the page did render
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("שוק גלם");
    });
  });

  // MEH-3018: the organizer page had no share button. It now carries the
  // shared overlay circle on the cover, named for an organizer — not the
  // ShareButton default «שתפו לינק לעסק», which would tell a screen reader
  // this is a business.
  describe("MEH-3018 share button", () => {
    it("no cover photo → the share circle sits on the green band, named for an organizer", async () => {
      respond(200, ORG);
      await renderPage();
      const share = screen.getByTestId("share-overlay");
      expect(share.getAttribute("aria-label")).toBe("share.modal_title_organizer");
      expect(screen.getByTestId("organizer-cover-band").parentElement.contains(share)).toBe(true);
      // the corner: inline-END (top-left in RTL), as on the recipe page — jsdom
      // has no layout, so the classes are the cheapest thing that can red.
      expect(share.parentElement.className).toMatch(/(^| )end-3( |$)/);
      expect(share.parentElement.className).toMatch(/(^| )top-3( |$)/);
    });

    it("with a cover photo → the same circle, inside the cover block", async () => {
      respond(200, { ...ORG, images: ["https://res.cloudinary.com/x/image/upload/org.jpg"] });
      await renderPage();
      const share = screen.getByTestId("share-overlay");
      expect(share.getAttribute("aria-label")).toBe("share.modal_title_organizer");
      expect(screen.getByTestId("organizer-cover").parentElement.contains(share)).toBe(true);
    });

    it("a tap shares the page's own canonical address", async () => {
      const share = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "share", { value: share, configurable: true });
      try {
        respond(200, ORG);
        await renderPage();
        fireEvent.click(screen.getByTestId("share-overlay"));
        await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
        expect(share.mock.calls[0][0].url).toBe("https://site.test/organizers/gelem");
      } finally {
        delete navigator.share;
      }
    });

    it("on /en the shared address carries the /en prefix", async () => {
      const share = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "share", { value: share, configurable: true });
      try {
        respond(200, ORG);
        render(await OrganizerPage({ params: Promise.resolve({ slug: "gelem", locale: "en" }) }));
        fireEvent.click(screen.getByTestId("share-overlay"));
        await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
        expect(share.mock.calls[0][0].url).toBe("https://site.test/en/organizers/gelem");
      } finally {
        delete navigator.share;
      }
    });

    it("the label is the string Sapir approved, in both languages", () => {
      const he = JSON.parse(readFileSync(join(__dirname, "../messages/he.json"), "utf8"));
      const en = JSON.parse(readFileSync(join(__dirname, "../messages/en.json"), "utf8"));
      expect(he.share.modal_title_organizer).toBe("שתפו את דף המארגן");
      expect(en.share.modal_title_organizer).toBe("Share this organizer page");
    });
  });

  // MEH-3341 — 5-state matrix: (0 / 1 / many photos) × (lightbox closed / open).
  describe("MEH-3341 all photos through the shared Lightbox", () => {
    const IMG = (n) => `https://res.cloudinary.com/x/image/upload/p${n}.jpg`;
    it("0 photos: green band, no «all photos» pill, no lightbox", async () => {
      respond(200, ORG);
      await renderPage();
      expect(screen.getByTestId("organizer-cover-band")).toBeTruthy();
      expect(screen.queryByTestId("gallery-view-all")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    it("1 photo: cover only — no pill, nothing can open a lightbox", async () => {
      respond(200, { ...ORG, images: [IMG(1)] });
      await renderPage();
      expect(screen.getByTestId("organizer-cover")).toBeTruthy();
      expect(screen.queryByTestId("gallery-view-all")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    it("3 photos: the pill names the count, sits in the cover block, closed until tapped", async () => {
      respond(200, { ...ORG, images: [IMG(1), IMG(2), IMG(3)] });
      await renderPage();
      const pill = screen.getByTestId("gallery-view-all");
      expect(pill.textContent).toContain("view_all");
      expect(pill.getAttribute("aria-haspopup")).toBe("dialog");
      expect(screen.getByTestId("organizer-cover").parentElement.contains(pill)).toBe(true);
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    it("2 photos (the boundary): the pill appears, and the Lightbox reaches photo 2", async () => {
      respond(200, { ...ORG, images: [IMG(1), IMG(2)] });
      await renderPage();
      fireEvent.click(screen.getByTestId("gallery-view-all"));
      expect(screen.getByTestId("lightbox-counter").textContent).toContain("2");
      fireEvent.click(screen.getByTestId("lightbox-next"));
      expect(screen.getByRole("dialog").querySelector("img").getAttribute("src")).toContain("p2.jpg");
    });
    it("3 photos: tapping opens the Lightbox on photo 1, close returns focus to the pill", async () => {
      respond(200, { ...ORG, images: [IMG(1), IMG(2), IMG(3)] });
      await renderPage();
      const pill = screen.getByTestId("gallery-view-all");
      fireEvent.click(pill);
      const dialog = screen.getByRole("dialog");
      expect(dialog.querySelector("img").getAttribute("src")).toContain("p1.jpg");
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.activeElement).toBe(pill);
    });
  });

  // ── MEH-3381 (rulings 17/11 §א3): an organizer with no description still gets its own meta description ──

  it("MEH-3381: no short_description and no description → the fallback line, not the layout's default", async () => {
    respond(200, { ...ORG, short_description: null, description: null });
    const meta = await generateMetadata({ params: Promise.resolve({ slug: "gelem", locale: "he" }) });
    expect(meta.description).toBe("organizers.page.meta_description_fallback");
    expect(meta.openGraph.description).toBe("organizers.page.meta_description_fallback");
  });

  it("MEH-3381: a description, when there is one, still wins over the fallback", async () => {
    respond(200, { ...ORG, short_description: null, description: "שוק יצרנים נודד" });
    const meta = await generateMetadata({ params: Promise.resolve({ slug: "gelem", locale: "he" }) });
    expect(meta.description).toBe("שוק יצרנים נודד");
  });
});
