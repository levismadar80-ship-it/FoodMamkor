/**
 * MEH-4571 — «נפתח בקרוב» on the dashboard availability card.
 * Hidden behind one link for every business that is already open (Sapir:
 * easy, and only where it is relevant); a saved future date shows the field.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { pickDate, dateValue } from "./helpers/pick-date";

const put = vi.fn(() => Promise.resolve({ data: {} }));
vi.mock("@/lib/api", () => ({ default: { put: (...a) => put(...a) } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next-intl", () => {
  const t = (key) => key;
  return { useTranslations: () => t, useLocale: () => "he" };
});
vi.mock("@/lib/use-israel-today", () => ({ useNow: () => new Date("2027-01-10T10:00:00Z") }));

import OpeningDateField from "@/components/dashboard/OpeningDateField";

beforeEach(() => put.mockClear());

describe("OpeningDateField", () => {
  it("closed: an open business sees only the link, no field", () => {
    render(<OpeningDateField openingDate={null} />);
    expect(screen.getByRole("button", { name: /opening_date_reveal/ })).toBeInTheDocument();
    expect(screen.queryByLabelText(/opening_date_label/)).not.toBeInTheDocument();
  });

  it("a past opening date counts as open: link only", () => {
    render(<OpeningDateField openingDate="2026-12-01" />);
    expect(screen.queryByLabelText(/opening_date_label/)).not.toBeInTheDocument();
  });

  it("open: the link reveals the field; saving PUTs the date", async () => {
    const onSaved = vi.fn();
    render(<OpeningDateField openingDate={null} onSaved={onSaved} />);
    fireEvent.click(screen.getByRole("button", { name: /opening_date_reveal/ }));
    const input = screen.getByLabelText(/opening_date_label/);
    // The calendar offers nothing before today (was the native field's min).
    fireEvent.click(input);
    const day = (n) => within(screen.getByRole("dialog")).getAllByRole("button", { name: new RegExp(`, ${n} בינואר 2027$`) })[0];
    expect(day(9)).toBeDisabled();
    expect(day(10)).not.toBeDisabled();
    pickDate(input, "2027-02-01");
    fireEvent.click(screen.getByRole("button", { name: /vacation_confirm/ }));
    await waitFor(() => expect(put).toHaveBeenCalledWith("/producers/me", { opening_date: "2027-02-01", seen: { opening_date: null } }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("2027-02-01"));
  });

  it("a saved future date shows the field at once; removing it PUTs null", async () => {
    const onSaved = vi.fn();
    render(<OpeningDateField openingDate="2027-02-01" onSaved={onSaved} />);
    expect(dateValue(screen.getByLabelText(/opening_date_label/))).toBe("2027-02-01");
    fireEvent.click(screen.getByRole("button", { name: /opening_date_remove/ }));
    await waitFor(() => expect(put).toHaveBeenCalledWith("/producers/me", { opening_date: null, seen: { opening_date: "2027-02-01" } }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(null));
  });

  it("saving with an empty date asks for one and sends nothing", () => {
    render(<OpeningDateField openingDate={null} />);
    fireEvent.click(screen.getByRole("button", { name: /opening_date_reveal/ }));
    fireEvent.click(screen.getByRole("button", { name: /vacation_confirm/ }));
    expect(put).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/opening_date_required/);
  });
});
