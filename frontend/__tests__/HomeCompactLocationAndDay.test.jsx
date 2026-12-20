import { NextIntlClientProvider } from "next-intl";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
    const button = screen.getByRole("button", { name: "איפה אתם? זכרון יעקב" });
    expect(button).not.toHaveTextContent("עיר שמורה");
    expect(button).toHaveAttribute("aria-haspopup", "dialog");
    expect(button).not.toHaveAttribute("data-active");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(button);
    expect(onPickCity).toHaveBeenCalledOnce();
  });

  it("keeps two selected days visible and clears only the day filter", () => {
    const onClearDays = vi.fn();
    const view = (days) => wrap(<HomeDayFilter city="חיפה" days={days}
      onSelectDay={() => {}} onClearDays={onClearDays} autoOpen />);
    const { rerender } = render(view(["חמישי", "שישי"]));
    expect(screen.getByTestId("delivery-day-pill-חמישי")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("delivery-day-pill-שישי")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByTestId("delivery-day-clear"));
    expect(onClearDays).toHaveBeenCalledOnce();
    rerender(view([]));
    expect(screen.getByTestId("delivery-day-panel-hint")).toHaveTextContent("חיפה");
    expect(screen.getByTestId("delivery-day-pill-שישי")).toHaveAttribute("aria-pressed", "false");
  });

  it("offers one city-and-delivery control, explicit near me and then weekday refinement", () => {
    const onSelectCity = vi.fn();
    const onNearMe = vi.fn(() => new Promise(() => {}));
    const wrapPanel = (city) => wrap(<HomeDayFilter city={city} days={[]}
      onSelectDay={() => {}} onClearDays={() => {}} onSelectCity={onSelectCity} onNearMe={onNearMe} combined />);
    const { rerender } = render(wrapPanel(""));
    const cityInput = screen.getByRole("textbox", { name: he.home.location.city });
    expect(screen.queryByTestId("delivery-day-chip")).not.toBeInTheDocument();
    expect(onNearMe).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("home-delivery-near-me"));
    expect(onNearMe).toHaveBeenCalledOnce();
    fireEvent.change(cityInput, { target: { value: "חיפה" } });
    fireEvent.keyDown(cityInput, { key: "Enter" });
    expect(onSelectCity).toHaveBeenCalledWith("חיפה");
    rerender(wrapPanel("חיפה"));
    const day = screen.getByRole("button", { name: "יום משלוח: אין העדפה" });
    expect(day).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("delivery-day-pill-שישי")).not.toBeInTheDocument();
    fireEvent.click(day);
    expect(screen.getByTestId("delivery-day-pill-שישי")).toBeVisible();
  });

  it("offers four shortcuts, including the saved city, and uses the delivery city handler", () => {
    const onSelectCity = vi.fn();
    const view = (city) => wrap(<HomeDayFilter city={city} days={[]} combined
      savedCity="זכרון יעקב" onSelectCity={onSelectCity} />);
    const { rerender } = render(view(""));
    const shortcuts = screen.getByTestId("home-city-shortcuts");
    expect(within(shortcuts).getAllByRole("button")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "זכרון יעקב" }));
    expect(onSelectCity).toHaveBeenCalledWith("זכרון יעקב");
    rerender(view("זכרון יעקב"));
    expect(screen.queryByTestId("home-city-shortcuts")).not.toBeInTheDocument();
    expect(screen.getByTestId("delivery-day-chip")).toHaveFocus();
    expect(screen.getByTestId("delivery-day-chip")).toHaveAttribute("aria-expanded", "false");
  });

  it.each(["denied", "failed"])("keeps the city picker usable when GPS is %s", async (result) => {
    const onNearMeSuccess = vi.fn();
    render(wrap(<HomeDayFilter city="חיפה" days={["שישי"]} combined
      onNearMe={vi.fn().mockResolvedValue(result)} onNearMeSuccess={onNearMeSuccess} />));
    fireEvent.click(screen.getByTestId("home-delivery-near-me"));
    await screen.findByText(he.modals.location[result === "denied" ? "geo_denied" : "geo_failure"]);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    expect(screen.getByRole("textbox")).toBeEnabled();
    expect(screen.getByTestId("delivery-day-chip")).toHaveTextContent("שישי");
    fireEvent.click(screen.getByTestId("delivery-day-chip"));
    expect(screen.getByTestId("delivery-day-pill-שישי")).toHaveAttribute("aria-pressed", "true");
    expect(onNearMeSuccess).not.toHaveBeenCalled();
  });

  it("closes only on success and does not start a duplicate request", async () => {
    let finish;
    const onNearMe = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    const onNearMeSuccess = vi.fn();
    render(wrap(<HomeDayFilter city="" days={[]} combined
      onNearMe={onNearMe} onNearMeSuccess={onNearMeSuccess} />));
    const button = screen.getByTestId("home-delivery-near-me");
    fireEvent.click(button);
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onNearMe).toHaveBeenCalledOnce();
    expect(onNearMeSuccess).not.toHaveBeenCalled();
    finish("ok");
    await waitFor(() => expect(onNearMeSuccess).toHaveBeenCalledOnce());
  });

  it("cancels a pending fix when the picker is dismissed", () => {
    const onNearMe = vi.fn(() => new Promise(() => {}));
    const { unmount } = render(wrap(<HomeDayFilter city="" days={[]} combined onNearMe={onNearMe} />));
    fireEvent.click(screen.getByTestId("home-delivery-near-me"));
    const { signal } = onNearMe.mock.calls[0][0];
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it("keeps the selected days visible without expanding, and Escape closes just the picker", () => {
    const onClose = vi.fn();
    render(wrap(<FilterSheet open onClose={onClose} chips={[]} chipState={{}} onToggleChip={() => {}}
      resultCount={null} serviceExtra={<HomeDayFilter city="חיפה" days={["שלישי", "שישי"]} combined />} />));
    const chip = screen.getByRole("button", { name: "יום משלוח: שלישי · שישי" });
    expect(screen.queryByTestId("delivery-day-panel")).not.toBeInTheDocument();
    fireEvent.click(chip);
    const day = screen.getByTestId("delivery-day-pill-שישי");
    expect(day).toHaveAttribute("aria-pressed", "true");
    day.focus();
    fireEvent.keyDown(day, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByTestId("delivery-day-panel")).not.toBeInTheDocument();
    expect(chip).toHaveFocus();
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
