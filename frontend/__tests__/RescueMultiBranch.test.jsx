/**
 * Surprise bags for a business with several pickup points (04/12): the
 * routine page («כדאי לדעת», copy a routine to the other points) and the
 * strip («לדלג על מחר בכל הנקודות»).
 *
 * Copy is read from the real messages/he.json. Dates come from a fixed
 * Thursday passed as `today`, so nothing reads the runner's clock.
 *
 * Cells (5-state rule): points 1 / many × copy offered or not; the copy
 * question closed / open (a point that already has a routine); a point the
 * server refuses; skip-all with 0 / 1 / many points to skip, one with
 * reservations.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import { renderHe as render } from "./helpers/render-with-he";
import he from "../messages/he.json";
import { israelToday } from "@/lib/israel-date";

const get = vi.fn();
const put = vi.fn();
const del = vi.fn();
const post = vi.fn();

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({
  default: { get: (...a) => get(...a), put: (...a) => put(...a), post: (...a) => post(...a), delete: (...a) => del(...a) },
}));

const { StripFor } = await import("./helpers/rescue-strip");
const { default: Form, routineBody } = await import("@/components/dashboard/RescueScheduleForm");
const { default: RescueTab } = await import("@/components/dashboard/RescueTab");

const THU = "2026-12-10";
const FRI = "2026-12-11";
const s = he.rescue.schedule;
const L1 = "11111111-1111-4111-8111-111111111111";
const L2 = "22222222-2222-4222-8222-222222222222";
const L3 = "33333333-3333-4333-8333-333333333333";

function routine(over = {}) {
  return {
    weekdays: 32,
    pickup_start: "18:00",
    pickup_end: "20:00",
    cancel_minutes: 60,
    qty: 4,
    price_agorot: 1500,
    value_min_agorot: 3000,
    value_max_agorot: null,
    paused: false,
    skip_dates: [FRI],
    ...over,
  };
}
function row(over = {}) {
  return {
    producer_location_id: L1,
    label: "הסניף בכרמל",
    address: "הנשיא 1",
    city: "חיפה",
    exact: true,
    publishing: true,
    closed_days: [],
    schedule: routine(),
    ...over,
  };
}

beforeEach(() => {
  get.mockReset();
  put.mockReset().mockImplementation((url) => Promise.resolve({ data: row({ producer_location_id: url.split("/")[5] }) }));
  del.mockReset().mockResolvedValue({ data: row() });
});

describe("«כדאי לדעת» on the routine page", () => {
  it("one point: the two things it does on its own", async () => {
    get.mockResolvedValue({ data: [row()] });
    render(<Form today={THU} />);
    expect((await screen.findByTestId("rescue-schedule-know-auto")).textContent).toBe(s.know_auto);
    expect(screen.getByTestId("rescue-schedule-know-skip").textContent).toBe(s.know_skip);
  });

  it("several points: says each one publishes from its own routine", async () => {
    get.mockResolvedValue({ data: [row(), row({ producer_location_id: L2, label: "הדוכן", schedule: null })] });
    render(<Form today={THU} />);
    expect((await screen.findByTestId("rescue-schedule-know-auto")).textContent).toBe(s.know_auto_many);
  });
});

describe("copy a routine to the other points", () => {
  it("is not offered with one point, nor from a point with no routine", async () => {
    get.mockResolvedValue({ data: [row()] });
    const { unmount } = render(<Form today={THU} />);
    await screen.findByTestId("rescue-schedule-point");
    expect(screen.queryByTestId("rescue-schedule-copy")).toBeNull();
    unmount();
    get.mockResolvedValue({ data: [row({ schedule: null }), row({ producer_location_id: L2, schedule: null })] });
    render(<Form today={THU} />);
    await screen.findAllByTestId("rescue-schedule-point");
    expect(screen.queryByTestId("rescue-schedule-copy")).toBeNull();
  });

  it("copies the saved routine, without its skipped days, to every other exact point", async () => {
    get.mockResolvedValue({
      data: [
        row(),
        row({ producer_location_id: L2, label: "הדוכן", schedule: null }),
        row({ producer_location_id: L3, label: "בלי כתובת", exact: false, schedule: null }),
      ],
    });
    render(<Form today={THU} />);
    fireEvent.click(await screen.findByTestId("rescue-schedule-copy"));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toBe(`/producers/me/rescue/locations/${L2}/schedule`);
    const body = put.mock.calls[0][1];
    expect(body).toEqual(routineBody(routine()));
    expect(body).not.toHaveProperty("skip_dates");
    expect(body).toMatchObject({ price_agorot: 1500, value_min_agorot: 3000, weekdays: 32 });
    expect((await screen.findByTestId("rescue-schedule-note")).textContent).toContain("הלוח הועתק לנקודה אחת.");
  });

  it("asks before replacing a routine another point already has (closed, open, no, yes)", async () => {
    get.mockResolvedValue({ data: [row(), row({ producer_location_id: L2, label: "הדוכן", schedule: routine({ qty: 9 }) })] });
    render(<Form today={THU} />);
    const copies = await screen.findAllByTestId("rescue-schedule-copy");
    expect(screen.queryByTestId("rescue-schedule-copy-ask")).toBeNull();
    fireEvent.click(copies[0]);
    expect(screen.getByTestId("rescue-schedule-copy-ask").textContent).toContain("הדוכן");
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("rescue-schedule-copy-no"));
    expect(screen.queryByTestId("rescue-schedule-copy-ask")).toBeNull();
    fireEvent.click(screen.getAllByTestId("rescue-schedule-copy")[0]);
    fireEvent.click(screen.getByTestId("rescue-schedule-copy-yes"));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][1].qty).toBe(4);
  });

  it("names a point the server refused, and still copies to the rest", async () => {
    get.mockResolvedValue({
      data: [row(), row({ producer_location_id: L2, label: "הדוכן", schedule: null }), row({ producer_location_id: L3, label: "באר שבע", schedule: null })],
    });
    put.mockImplementation((url) =>
      url.includes(L3)
        ? Promise.reject({ response: { status: 403 } })
        : Promise.resolve({ data: row({ producer_location_id: L2, label: "הדוכן" }) }),
    );
    render(<Form today={THU} />);
    fireEvent.click((await screen.findAllByTestId("rescue-schedule-copy"))[0]);
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    const note = await screen.findByTestId("rescue-schedule-note");
    expect(note.textContent).toContain("באר שבע");
    expect(note.textContent).not.toContain("הדוכן");
  });
});

describe("after a copy, and with unsaved edits", () => {
  it("the point copied to shows the copied routine, so its own save cannot write the old fields back", async () => {
    get.mockResolvedValue({ data: [row(), row({ producer_location_id: L2, label: "הדוכן", schedule: null })] });
    put.mockImplementation((url) =>
      Promise.resolve({ data: row({ producer_location_id: url.split("/")[5], label: "הדוכן", schedule: routine({ skip_dates: [] }) }) }),
    );
    render(<Form today={THU} />);
    const qtys = await screen.findAllByTestId("rescue-schedule-qty");
    fireEvent.change(qtys[1], { target: { value: "9" } }); // an edit on the target, never saved
    fireEvent.click(screen.getByTestId("rescue-schedule-copy"));
    await waitFor(() => expect(screen.getAllByTestId("rescue-schedule-price")[1].value).toBe("15"));
    expect(screen.getAllByTestId("rescue-schedule-qty")[1].value).toBe("4");
    expect(screen.getAllByTestId("rescue-schedule-worth")[1].value).toBe("30");
  });

  it("waits for the save while the source has unsaved edits", async () => {
    get.mockResolvedValue({ data: [row(), row({ producer_location_id: L2, label: "הדוכן", schedule: null })] });
    render(<Form today={THU} />);
    const copy = await screen.findByTestId("rescue-schedule-copy");
    expect(copy.disabled).toBe(false);
    expect(screen.queryByTestId("rescue-schedule-copy-save-first")).toBeNull();
    fireEvent.change(screen.getAllByTestId("rescue-schedule-qty")[0], { target: { value: "7" } });
    expect(screen.getByTestId("rescue-schedule-copy").disabled).toBe(true);
    expect(screen.getByTestId("rescue-schedule-copy-save-first").textContent).toBe(s.copy_save_first);
  });
});

describe("skip tomorrow at every point", () => {
  it("not offered with one point to skip", () => {
    const rows = [row({ schedule: routine({ skip_dates: [] }) }), row({ producer_location_id: L2, label: "הדוכן" })];
    render(<StripFor rows={rows} today={THU} />);
    expect(screen.getByTestId("rescue-tomorrow-summary").textContent).toBe("נקודה אחת · 4 סלים · אין עדיין הזמנות");
    expect(screen.queryByTestId("rescue-schedule-skip-all")).toBeNull();
  });

  it("skips every point in one tap; a point with reservations opens «לפי נקודה» and asks on its own row", async () => {
    const free = routine({ skip_dates: [] });
    const rows = [row({ schedule: free }), row({ producer_location_id: L2, label: "הדוכן", schedule: free })];
    put.mockImplementation((url) =>
      url.includes(L2) ? Promise.reject({ response: { status: 409 } }) : Promise.resolve({ data: {} }),
    );
    const onChanged = vi.fn();
    render(<StripFor rows={rows} today={THU} onChanged={onChanged} />);
    expect(screen.queryByTestId("rescue-schedule-ask")).toBeNull();
    fireEvent.click(await screen.findByTestId("rescue-schedule-skip-all"));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(put.mock.calls.map((c) => c[0]).sort()).toEqual(
      [L1, L2].map((l) => `/producers/me/rescue/locations/${l}/schedule/skips/${FRI}`).sort(),
    );
    // No reservation is cancelled without a «yes».
    expect(put.mock.calls.every((c) => c[2] === undefined)).toBe(true);
    const asks = await screen.findAllByTestId("rescue-schedule-ask");
    expect(asks).toHaveLength(1);
    expect(screen.getByTestId("rescue-tomorrow-by-point").getAttribute("aria-expanded")).toBe("true");
    expect(asks[0].closest("[data-testid=rescue-schedule-row]").textContent).toContain("הדוכן");
  });

  it("every point skipped: says there is nothing tomorrow, and each skip can be taken back", () => {
    const rows = [row(), row({ producer_location_id: L2, label: "הדוכן" })];
    render(<StripFor rows={rows} today={THU} />);
    expect(screen.getByTestId("rescue-tomorrow-summary").textContent).toBe(s.strip_skipped);
    expect(screen.queryByTestId("rescue-schedule-skip-all")).toBeNull();
    fireEvent.click(screen.getByTestId("rescue-tomorrow-by-point"));
    expect(screen.getAllByTestId("rescue-schedule-unskip")).toHaveLength(2);
  });
});

describe("the bags tab with several points", () => {
  const points = [
    { id: L1, location_precision: "exact", city: "חיפה", label: "הסניף בכרמל", address: "הנשיא 1" },
    { id: L2, location_precision: "exact", city: "חיפה", label: "הדוכן", address: "השוק 3" },
    { id: L3, location_precision: "exact", city: "אילת", label: "אילת", address: "הים 1" },
  ];
  function mockTab({ locations, offers = [] }) {
    get.mockImplementation((url) => {
      if (url === "/producers/me") return Promise.resolve({ data: { name: "מאפייה", status: "approved" } });
      if (url === "/producers/me/locations") return Promise.resolve({ data: locations });
      if (url === "/producers/me/rescue/pilot-locations") return Promise.resolve({ data: { location_ids: [L1, L2] } });
      if (url === "/producers/me/rescue/offers") return Promise.resolve({ data: offers });
      if (String(url).includes("typical-items")) return Promise.resolve({ data: { items: [] } });
      return Promise.resolve({ data: [] });
    });
    post.mockReset().mockResolvedValue({ data: {} });
  }

  it("one point: no picker, the bag goes out from it", async () => {
    mockTab({ locations: [points[0]] });
    render(<RescueTab />);
    fireEvent.click(await screen.findByTestId("rescue-publish-today"));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(screen.queryByTestId("rescue-publish-point")).toBeNull();
    expect(post.mock.calls[0][1].producer_location_id).toBe(L1);
  });

  it("several points: picks the one the bag goes out from, only among those open for bags", async () => {
    mockTab({ locations: points });
    render(<RescueTab />);
    const picker = await screen.findByTestId("rescue-publish-point");
    const options = [...picker.querySelectorAll("option")].map((o) => o.value);
    expect(options).toEqual([L1, L2]); // Eilat is outside the pilot
    fireEvent.change(picker, { target: { value: L2 } });
    fireEvent.click(screen.getByTestId("rescue-publish-today"));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][1].producer_location_id).toBe(L2);
  });

  it("several points: each bag card is titled by its point; one point: by the tool", async () => {
    const soon = Date.now() + 3_600_000;
    const bag = (id, loc) => ({
      id,
      producer_location_id: loc,
      // eslint-disable-next-line no-restricted-syntax -- MEH-3861: a test fixture, never hydrated
      date: israelToday(),
      status: "active",
      qty_total: 3,
      qty_left: 3,
      leftover: 0,
      qty_donated: 0,
      pickup_start: new Date(soon).toISOString(),
      pickup_end: new Date(soon + 3_600_000).toISOString(),
    });
    mockTab({ locations: points, offers: [bag("a", L1), bag("b", L2)] });
    const { unmount } = render(<RescueTab />);
    const titles = (await screen.findAllByTestId("rescue-today-card")).map((c) => within(c).getByRole("heading").textContent);
    expect(titles).toEqual(["הסניף בכרמל", "הדוכן"]);
    unmount();
    mockTab({ locations: [points[0]], offers: [bag("a", L1)] });
    render(<RescueTab />);
    expect(within(await screen.findByTestId("rescue-today-card")).getByRole("heading").textContent).toBe(he.rescue.section.title);
  });
});
