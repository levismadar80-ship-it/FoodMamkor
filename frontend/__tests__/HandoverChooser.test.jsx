/**
 * «מאיפה נוח לכם לאסוף?» / «לאן המשלוח?» / «איסוף או משלוח?» on the business page's WhatsApp button
 * (components/HandoverChooser.jsx through PrimaryContactButton).
 *
 * The 5-state matrix: options 0 / 1 / many × dialog closed / open.
 *   0 → plain greeting, a click goes straight to WhatsApp, no dialog ever.
 *   1 → the greeting names the point and date, no dialog ever.
 *   many, closed → the button holds the plain greeting until clicked.
 *   many, open → one row per option; a row opens WhatsApp naming it;
 *                «לכתוב הודעה בלי לבחור» opens the plain greeting.
 * Plus: a non-WhatsApp business never gets the choice, and a button with its
 * own message (the order page, MEH-4118) keeps it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import PrimaryContactButton from "@/components/PrimaryContactButton";

vi.mock("next-intl", async (importOriginal) => {
  const orig = await importOriginal();
  const he = (await import("../messages/he.json")).default;
  return {
    ...orig,
    useTranslations: (ns) => orig.createTranslator({ locale: "he", messages: he, namespace: ns }),
  };
});
vi.mock("@/lib/contact-tracking", () => ({ trackPrimaryCtaClick: vi.fn() }));

// Tue 24/11/2026 09:00 Israel.
const NOW = new Date("2026-11-24T07:00:00Z");
const point = (id, label, days) => ({ id, kind: "pickup", label, pickup_days: days });
const base = { id: "b1", name: "משק 24", phone: "0501234567", primary_contact_method: "whatsapp" };

const text = () => decodeURIComponent(screen.getByTestId("primary-contact-button").getAttribute("href") || "");
let assign;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  document.documentElement.lang = "he";
  assign = vi.fn();
  vi.stubGlobal("location", { ...window.location, assign });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("HandoverChooser — 0 options", () => {
  it("plain greeting, and a click opens no dialog", () => {
    render(<PrimaryContactButton producer={base} />);
    expect(text()).toContain("text=היי! הגעתי דרך מהמקור — משק 24");
    expect(text()).not.toContain("אשמח להזמין");
    fireEvent.click(screen.getByTestId("primary-contact-button"));
    expect(screen.queryByTestId("handover-dialog")).toBeNull();
  });
});

describe("HandoverChooser — 1 option", () => {
  it("the message names the point and its next date; no dialog on click", () => {
    render(<PrimaryContactButton producer={{ ...base, locations: [point("a", "החקלאים באים", ["שלישי"])] }} />);
    expect(text()).toContain("אשמח להזמין לאיסוף ב״החקלאים באים״ ביום שלישי 1.12. מה אפשר להזמין?");
    fireEvent.click(screen.getByTestId("primary-contact-button"));
    expect(screen.queryByTestId("handover-dialog")).toBeNull();
  });
});

describe("HandoverChooser — many options", () => {
  const many = { ...base, locations: [point("a", "החקלאים באים", ["שלישי"]), point("b", "גבעת עדה", ["חמישי"])] };

  it("closed: the button carries the plain greeting and no dialog is shown", () => {
    render(<PrimaryContactButton producer={many} />);
    expect(screen.queryByTestId("handover-dialog")).toBeNull();
    expect(text()).not.toContain("אשמח להזמין");
  });

  it("open: one row per option, soonest first, each with its date", () => {
    render(<PrimaryContactButton producer={many} />);
    fireEvent.click(screen.getByTestId("primary-contact-button"));
    expect(screen.getByTestId("handover-dialog")).toBeInTheDocument();
    expect(screen.getByText("מאיפה נוח לכם לאסוף?")).toBeInTheDocument();
    const rows = screen.getAllByTestId("handover-option").map((r) => r.textContent);
    expect(rows).toEqual(["איסוף: גבעת עדהיום חמישי 26.11", "איסוף: החקלאים באיםיום שלישי 1.12"]);
  });

  it("a row opens WhatsApp naming that point and date", () => {
    render(<PrimaryContactButton producer={many} />);
    fireEvent.click(screen.getByTestId("primary-contact-button"));
    fireEvent.click(screen.getAllByTestId("handover-option")[1]);
    const href = decodeURIComponent(assign.mock.calls[0][0]);
    expect(href).toContain("wa.me/");
    expect(href).toContain("היי! הגעתי דרך מהמקור — משק 24\nאשמח להזמין לאיסוף ב״החקלאים באים״ ביום שלישי 1.12.");
    expect(screen.queryByTestId("handover-dialog")).toBeNull();
  });

  it("«לכתוב הודעה בלי לבחור» opens the plain greeting", () => {
    render(<PrimaryContactButton producer={many} />);
    fireEvent.click(screen.getByTestId("primary-contact-button"));
    fireEvent.click(screen.getByTestId("handover-skip"));
    const href = decodeURIComponent(assign.mock.calls[0][0]);
    expect(href).toContain("text=היי! הגעתי דרך מהמקור — משק 24");
    expect(href).not.toContain("אשמח להזמין");
  });
});

describe("HandoverChooser — the title says what is on offer", () => {
  it("a pickup point and a delivery zone: «איסוף או משלוח?», delivery row names the zone", () => {
    const p = {
      ...base,
      locations: [point("a", "החקלאים באים", ["שלישי"])],
      delivery_areas: [{ city: "נתניה", zone_name: "השרון", delivery_days: ["חמישי"] }],
    };
    render(<PrimaryContactButton producer={p} />);
    fireEvent.click(screen.getByTestId("primary-contact-button"));
    expect(screen.getByText("איסוף או משלוח?")).toBeInTheDocument();
    expect(screen.getByText("משלוח: השרון")).toBeInTheDocument();
    fireEvent.click(screen.getByText("משלוח: השרון"));
    expect(decodeURIComponent(assign.mock.calls[0][0])).toContain("אשמח להזמין משלוח ביום חמישי 26.11 (אזור השרון).");
  });
});

describe("HandoverChooser — where it does not apply", () => {
  const many = { locations: [point("a", "א", ["שלישי"]), point("b", "ב", ["חמישי"])] };

  it("a business whose button is a phone call never asks", () => {
    render(<PrimaryContactButton producer={{ ...base, ...many, primary_contact_method: "phone" }} />);
    fireEvent.click(screen.getByTestId("primary-contact-button"));
    expect(screen.queryByTestId("handover-dialog")).toBeNull();
  });

  it("a button with its own message keeps it and never asks", () => {
    render(<PrimaryContactButton producer={{ ...base, ...many }} waMessage="בעיה בהזמנה 12" track={false} />);
    expect(text()).toContain("text=בעיה בהזמנה 12");
    fireEvent.click(screen.getByTestId("primary-contact-button"));
    expect(screen.queryByTestId("handover-dialog")).toBeNull();
  });
});
