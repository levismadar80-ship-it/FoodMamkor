/**
 * MEH-4563 — «שעות נוספות»: the open-now clock (lib/extra-hours.js), the
 * owner/admin editor in the hours card, and the business-page sets.
 *
 * The editor is walked through the 5-state matrix of CLAUDE.md: 0 / 1 / many
 * services, each with the form closed and open.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import he from "@/messages/he.json";
import en from "@/messages/en.json";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";

import {
  EXTRA_HOURS_KINDS,
  extraHoursToString,
  openExtraService,
  stringToExtraHours,
} from "@/lib/extra-hours";
import ExtraHoursEditor, {
  extraHoursSummary,
} from "@/app/[locale]/producer/dashboard/edit/ExtraHoursEditor";
import { ExtraHoursSets } from "@/app/[locale]/producer/[id]/components/OrderWindowStrip";
import api from "@/lib/api";

vi.mock("next-intl", () => {
  const t = (key) => key;
  return { useTranslations: () => t, useLocale: () => "he" };
});
vi.mock("@/lib/api", () => ({
  default: { put: vi.fn(() => Promise.resolve({ data: {} })) },
}));

// 2026-12-10 is a THURSDAY; Israel is UTC+2 in December.
const THU_2130 = new Date("2026-12-10T19:30:00Z");
const THU_1000 = new Date("2026-12-10T08:00:00Z");
const FRIDGE_24_7 = { kind: "self_service", always_open: true, hours: null };
const FRIDGE_DAYTIME = {
  kind: "self_service",
  always_open: false,
  hours: { thursday: [{ open: "06:00", close: "20:00" }] },
};

describe("lib/extra-hours — open now (Israel clock)", () => {
  it("Thursday 21:30: a 24/7 fridge is open", () => {
    expect(openExtraService({ extra_hours: [FRIDGE_24_7] }, THU_2130)).toEqual(FRIDGE_24_7);
  });

  it("Thursday 21:30: a fridge open 06–20 is closed; at 10:00 it is open", () => {
    expect(openExtraService({ extra_hours: [FRIDGE_DAYTIME] }, THU_2130)).toBeNull();
    expect(openExtraService({ extra_hours: [FRIDGE_DAYTIME] }, THU_1000)).toEqual(FRIDGE_DAYTIME);
  });

  it("vacation hides it", () => {
    const p = { availability_state: "on_vacation", extra_hours: [FRIDGE_24_7] };
    expect(openExtraService(p, THU_2130)).toBeNull();
  });

  it("a date marked closed in «שעות מיוחדות» hides a 24/7 service that day only", () => {
    const p = { extra_hours: [FRIDGE_24_7], special_hours: { "2026-12-10": { ranges: [] } } };
    expect(openExtraService(p, THU_2130)).toBeNull();
    const nextDay = new Date("2026-12-11T08:00:00Z");
    expect(openExtraService(p, nextDay)).toEqual(FRIDGE_24_7);
  });

  it("an unknown kind or a non-list is ignored", () => {
    expect(openExtraService({ extra_hours: [{ kind: "drive_through", always_open: true }] }, THU_2130)).toBeNull();
    expect(openExtraService({ extra_hours: "24/7" }, THU_2130)).toBeNull();
    expect(openExtraService({}, THU_2130)).toBeNull();
  });

  it("the stored shape and the day-rows string convert both ways", () => {
    const hours = { sunday: [{ open: "08:00", close: "16:00" }], friday: [{ open: "08:00", close: "14:00" }] };
    expect(extraHoursToString(hours)).toBe("Sun 08:00-16:00, Fri 08:00-14:00");
    expect(stringToExtraHours(extraHoursToString(hours))).toEqual(hours);
    expect(stringToExtraHours("")).toBeNull();
  });
});

const renderEditor = (extra_hours, onSave = () => {}) =>
  render(<ExtraHoursEditor profile={{ extra_hours }} onSave={onSave} />);

describe("ExtraHoursEditor — 0 / 1 / many × form closed / open", () => {
  beforeEach(() => api.put.mockClear());

  it("0, closed: only the add link", () => {
    renderEditor(null);
    expect(screen.queryAllByTestId("extra-hours-row")).toHaveLength(0);
    expect(screen.getByTestId("extra-hours-add").textContent).toBe("add_link");
  });

  it("1, closed: the hours are one left-to-right run, so the start hour is read first", () => {
    renderEditor([FRIDGE_DAYTIME]);
    expect(screen.getByTestId("extra-hours-row").textContent).toContain("\u206606:00–20:00\u2069");
  });

  it("0, open: the form with the select and the 24/7 box ticked; saving sends the list", async () => {
    const onSave = vi.fn();
    renderEditor(null, onSave);
    fireEvent.click(screen.getByTestId("extra-hours-add"));
    const form = screen.getByTestId("extra-hours-form");
    expect(within(form).getByRole("combobox")).toBeTruthy();
    expect(within(form).getByText("kind_options.self_service")).toBeTruthy();
    expect(within(form).getByText("always_open")).toBeTruthy();
    expect(screen.queryByTestId("extra-hours-add")).toBeNull();
    fireEvent.click(screen.getByTestId("extra-hours-save"));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(api.put).toHaveBeenCalledWith("/producers/me", { extra_hours: [FRIDGE_24_7], seen: { extra_hours: null } });
    expect(onSave).toHaveBeenCalledWith({ extra_hours: [FRIDGE_24_7] });
  });

  it("0, open: unticking 24/7 with no day picked cannot save", () => {
    renderEditor(null);
    fireEvent.click(screen.getByTestId("extra-hours-add"));
    fireEvent.click(screen.getByTestId("extra-hours-always-open"));
    expect(screen.getByTestId("extra-hours-no-days")).toBeTruthy();
    fireEvent.click(screen.getByTestId("extra-hours-save"));
    expect(screen.getByTestId("extra-hours-missing")).toBeTruthy();
    expect(screen.queryByTestId("extra-hours-no-days")).toBeNull();
    expect(document.activeElement?.getAttribute("role")).toBe("group");
    expect(api.put).not.toHaveBeenCalled();
  });

  it("1, closed: the row reads «מקרר בשירות עצמי» and «פתוח 24 שעות, כל השבוע»; the add link stays for the other kinds", () => {
    renderEditor([FRIDGE_24_7]);
    const row = screen.getByTestId("extra-hours-row");
    expect(row.textContent).toContain("kinds.self_service");
    expect(row.textContent).toContain("always_open");
    expect(screen.getByTestId("extra-hours-add")).toBeTruthy();
  });

  it("1, open (add a second): the select offers only the kinds not used yet", () => {
    renderEditor([FRIDGE_24_7]);
    fireEvent.click(screen.getByTestId("extra-hours-add"));
    const select = within(screen.getByTestId("extra-hours-form")).getByRole("combobox");
    const values = [...select.querySelectorAll("option")].map((o) => o.value);
    expect(values).not.toContain("self_service");
    expect(values).toContain("kitchen");
  });

  it("1, open (edit): the form replaces the row and keeps its values", () => {
    renderEditor([FRIDGE_DAYTIME]);
    fireEvent.click(screen.getByTestId("extra-hours-edit"));
    expect(screen.queryByTestId("extra-hours-row")).toBeNull();
    const box = screen.getByTestId("extra-hours-always-open");
    expect(box.checked).toBe(false);
  });

  it("1, delete sends null", async () => {
    renderEditor([FRIDGE_24_7]);
    fireEvent.click(screen.getByTestId("extra-hours-delete"));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/producers/me", { extra_hours: null, seen: { extra_hours: [{ always_open: true, hours: null, kind: "self_service" }] } }));
  });

  it("many, closed: every service is a row, in the stored order", () => {
    const kitchen = { ...FRIDGE_DAYTIME, kind: "kitchen" };
    renderEditor([FRIDGE_24_7, kitchen]);
    const rows = screen.getAllByTestId("extra-hours-row");
    expect(rows.map((r) => r.dataset.kind)).toEqual(["self_service", "kitchen"]);
    // Isolated, or Hebrew draws 06:00–20:00 as 20:00–06:00.
    expect(screen.getByText("06:00–20:00").getAttribute("dir")).toBe("ltr");
  });

  it("many, open (edit the second): only that row turns into the form; saving keeps the first", async () => {
    const kitchen = { ...FRIDGE_DAYTIME, kind: "kitchen" };
    renderEditor([FRIDGE_24_7, kitchen]);
    fireEvent.click(screen.getAllByTestId("extra-hours-edit")[1]);
    expect(screen.getAllByTestId("extra-hours-row")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("extra-hours-always-open"));
    fireEvent.click(screen.getByTestId("extra-hours-save"));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me", {
        extra_hours: [FRIDGE_24_7, { kind: "kitchen", always_open: true, hours: null }],
        seen: { extra_hours: [{ always_open: true, hours: null, kind: "self_service" }, { always_open: false, hours: { thursday: [{ close: "20:00", open: "06:00" }] }, kind: "kitchen" }] },
      }),
    );
  });

  it("the closed card's summary: «מקרר 24/7»", () => {
    const t = (k) => k;
    expect(extraHoursSummary({ extra_hours: [FRIDGE_24_7] }, t)).toBe("summary_always_open.self_service");
    expect(extraHoursSummary({ extra_hours: [FRIDGE_DAYTIME] }, t)).toBe("kinds.self_service");
    expect(extraHoursSummary({}, t)).toBeNull();
  });
});

describe("ExtraHoursSets — the business page", () => {
  it("draws nothing with no services", () => {
    const { container } = render(<ExtraHoursSets producer={{}} />);
    expect(container.innerHTML).toBe("");
  });

  it("a 24/7 fridge: its name, «פתוח עכשיו» and the 24/7 line", () => {
    render(<ExtraHoursSets producer={{ extra_hours: [FRIDGE_24_7] }} />);
    const set = screen.getByTestId("hours-set");
    expect(set.dataset.set).toBe("extra");
    expect(set.textContent).toContain("kinds.self_service");
    expect(screen.getByTestId("extra-hours-open-now").textContent).toBe("open_now");
    expect(screen.getByTestId("extra-hours-always-open-line").textContent).toBe("always_open");
  });

  it("on vacation: the hours stay, «פתוח עכשיו» goes", () => {
    render(<ExtraHoursSets producer={{ availability_state: "on_vacation", extra_hours: [FRIDGE_24_7] }} />);
    expect(screen.getByTestId("hours-set")).toBeTruthy();
    expect(screen.queryByTestId("extra-hours-open-now")).toBeNull();
  });
});

const KITCHEN_EVENING = {
  kind: "kitchen",
  always_open: false,
  hours: { thursday: [{ open: "18:00", close: "22:00" }] },
};

describe("MEH-4563 review fixes", () => {
  afterEach(() => vi.useRealTimers());

  it("a scheduled service keeps its own hours on a day the business has special hours", () => {
    const special = { "2026-12-10": { ranges: [{ open: "10:00", close: "12:00" }] } };
    const p = { extra_hours: [KITCHEN_EVENING], special_hours: special };
    expect(openExtraService(p, THU_2130)).toEqual(KITCHEN_EVENING);
    expect(openExtraService(p, new Date("2026-12-10T09:00:00Z"))).toBeNull(); // 11:00, inside the shop's day
  });

  it("the business page marks every open service, not only the first", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(THU_2130);
    render(<ExtraHoursSets producer={{ extra_hours: [FRIDGE_24_7, KITCHEN_EVENING] }} />);
    expect(screen.getAllByTestId("extra-hours-open-now")).toHaveLength(2);
    // The scheduled one lists its week in the same card as the order and visit sets.
    expect(screen.getByTestId("extra-kitchen-schedule").textContent).toContain("18:00");
  });

  it("all nine kinds used: no add link", () => {
    renderEditor(EXTRA_HOURS_KINDS.map((kind) => ({ kind, always_open: true, hours: null })));
    expect(screen.getAllByTestId("extra-hours-row")).toHaveLength(EXTRA_HOURS_KINDS.length);
    expect(screen.queryByTestId("extra-hours-add")).toBeNull();
  });

  it("a failed save shows the error and keeps the form open", async () => {
    api.put.mockImplementationOnce(() => Promise.reject(new Error("network")));
    renderEditor(null);
    fireEvent.click(screen.getByTestId("extra-hours-add"));
    fireEvent.click(screen.getByTestId("extra-hours-save"));
    expect(await screen.findByText("save_error")).toBeTruthy();
    expect(screen.getByTestId("extra-hours-form")).toBeTruthy();
  });

  it("an open form is reported unsaved, and rows cannot be deleted meanwhile", () => {
    const reportDirty = vi.fn();
    render(<ExtraHoursEditor profile={{ extra_hours: [FRIDGE_24_7] }} onSave={() => {}} reportDirty={reportDirty} />);
    expect(reportDirty).toHaveBeenLastCalledWith("extraHours", false);
    fireEvent.click(screen.getByTestId("extra-hours-add"));
    expect(reportDirty).toHaveBeenLastCalledWith("extraHours", true);
    expect(screen.getByTestId("extra-hours-delete").disabled).toBe(true);
  });

  it("he and en name every kind in every place a kind is shown", () => {
    for (const messages of [he, en]) {
      const ns = messages.producer.extra_hours;
      for (const k of EXTRA_HOURS_KINDS) {
        expect(ns.kinds[k], `kinds.${k}`).toBeTruthy();
        expect(ns.summary_always_open[k], `summary_always_open.${k}`).toBeTruthy();
        expect(ns.open_now_card[k], `open_now_card.${k}`).toBeTruthy();
      }
    }
  });
});
