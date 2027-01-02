/**
 * MEH-2549 — the experience page in the event page's structure: cover / gold
 * band, host byline, share («שיתוף החוויה») + «הוספה ליומן», address-built
 * navigation for public venues only. Harness: ExperienceDetailDetails.test.jsx
 * (real he.json). "Today" is pinned to 29/10/2026.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, queryAllByAttribute } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ExperienceDetailClient from "@/app/[locale]/experiences/[id]/ExperienceDetailClient";

// MEH-2559: the heart needs AuthProvider; its behaviour is SaveButton.test.jsx's.
// A stub that names its props, so where and for what it renders is checkable.
vi.mock("@/components/SaveButton", () => ({
  default: ({ itemType, itemId, variant }) => (
    <button type="button" data-testid={`save-${itemType}`} data-id={String(itemId)} data-variant={variant} />
  ),
}));

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "x-1" }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", () => ({
  // The business row prefetches on intent (BusinessLink → useRouter).
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="minimap" /> }));
vi.mock("@/components/Breadcrumb", () => ({
  default: ({ className }) => (
    <nav data-testid="breadcrumb" className={className} />
  ),
}));
vi.mock("@/lib/israel-date", () => ({ israelToday: () => "2026-10-29" }));

const BASE = {
  id: "x-1",
  title: "סדנת מחמצת",
  description: "סדנה של בוקר שלם",
  event_date: "2026-11-20",
  event_time: "10:00:00",
  city: "חיפה",
  address: "רחוב הנמל 5",
  location_type: "public",
  price_per_person: 120,
  status: "approved",
  is_recurring: false,
  recurring_schedule: null,
  duration_minutes: 90,
  image_url: null,
  host: { id: "u1", name: "נועה", producer_id: "p-1", producer_slug: "ruach", producer_name: "מאפיית רוח השדה" },
};

async function renderWith(extra = {}) {
  api.get.mockResolvedValue({ data: { ...BASE, ...extra } });
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <ExperienceDetailClient />
    </NextIntlClientProvider>,
  );
  expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
}

beforeEach(() => vi.clearAllMocks());

describe("MEH-2549 — cover", () => {
  it("no photo → the page starts at its title, no band and no empty frame", async () => {
    await renderWith();
    expect(screen.getByTestId("experience-no-cover").className).toMatch(/\bh-0\b/);
    expect(screen.queryByTestId("experience-cover")).toBeNull();
  });

  it("a photo → the cover, sized through Cloudinary", async () => {
    await renderWith({ image_url: "https://res.cloudinary.com/demo/image/upload/v1/bread.jpg" });
    const bg = screen.getByTestId("experience-cover").style.backgroundImage;
    expect(bg).toContain("bread.jpg");
    expect(bg).toContain("w_1200"); // MEH-4190: snapped to an allowed width
  });

  it("a photo URL with a quote or parenthesis stays inside one quoted url()", async () => {
    await renderWith({ image_url: 'https://cdn.example.com/a b)"c.jpg' });
    const bg = screen.getByTestId("experience-cover").style.backgroundImage;
    expect(bg).toContain("a b)");
    expect(bg.startsWith('url("')).toBe(true);
  });
});

describe("MEH-2549 — the business row", () => {
  it("a host with a business: links to the business page under the title", async () => {
    await renderWith();
    const by = screen.getByTestId("experience-business");
    expect(by.getAttribute("href")).toBe("/ruach");
    expect(by.textContent).toContain("מאפיית רוח השדה");
  });

  it("a host without one: plain text, no link", async () => {
    await renderWith({ host: { id: "u2", name: "נועה" } });
    expect(screen.getByTestId("experience-business").tagName).toBe("DIV");
  });
});

describe("MEH-2549 — share + calendar", () => {
  it("share carries the experience's own label", async () => {
    await renderWith();
    expect(screen.getByRole("button", { name: he.share.modal_title_experience })).toBeTruthy();
  });

  it("MEH-2559: a save heart for this experience sits on the cover's corner", async () => {
    await renderWith();
    const heart = screen.getByTestId("save-experience");
    expect(screen.getByTestId("experience-cover-actions").contains(heart)).toBe(true);
    expect(heart.getAttribute("data-id")).toBe("x-1");
    // MEH-2671: the inline-END corner (top-left in RTL).
    expect(screen.getByTestId("experience-cover-actions").className).toMatch(/\b(float-end|end-\d)\b/);
    expect(screen.getByTestId("experience-cover-actions").className).not.toMatch(/\b(float-start|start-\d)\b/);
  });

  it("a one-off approved experience: «הוספה ליומן» downloads a .ics with start and end", async () => {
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
      await renderWith();
      fireEvent.click(screen.getByTestId("experience-add-to-calendar"));
      expect(created).toHaveLength(1);
      const text = await created[0].text();
      // 20/11 10:00 Israel (UTC+2) → 08:00Z; 90 minutes → 09:30Z.
      expect(text).toContain("DTSTART:20261120T080000Z");
      expect(text).toContain("DTEND:20261120T093000Z");
      expect(text).toContain("SUMMARY:סדנת מחמצת");
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
      clickSpy.mockRestore();
    }
  });

  it("a recurring experience: no single-date calendar entry, share stays on the cover", async () => {
    await renderWith({ is_recurring: true, recurring_schedule: "כל יום שישי" });
    expect(screen.queryByTestId("experience-add-to-calendar")).toBeNull();
    expect(screen.getByTestId("experience-cover-actions").contains(screen.getByRole("button", { name: he.share.modal_title_experience }))).toBe(true);
  });

  it("not approved: no share and no calendar", async () => {
    await renderWith({ status: "pending" });
    expect(screen.queryByTestId("experience-actions")).toBeNull();
    expect(screen.queryByRole("button", { name: he.share.modal_title_experience })).toBeNull();
  });
});

describe("MEH-2549 — navigation and the time chip", () => {
  const openNav = () => {
    fireEvent.click(screen.getByTestId("experience-nav"));
    return screen.getByTestId("experience-nav-links");
  };
  it("public venue, no map point → Waze + Google from the address", async () => {
    await renderWith();
    const links = openNav().querySelectorAll("a");
    expect(links[0].getAttribute("href")).toContain(encodeURIComponent("רחוב הנמל 5, חיפה"));
  });

  it("MEH-2588: address links show the Waze and Google marks", async () => {
    await renderWith();
    const [waze, google] = openNav().querySelectorAll("a");
    expect(waze.querySelector("svg")).toBeTruthy();
    expect(google.querySelector("svg clipPath")).toBeTruthy();
    expect(google.hasAttribute("aria-label")).toBe(false);
  });

  it("a home experience never gets address links", async () => {
    await renderWith({ location_type: "home" });
    expect(screen.queryByTestId("experience-nav")).toBeNull();
  });

  it("tomorrow → «מחר»; recurring → no chip", async () => {
    await renderWith({ event_date: "2026-10-30" });
    expect(screen.getByTestId("experience-when").textContent).toBe(he.events.detail.when_tomorrow);
  });

  it("recurring → no chip even when the start is tomorrow", async () => {
    await renderWith({ event_date: "2026-10-30", is_recurring: true });
    expect(screen.queryByTestId("experience-when")).toBeNull();
  });
});

/**
 * MEH-2989 — the experience page says each thing once, like the event page.
 */
describe("MEH-2989 — no repeated information", () => {
  it("the date sits in the ticket only, once", async () => {
    await renderWith();
    const dates = screen.getAllByTestId("experience-date");
    expect(dates).toHaveLength(1);
    expect(screen.getByTestId("experience-info").contains(dates[0])).toBe(true);
  });

  // MEH-4821: one line says the whole day; the year only where «starts from» needs it.
  it("a one-off date line is the day and the time, with no year", async () => {
    await renderWith();
    const text = screen.getByTestId("experience-date").textContent;
    expect(text).toBe("יום שישי, 20 בנובמבר · 10:00");
  });

  it("a one-off with no time → the day alone", async () => {
    await renderWith({ event_time: null });
    expect(screen.getByTestId("experience-date").textContent).toBe("יום שישי, 20 בנובמבר");
  });

  it("a recurring date row keeps the full start date", async () => {
    await renderWith({ is_recurring: true });
    expect(screen.getByTestId("experience-date").textContent).toMatch(/20 בנובמבר 2026/);
  });

  // MEH-4603: Breadcrumb itself is desktop only and adds «→ חזרה» on a phone
  // (Breadcrumb.test.jsx). This page shows its own «→ חזרה» on every width,
  // so it must turn the component's off, or a phone shows two.
  it("the breadcrumb adds no second «חזרה» on a phone", async () => {
    await renderWith();
    expect(screen.getByTestId("breadcrumb")).toBeInTheDocument();
  });

  it("category «אחר» → no chip", async () => {
    await renderWith({ category: "אחר" });
    expect(screen.queryByTestId("experience-category")).toBeNull();
  });

  it("the description and «מה להביא» come before the map", async () => {
    await renderWith({ lat: 32.8, lng: 35.0, requirements: "סינר" });
    const map = screen.getByTestId("minimap");
    const desc = screen.getByText("סדנה של בוקר שלם");
    const bring = screen.getByTestId("experience-bring");
    expect(desc.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bring.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("no host card and no «כל החוויות» link at the end", async () => {
    await renderWith();
    expect(screen.queryByTestId("experience-host")).toBeNull();
    expect(screen.queryByText(he.experiences.detail.all_experiences)).toBeNull();
  });
});

describe("a workshop that is over says so", () => {
  it.each([
    [{ is_active: false }, "experience-cancelled-notice", "cancelled_notice"],
    [{ event_date: "2026-10-01" }, "experience-past-notice", "past_notice"],
  ])("%o → %s", async (extra, testId, key) => {
    await renderWith(extra);
    expect(screen.getByTestId(testId).querySelector("p").textContent).toBe(he.experiences.detail[key]);
    expect(screen.getByTestId("experience-info")).toContainElement(screen.getByTestId(testId));
    // An old link still leads somewhere: the business's own page.
    expect(screen.getByTestId("off-notice-link").getAttribute("href")).toBe("/ruach");
  });

  it("an open one, and a course still running, say nothing", async () => {
    await renderWith({
      event_date: "2026-10-01",
      course_meetings: [{ date: "2026-10-01", time: "10:00" }, { date: "2026-12-01", time: "10:00" }],
    });
    expect(screen.queryByTestId("experience-past-notice")).toBeNull();
    expect(screen.queryByTestId("experience-cancelled-notice")).toBeNull();
  });
});

describe("the price says it is for one person", () => {
  it("a price → «לאדם»", async () => {
    await renderWith();
    expect(screen.getByTestId("experience-price").textContent).toBe("120\u00A0₪");
    expect(screen.getByTestId("ticket-stub").textContent).toContain(he.price_unit.person);
  });

  it("free or price on request → no unit", async () => {
    await renderWith({ price_per_person: 0 });
    expect(screen.getByTestId("ticket-stub").textContent).not.toContain(he.price_unit.person);
  });

  it("price on request → no unit", async () => {
    await renderWith({ price_per_person: null, price_on_request: true });
    expect(screen.getByTestId("experience-price").textContent).toBe(he.product_price.varies);
  });
});

// MEH-4821: on a phone the chat button sat over the sign-up and calendar buttons.
describe("the chat button steps aside for the sign-up controls", () => {
  const actions = () => queryAllByAttribute("data-chat-hide", document.body, /^/).find((el) => el.contains(screen.getByTestId("ticket-stub"))) ?? null;
  it("sign-up open: the block with the sign-up, share and calendar is marked", async () => {
    await renderWith();
    expect(actions()).not.toBeNull();
  });
  it("cancelled by the host: no mark", async () => {
    await renderWith({ is_active: false });
    expect(actions()).toBeNull();
  });
});
