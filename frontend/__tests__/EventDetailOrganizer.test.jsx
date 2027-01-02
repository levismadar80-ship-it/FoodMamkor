/**
 * MEH-2461 — the event page names its owner by kind.
 * Organizer: «מארגן: {name}» linking to /organizers/{owner_slug}; no
 * «יצירת קשר עם בית העסק» button (it names a business). Business: the
 * existing «מאורגן על ידי» line + /producer/{id} link + contact button.
 * Cells: organizer with slug / organizer without slug / business.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import api from "@/lib/api";
import EventDetailClient from "@/app/[locale]/events/[id]/EventDetailClient";

// MEH-2559: the heart needs AuthProvider; its behaviour is SaveButton.test.jsx's.
vi.mock("@/components/SaveButton", () => ({ default: () => null }));

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "ev-1" }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/i18n/navigation", () => ({
  // The business row prefetches on intent (BusinessLink → useRouter).
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ children, href, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) =>
    `${ns}.${k}${v ? ` ${Object.values(v).join(" ")}` : ""}`,
  useLocale: () => "he",
}));
vi.mock("@phosphor-icons/react", async (importOriginal) => {
  const Stub = () => null;
  const Caret = () => <svg data-testid="owner-chevron" />;
  return {  ...(await importOriginal()), Basket: Stub, ShoppingBagOpen: Stub, CalendarBlank: Stub, CookingPot: Stub, ChefHat: Stub, Ticket: Stub, ForkKnife: Stub, MapTrifold: Stub, Path: Stub, Plant: Stub, Storefront: Stub, Calendar: Stub, CalendarPlus: Stub, CaretLeft: Caret, Coins: Stub, Leaf: Stub, MapPin: Stub, UsersThree: Stub };
});
// MEH-2468: the page now mounts ShareButton; its own suite covers it.
vi.mock("@/components/ShareButton", () => ({
  default: ({ url, title }) => <span data-testid="share-button" data-url={url} data-title={title} />,
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/cloudinary", () => ({ optimizeCloudinary: (u) => u, IMAGE_RATIOS: {} }));
vi.mock("@/lib/format-date", () => ({ formatEventDate: () => "" }));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));

const base = {
  id: "ev-1",
  producer_id: "p-1",
  title: "שוק החורף",
  event_date: "2026-11-10",
  event_time: null,
  city: "חיפה",
  category: "שוק",
  price: 0,
  is_active: true,
  registration_url: null,
};

async function renderEvent(extra) {
  api.get.mockResolvedValue({ data: { ...base, ...extra } });
  render(<EventDetailClient />);
  await screen.findByText("שוק החורף");
}

// MEH-2909: the page decides past/upcoming from the Israel calendar
// (lib/event-when.js), so a hard-coded event_date expires against the real
// clock (EventDetailOrganizer went red at 00:00 on 11/11/2026). Freeze Date
// only, a few days before the fixture, so findBy* keeps its real timers.
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-05T09:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("MEH-2461 — event page owner line by kind", () => {
  // MEH-2989: the owner card at the end of the page is gone — the row
  // in the head carries the owner's link alone.
  it("organizer with slug: the business row links to the organizer page, no bottom card", async () => {
    await renderEvent({ producer_name: "שוק גלם", owner_kind: "organizer", owner_slug: "gelem" });
    const link = screen.getByTestId("event-business");
    expect(link.getAttribute("href")).toBe("/organizers/gelem");
    expect(link.textContent).toContain("events.detail.organized_by");
    expect(link.textContent).toContain("שוק גלם");
    expect(screen.queryByTestId("event-organizer-line")).not.toBeInTheDocument();
    expect(screen.queryByText("events.detail.contact_producer")).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/producer/p-1"]')).toBeNull();
  });

  it("organizer without a slug: the row renders as text, never a dead link", async () => {
    await renderEvent({ producer_name: "שוק גלם", owner_kind: "organizer", owner_slug: null });
    const by = screen.getByTestId("event-business");
    expect(by.tagName).toBe("DIV");
    expect(document.querySelector('a[href^="/organizers/"]')).toBeNull();
  });

  // MEH-2768: the «יצירת קשר עם בית העסק» button gave way to the
  // «איך נרשמים?» CTA — the on-site form by default.
  it("business: the row links to /producer, the sign-up CTA shows, no bottom card", async () => {
    await renderEvent({ producer_name: "חוות הניסוי", owner_kind: "producer", owner_slug: "farm" });
    expect(screen.getByTestId("registration-open")).toBeInTheDocument();
    const by = screen.getByTestId("event-business");
    expect(by.getAttribute("href")).toBe("/producer/p-1");
    expect(by.textContent).toContain("חוות הניסוי");
    // «מארגן» is said of an organizer only.
    expect(by.textContent).not.toContain("organized_by");
    expect(screen.queryByTestId("event-business-line")).not.toBeInTheDocument();
    // Exactly one link to the business on the page — the row in the head.
    expect(document.querySelectorAll('a[href="/producer/p-1"]').length).toBe(1);
  });
});

/**
 * MEH-2468 — share + «הוספה ליומן» on the event page (both owner kinds).
 */
describe("MEH-2468 — event page actions", () => {
  it("renders the share button with the page URL and the event title", async () => {
    await renderEvent({ producer_name: "שוק גלם", owner_kind: "organizer", owner_slug: "gelem" });
    const share = screen.getByTestId("share-button");
    expect(share.getAttribute("data-title")).toBe("שוק החורף");
    // 29/12/2026: beside the heart on the cover, as on a recipe and a business.
    expect(screen.getByTestId("event-cover-actions").contains(share)).toBe(true);
    expect(share.getAttribute("data-url")).toBe(`${window.location.origin}${window.location.pathname}`);
  });

  it("«הוספה ליומן» downloads a .ics for this event", async () => {
    const created = [];
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((blob) => {
      created.push(blob);
      return "blob:ics";
    });
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      await renderEvent({ producer_name: "חוות הניסוי", owner_kind: "producer" });
      const btn = screen.getByTestId("event-add-to-calendar");
      expect(btn.textContent).toBe("ticket.calendar");
      expect(btn.getAttribute("aria-label")).toBe("events.detail.add_to_calendar");
      fireEvent.click(btn);
      expect(created).toHaveLength(1);
      expect(created[0].type).toBe("text/calendar;charset=utf-8");
      // The file body is pinned in EventIcs.test.js (pure builder).
      expect(clickSpy).toHaveBeenCalledTimes(1);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
      clickSpy.mockRestore();
    }
  });
});

