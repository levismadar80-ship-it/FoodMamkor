/**
 * MEH-3637 — the town field on /en is typed in English. The field shows what
 * was typed; the value handed out is always the stored Hebrew town, because
 * filters, forms and addresses compare on it. The /he control pins that a
 * Hebrew page behaves as before.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, act, screen } from "@testing-library/react";
import { useState } from "react";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import he from "../messages/he.json";
import placeNames from "@/data/place-names-en.json";
import { PlaceNamesContext } from "@/lib/place-names-context";
import api from "@/lib/api";
import CitySearch from "@/components/CitySearch";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

function Field({ initial = "", locale = "en", onChange }) {
  const [city, setCity] = useState(initial);
  return (
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he}>
      <PlaceNamesContext.Provider value={locale === "en" ? placeNames.places : null}>
        <CitySearch
          id="cs"
          label="Town"
          value={city}
          onChange={(v, meta) => {
            setCity(v);
            onChange?.(v, meta);
          }}
        />
        {/* eslint-disable-next-line design-system/no-html-button -- a test double, not a control on the site */}
        <button type="button" onClick={() => setCity("")}>reset</button>
      </PlaceNamesContext.Provider>
    </NextIntlClientProvider>
  );
}

const input = () => screen.getByRole("combobox");
const options = () => screen.queryAllByRole("option").map((o) => o.textContent);
const type = (text) => fireEvent.change(input(), { target: { value: text } });
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(300); });

beforeEach(() => {
  vi.useFakeTimers();
  api.get.mockReset().mockResolvedValue({ data: [] });
});
afterEach(() => vi.useRealTimers());

describe("the town field on /en", () => {
  it("offers a town by the start of its English name", () => {
    render(<Field />);
    type("Haif");
    expect(options()).toEqual(["Haifa חיפה"]);
  });

  it("offers nothing for a name no town has", async () => {
    render(<Field />);
    type("Xyzzy");
    await settle();
    expect(options()).toEqual([]);
  });

  it("hands out the stored town for a fully typed name and keeps the typed text", () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);
    type("haifa");
    expect(onChange).toHaveBeenLastCalledWith("חיפה", { known: true });
    expect(input()).toHaveValue("haifa");
    // and the next key still edits the typed text
    type("haif");
    expect(onChange).toHaveBeenLastCalledWith("haif", { known: false });
    expect(input()).toHaveValue("haif");
  });

  it("shows a picked town in English and hands out the Hebrew", () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);
    type("Haif");
    fireEvent.mouseDown(screen.getByRole("option"));
    expect(onChange).toHaveBeenLastCalledWith("חיפה", { known: true });
    expect(input()).toHaveValue("Haifa");
  });

  it("offers what the server read from another spelling", async () => {
    api.get.mockResolvedValue({ data: ["פתח תקווה"] });
    render(<Field />);
    type("Petach");
    await settle();
    expect(api.get).toHaveBeenCalledWith("/cities", { params: { q: "Petach" } });
    expect(options()).toEqual(["Petah Tikva פתח תקווה"]);
  });

  it.each([["Tel Aviv", "תל אביב-יפו"], ["Akko", "עכו"]])("leaving the field after %s hands out the one town the server offered", async (typed, stored) => {
    api.get.mockResolvedValue({ data: [stored] });
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);
    type(typed);
    expect(onChange).toHaveBeenLastCalledWith(typed, { known: false });
    await settle();
    expect(options()).toHaveLength(1);
    fireEvent.blur(input());
    expect(onChange).toHaveBeenLastCalledWith(stored, { known: true });
    expect(input()).toHaveValue(placeNames.places[stored.replace("-", " ")]);
  });

  it("leaving the field with several towns offered changes nothing", () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);
    type("Kiryat");
    expect(options().length).toBeGreaterThan(1);
    fireEvent.blur(input());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(input()).toHaveValue("Kiryat");
  });

  it("shows a saved town in English, and empties when the page clears it", () => {
    render(<Field initial="חיפה" />);
    expect(input()).toHaveValue("Haifa");
    fireEvent.click(screen.getByText("reset"));
    expect(input()).toHaveValue("");
  });

  it("still finds a town typed in Hebrew", () => {
    render(<Field />);
    type("חיפ");
    expect(options()).toEqual(["Haifa חיפה"]);
  });
});

describe("control: /he is as before", () => {
  it("shows and hands out the Hebrew typed", () => {
    const onChange = vi.fn();
    render(<Field locale="he" onChange={onChange} />);
    type("חיפה");
    expect(onChange).toHaveBeenLastCalledWith("חיפה", { known: true });
    expect(input()).toHaveValue("חיפה");
    expect(options()).toEqual(["חיפה"]);
  });
});
