/**
 * MEH-4423 (business-types audit item 4) — «מחיר בפנייה» on workshops and events.
 *
 * A workshop or an event priced per request used to read «כניסה חופשית» and
 * its JSON-LD said price 0. These pin: the forms send the flag (and no price,
 * also to the live content check), the «0 = חינם» / «ריק = חינם» hint shows
 * only while the box is unticked, the list row says «מחיר בפנייה» (the product
 * wording, product_price.varies), and JSON-LD leaves the price out. Each case
 * has a free / priced control, so a label that never changes cannot pass.
 * The home strip and the two detail pages are pinned in their own harnesses:
 * HomeWhatsOn.test.jsx, EventDetailRedesign.test.jsx and
 * ExperienceDetailDetails.test.jsx (each a «MEH-4423» case with a control).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { pickDate } from "./helpers/pick-date";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import EventForm from "@/components/EventForm";
import ExperienceForm from "@/components/ExperienceForm";
import EventEntryRow, { toEventEntry } from "@/components/EventEntryRow";
import { buildEventJsonLd, buildExperienceJsonLd } from "@/lib/seo";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/components/CitySearch", () => ({
  default: ({ id, value, onChange }) => <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("@/components/AddressSearch", () => ({
  default: ({ id, value, onChange }) => <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("@/components/SaveButton", () => ({ default: () => null }));

const ON_REQUEST = he.product_price.varies; // «מחיר בפנייה»
const FREE = he.events.list.free; // «כניסה חופשית»
const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
const byId = (id) => document.getElementById(id);
const set = (id, value) => fireEvent.change(byId(id), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: { phone: "050-1234567" } });
});

describe("EventForm — «מחיר בפנייה» checkbox", () => {
  function fill() {
    set("title", "טעימות יין פרטיות");
    pickDate(byId("event_date"), "2099-12-03");
    set("category", "טעימות");
    set("city", "חדרה");
  }

  it("ticking it disables and empties the price, and the body carries the flag with price 0", async () => {
    api.post.mockResolvedValue({ data: { id: 1 } });
    const onSuccess = vi.fn();
    wrap(<EventForm onSuccess={onSuccess} />);
    fill();
    set("price", "120");
    fireEvent.click(byId("price_on_request"));
    expect(byId("price").disabled).toBe(true);
    expect(byId("price").value).toBe("");
    fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    const body = api.post.mock.calls[0][1];
    expect([body.price_on_request, body.price]).toEqual([true, 0]);
  });

  it("unticked (the default) a new event stays free: flag false, price 0", async () => {
    api.post.mockResolvedValue({ data: { id: 1 } });
    const onSuccess = vi.fn();
    wrap(<EventForm onSuccess={onSuccess} />);
    fill();
    expect(byId("price_on_request").checked).toBe(false);
    fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    const body = api.post.mock.calls[0][1];
    expect([body.price_on_request, body.price]).toEqual([false, 0]);
  });

  it("the «0 = חינם» hint shows only while the box is unticked", () => {
    wrap(<EventForm />);
    const hint = he.sweep_tail.event_new.field_price_hint;
    expect(screen.getByText(hint)).toBeInTheDocument();
    fireEvent.click(byId("price_on_request"));
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
  });

  it("an edit of a price-on-request event opens ticked", () => {
    wrap(
      <EventForm
        mode="edit"
        initial={{ id: "e1", title: "טעימות", event_date: "2099-12-03", category: "טעימות", city: "חדרה", price: 0, price_on_request: true }}
      />,
    );
    expect(byId("price_on_request").checked).toBe(true);
    expect(byId("price").disabled).toBe(true);
  });
});

describe("ExperienceForm — «מחיר בפנייה» checkbox", () => {
  const ROW = {
    id: "11111111-1111-1111-1111-111111111111",
    title: "סדנת עוגות בהזמנה",
    description: "סדנה פרטית לעיצוב עוגה לפי בקשה, בקבוצה קטנה במטבח שלנו",
    event_date: "2099-09-01",
    city: "חדרה",
    location_type: "public",
    price_per_person: "150.00",
  };
  const save = () => fireEvent.click(screen.getByRole("button", { name: he.experiences.new.save_cta }));

  it("ticking it clears and disables the price; the body sends the flag and no price", async () => {
    api.put.mockResolvedValue({ data: {} });
    wrap(<ExperienceForm mode="edit" initial={ROW} />);
    fireEvent.click(byId("experience-price-on-request"));
    expect(byId("experience-price").disabled).toBe(true);
    expect(byId("experience-price").value).toBe("");
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const body = api.put.mock.calls[0][1];
    expect([body.price_on_request, body.price_per_person]).toEqual([true, null]);
  });

  it("the «ריק = חינם» hint shows only while the box is unticked", () => {
    wrap(<ExperienceForm mode="edit" initial={ROW} />);
    const hint = he.experiences.new.field_price_hint;
    expect(screen.getByText(hint)).toBeInTheDocument();
    fireEvent.click(byId("experience-price-on-request"));
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
  });

  it("the live content check is told «מחיר בפנייה», not an empty (free) price", async () => {
    api.post.mockResolvedValue({ data: { status: "APPROVED" } });
    wrap(<ExperienceForm mode="edit" initial={ROW} />);
    fireEvent.click(byId("experience-price-on-request"));
    const lastValidate = () =>
      api.post.mock.calls.filter(([url]) => url === "/experiences/validate").at(-1)?.[1];
    await waitFor(() => expect(lastValidate()?.price_on_request).toBe(true), { timeout: 4000 });
    expect(lastValidate().price_per_person).toBeUndefined();
  });

  it("control: unticked, the stored price is sent and the flag is false", async () => {
    api.put.mockResolvedValue({ data: {} });
    wrap(<ExperienceForm mode="edit" initial={ROW} />);
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const body = api.put.mock.calls[0][1];
    expect([body.price_on_request, body.price_per_person]).toEqual([false, 150]);
  });
});

describe("list row (EventEntryRow) — the price token", () => {
  const event = { id: 7, title: "טעימות", event_date: "2099-11-07", city: "חיפה", category: "טעימות", price: 0 };
  const workshop = { id: 9, title: "סדנת עוגות", event_date: "2099-11-10", city: "חדרה", price_per_person: null };
  const row = (r, tab) => wrap(<EventEntryRow entry={toEventEntry(r, tab, (k) => k)} freeLabel={FREE} />);

  it("an event on request says «מחיר בפנייה»; a free one keeps the free label", () => {
    row({ ...event, price_on_request: true }, "events");
    expect(screen.getByTestId("event-row-price").textContent).toBe(ON_REQUEST);
  });

  it("control: a free event says the free label", () => {
    row(event, "events");
    expect(screen.getByTestId("event-row-price").textContent).toBe(FREE);
  });

  it("a workshop on request says «מחיר בפנייה»", () => {
    row({ ...workshop, price_on_request: true }, "experiences");
    expect(screen.getByTestId("event-row-price").textContent).toBe(ON_REQUEST);
  });
});

describe("JSON-LD — no price for «מחיר בפנייה»", () => {
  const node = (ld) => ld["@graph"].find((n) => n["@type"] === "Event");
  const EVENT = { id: "e1", title: "טעימות", event_date: "2099-12-01", city: "חדרה", price: 0 };
  const EXPERIENCE = {
    id: "x1",
    title: "סדנת עוגות",
    event_date: "2099-12-10",
    event_time: "18:00:00",
    city: "חדרה",
    price_per_person: null,
    host: { name: "דנה" },
  };

  it("event on request: an Offer with its url and no price", () => {
    const offers = node(buildEventJsonLd({ ...EVENT, price_on_request: true })).offers;
    expect(offers.url).toBeTruthy();
    expect(offers).not.toHaveProperty("price");
    expect(offers).not.toHaveProperty("priceCurrency");
  });

  it("control: a free event still says price 0", () => {
    expect(node(buildEventJsonLd(EVENT)).offers.price).toBe("0");
  });

  it("workshop on request: no price; control: a free workshop says 0", () => {
    expect(node(buildExperienceJsonLd({ ...EXPERIENCE, price_on_request: true })).offers).not.toHaveProperty("price");
    expect(node(buildExperienceJsonLd(EXPERIENCE)).offers.price).toBe("0");
  });
});
