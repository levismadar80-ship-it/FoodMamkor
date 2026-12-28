/**
 * MEH-2651 — the /group-buys list card shows one short line per answer:
 * pickup (MapPin) and delivery (Truck). A group made before the split carries
 * only fulfillment_note and shows it as before.
 *
 * Cells: pickup only / delivery only / both / old note only / none.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import GroupBuysClient from "@/app/[locale]/group-buys/GroupBuysClient";
import { FreshSwr } from "./helpers/fresh-swr";

// The list ends with «פתחו קבוצת רכישה» (HostAddCta), which reads the session.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: (ns) => (key, vals) => (vals ? `${ns}.${key}:${JSON.stringify(vals)}` : `${ns}.${key}`),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ children, href, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
}));
vi.mock("next/image", () => ({ default: (props) => <img alt="" {...props} /> }));
vi.mock("@/components/CitySearch", () => ({ default: () => <div /> }));

const rows = { current: [] };
// MEH-2859: /group-buys now renders the shared hub tab row. It is not this
// file's subject (and it owns a router + its own supply gates), so it is
// stubbed here; its behaviour is __tests__/ListingHubTabs.test.jsx.
vi.mock("@/components/ListingHubTabs", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: rows.current })) } }));

const gb = (over) => ({
  id: "gb-1",
  title: "מארז לחמים",
  status: "open",
  deadline: "2099-01-01T00:00:00Z",
  min_participants: 5,
  commits_count: 1,
  price_per_unit_regular: "100.00",
  price_per_unit_group: "80.00",
  fulfillment_note: null,
  pickup_note: null,
  delivery_note: null,
  ...over,
});

async function renderCard(over) {
  rows.current = [gb(over)];
  render(<GroupBuysClient />, { wrapper: FreshSwr });
  await screen.findByText("מארז לחמים");
}
const line = (kind) => screen.queryByTestId(`group-buy-card-${kind}`);

describe("the pickup / delivery line on a list card", () => {
  it("pickup only", async () => {
    await renderCard({ pickup_note: "מהמשק ביום שישי" });
    expect(line("pickup").textContent).toBe("מהמשק ביום שישי");
    expect(line("delivery")).toBeNull();
    expect(line("fulfillment")).toBeNull();
  });

  it("delivery only", async () => {
    await renderCard({ delivery_note: "לזכרון יעקב" });
    expect(line("delivery").textContent).toBe("לזכרון יעקב");
    expect(line("pickup")).toBeNull();
  });

  it("both, pickup first; a leftover old note is not shown", async () => {
    await renderCard({ pickup_note: "מהמשק", delivery_note: "לחדרה", fulfillment_note: "ישן" });
    expect(line("pickup").compareDocumentPosition(line("delivery")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line("fulfillment")).toBeNull();
  });

  it("an old group shows its single note as before", async () => {
    await renderCard({ fulfillment_note: "איסוף מחדרה ביום שישי" });
    expect(line("fulfillment").textContent).toBe("איסוף מחדרה ביום שישי");
  });

  it("no answer at all: no line", async () => {
    await renderCard({});
    expect(line("pickup") || line("delivery") || line("fulfillment")).toBeNull();
  });
});

// MEH-3597: the structured pickup window, a line of its own above the notes.
describe("the pickup time line on a list card", () => {
  it("a window set: one line, before the pickup note", async () => {
    await renderCard({ pickup_note: "מהמשק", pickup_starts_at: "2099-01-02T07:00:00", pickup_ends_at: "2099-01-02T11:00:00" });
    const when = line("pickup-window");
    expect(when.textContent).toMatch(/^group_buys\.card\.pickup_when:/);
    expect(when.textContent).toContain("09:00\u2060–\u206013:00");
    expect(when.compareDocumentPosition(line("pickup")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("delivery only with a saved window: no line", async () => {
    await renderCard({ delivery_note: "לחדרה", pickup_starts_at: "2099-01-02T07:00:00", pickup_ends_at: "2099-01-02T11:00:00" });
    expect(line("pickup-window")).toBeNull();
  });

  it("no window: no line", async () => {
    await renderCard({ pickup_note: "מהמשק" });
    expect(line("pickup-window")).toBeNull();
  });
});

// MEH-4467: the list card says that nobody can join, in the place of the days.
describe("full or closed on a list card", () => {
  const text = () => screen.getByTestId("group-buy-card").textContent;
  it.each([
    ["no units left", { units_left: 0 }, "group_buys.detail.full"],
    ["stopped by the business", { joins_closed: true }, "group_buys.card.joins_closed"],
  ])("%s", async (_name, over, said) => {
    await renderCard(over);
    expect(text()).toContain(said);
    expect(text()).not.toContain("days_left");
    expect(text()).not.toContain("remaining_to_open");
  });

  it("open: the days and how many are missing", async () => {
    await renderCard({});
    expect(text()).toContain("group_buys.card.days_left");
    expect(text()).toContain("remaining_to_open");
  });
});
