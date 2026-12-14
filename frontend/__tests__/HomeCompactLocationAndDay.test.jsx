import { NextIntlClientProvider } from "next-intl";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import HomeDayFilter from "@/app/[locale]/home/HomeDayFilter";
import HomeLocationControl from "@/app/[locale]/home/HomeLocationControl";
import FilterSheet from "@/components/FilterSheet";
import he from "../messages/he.json";

vi.mock("@/components/CitySearch", () => ({
  default: ({ label, value, onChange, onSubmit }) => (
    <label>{label}<input value={value} onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Enter") onSubmit(e.currentTarget.value); }} /></label>
  ),
}));

const wrap = (node) => <NextIntlClientProvider locale="he" messages={he}>{node}</NextIntlClientProvider>;

describe("compact home location and day options", () => {
  it("shows one location entrance, with a saved city not mistaken for an active filter", () => {
    const onPickCity = vi.fn();
    render(wrap(<HomeLocationControl userCity="זכרון יעקב" onPickCity={onPickCity} />));
    const button = screen.getByRole("button", { name: "לאן? זכרון יעקב" });
    expect(button).not.toHaveTextContent("עיר שמורה");
    expect(button).toHaveAttribute("aria-haspopup", "dialog");
    expect(button).not.toHaveAttribute("data-active");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(button);
    expect(onPickCity).toHaveBeenCalledOnce();
  });

  it("selects a missing city inside the one filter dialog and then selects a day", () => {
    const onSelectCity = vi.fn();
    const onSelectDay = vi.fn();
    const view = (city = "") => wrap(
      <FilterSheet open onClose={() => {}} chips={[]} chipState={{}} onToggleChip={() => {}} resultCount={null}
        serviceExtra={<HomeDayFilter city={city} days={[]} onSelectDay={onSelectDay} onSelectCity={onSelectCity} />} />,
    );
    const { rerender } = render(view());
    fireEvent.click(screen.getByTestId("delivery-day-chip"));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    const input = screen.getByRole("textbox", { name: he.home.producers.day_choose_city });
    expect(input).toHaveFocus();
    expect(screen.getByTestId("home-sheet-day").parentElement?.parentElement).toHaveTextContent(he.filters.sheet.group_service);
    fireEvent.change(input, { target: { value: " חיפה " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelectCity).toHaveBeenCalledWith("חיפה");
    expect(screen.getByTestId("delivery-day-chip")).toHaveFocus();
    expect(onSelectDay).not.toHaveBeenCalled();
    rerender(view("חיפה"));
    fireEvent.click(screen.getByTestId("delivery-day-chip"));
    fireEvent.click(screen.getByTestId("delivery-day-pill-שישי"));
    expect(onSelectDay).toHaveBeenCalledWith("שישי");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("button", { name: he.filters.sheet.apply_no_count })).toBeInTheDocument();
  });
});
