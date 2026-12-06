/**
 * MEH-4360 — «התאמה אישית». The data side (lib/personal-match.js): which
 * /producers query a set of answers becomes, what survives a stored value,
 * and the re-order with 0 / 1 / many matches. The sheet side
 * (PersonalMatchSheet.jsx): the allergen note, «אין», apply and clear.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, renderHook, act, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import PersonalMatchSheet from "@/components/PersonalMatchSheet";
import usePersonalMatch from "@/lib/use-personal-match";
import api from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import {
  cleanProfile,
  emptyProfile,
  matchParams,
  orderForMatch,
  saveProfile,
  STORAGE_KEY,
} from "@/lib/personal-match";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn().mockResolvedValue({ data: [] }) } }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

const p = (over) => ({ ...emptyProfile(), ...over });
const stored = () => cleanProfile(JSON.parse(localStorage.getItem(STORAGE_KEY)));

describe("matchParams — every answer is an existing listing filter", () => {
  it.each([
    ["delivery, no city", p({ receive: "delivery" }), { has_delivery: true }],
    ["pickup, no city", p({ receive: "pickup" }), { pickup_points: true }],
    ["both, no city", p({ diet: "vegan" }), { vegan: true }],
    ["delivery to a city", p({ city: "חיפה", receive: "delivery" }), { delivery_city: "חיפה" }],
    ["pickup in a city", p({ city: "חיפה", receive: "pickup" }), { cities: ["חיפה"], pickup_points: true }],
    ["both, a city", p({ city: "חיפה" }), { near_city: "חיפה" }],
    ["allergens", p({ allergens: ["peanuts", "sesame"] }), { allergen_free: ["peanuts", "sesame"] }],
  ])("%s", (_name, profile, expected) => {
    expect(matchParams(profile)).toEqual(expected);
  });
});

describe("cleanProfile — a stored value is untrusted", () => {
  it("drops what the quiz cannot offer", () => {
    expect(cleanProfile({ diet: "keto", allergens: ["peanuts", "gluten"], city: " חיפה ", receive: "drone" }))
      .toEqual({ diet: "", allergens: ["peanuts"], city: "חיפה", receive: "both" });
  });
  it("an answer-less profile is no profile", () => {
    expect(cleanProfile(emptyProfile())).toBeNull();
    expect(cleanProfile("x")).toBeNull();
  });
});

describe("storage", () => {
  beforeEach(() => localStorage.clear());
  it("round-trips, and saving nothing removes the key", () => {
    saveProfile(p({ diet: "vegan" }));
    expect(stored()).toEqual(p({ diet: "vegan" }));
    saveProfile(null);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
  it("an empty profile is not stored", () => {
    saveProfile(emptyProfile());
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});

describe("orderForMatch — re-order, never hide", () => {
  const items = ["a", "b", "c", "d"].map((id) => ({ id }));
  const ids = (list) => list.map((x) => x.id);
  const run = (hit, whole, matched = hit.map((id) => ({ id }))) =>
    ids(orderForMatch(items, { matched, matchIds: new Set(hit), whole }));

  it("0 matches: the list as it was", () => {
    expect(run([], false)).toEqual(["a", "b", "c", "d"]);
    expect(run([], true)).toEqual(["a", "b", "c", "d"]);
  });
  it("1 match moves first", () => {
    expect(run(["c"], false)).toEqual(["c", "a", "b", "d"]);
  });
  it("many keep their own order and nothing is dropped", () => {
    expect(run(["d", "b"], false)).toEqual(["b", "d", "a", "c"]);
  });
  it("whole catalogue: a match not loaded yet is shown first, never twice", () => {
    expect(run(["z", "b"], true, [{ id: "z" }, { id: "b" }])).toEqual(["z", "b", "a", "c", "d"]);
  });
});

function sheet(props = {}) {
  const onApply = vi.fn();
  const onClear = vi.fn();
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <PersonalMatchSheet open profile={null} onApply={onApply} onClear={onClear} onClose={() => {}} {...props} />
    </NextIntlClientProvider>,
  );
  return { onApply, onClear };
}

describe("PersonalMatchSheet", () => {
  it("shows the approved title and all four questions", () => {
    sheet();
    expect(screen.getByRole("heading", { name: "מה מתאים לך?" })).toBeTruthy();
    for (const q of ["יש העדפה תזונתית?", "יש אלרגיה שחשוב לדעת עליה?", "באיזה יישוב אתם גרים?", "איך נוח לכם לקבל?"]) {
      expect(screen.getAllByText(q).length).toBeGreaterThan(0);
    }
  });

  it("the allergen note appears only once an allergy is ticked; «אין» clears it", () => {
    sheet();
    expect(screen.queryByTestId("personal-match-allergen-note")).toBeNull();
    fireEvent.click(screen.getByLabelText("בוטנים"));
    expect(screen.getByTestId("personal-match-allergen-note").textContent)
      .toBe("המידע על אלרגנים הוא לפי הצהרת בית העסק. כדאי לוודא איתו לפני הזמנה.");
    fireEvent.click(screen.getByLabelText("אין"));
    expect(screen.queryByTestId("personal-match-allergen-note")).toBeNull();
  });

  it("«הצגת התוצאות» hands over the answers", () => {
    const { onApply } = sheet();
    fireEvent.click(screen.getByRole("radio", { name: "טבעוני" }));
    fireEvent.click(screen.getByLabelText("שומשום"));
    fireEvent.click(screen.getByRole("radio", { name: "איסוף עצמי" }));
    fireEvent.click(screen.getByRole("button", { name: "הצגת התוצאות" }));
    expect(onApply).toHaveBeenCalledWith({ diet: "vegan", allergens: ["sesame"], city: "", receive: "pickup" });
  });

  it("«ניקוי» shows only when answers are saved", () => {
    sheet();
    expect(screen.queryByRole("button", { name: "ניקוי" })).toBeNull();
  });

  it("opens with the saved answers and clears them", () => {
    const { onClear } = sheet({ profile: p({ diet: "gluten_free" }) });
    expect(screen.getByRole("radio", { name: "ללא גלוטן" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "ניקוי" }));
    expect(onClear).toHaveBeenCalled();
  });
});

describe("usePersonalMatch — the matched ids with 0 / 1 / many matches", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.get).mockReset();
    vi.mocked(trackEvent).mockReset();
  });

  it("no saved answers: no request and no match", () => {
    const { result } = renderHook(() => usePersonalMatch());
    expect(result.current.profile).toBeNull();
    expect(result.current.matchIds.size).toBe(0);
    expect(api.get).not.toHaveBeenCalled();
  });

  it.each([
    ["0 matches", [], []],
    ["1 match", [{ id: "a" }], ["a"]],
    ["many matches", [{ id: "a" }, { id: "b" }, { id: "c" }], ["a", "b", "c"]],
  ])("%s", async (_name, data, ids) => {
    vi.mocked(api.get).mockResolvedValue({ data });
    const { result } = renderHook(() => usePersonalMatch());
    act(() => result.current.apply(p({ diet: "vegan", allergens: ["sesame"] })));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    expect(api.get.mock.calls[0][1].params).toMatchObject({ vegan: true, allergen_free: ["sesame"] });
    await waitFor(() => expect([...result.current.matchIds]).toEqual(ids));
  });

  it("a failed read marks nothing and keeps the answers", async () => {
    vi.mocked(api.get).mockRejectedValue(new Error("network"));
    const { result } = renderHook(() => usePersonalMatch());
    act(() => result.current.apply(p({ diet: "vegan" })));
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(result.current.matchIds.size).toBe(0);
    expect(result.current.profile?.diet).toBe("vegan");
  });

  it("the analytics event carries no answer", () => {
    vi.mocked(api.get).mockResolvedValue({ data: [] });
    const { result } = renderHook(() => usePersonalMatch());
    act(() => result.current.apply(p({ diet: "vegan", allergens: ["milk"], city: "חיפה" })));
    expect(trackEvent).toHaveBeenCalledWith("personal_match_apply");
    expect(vi.mocked(trackEvent).mock.calls[0]).toHaveLength(1);
  });

  it("clear forgets the answers and the matches", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: [{ id: "a" }] });
    const { result } = renderHook(() => usePersonalMatch());
    act(() => result.current.apply(p({ diet: "vegan" })));
    await waitFor(() => expect(result.current.matchIds.has("a")).toBe(true));
    act(() => result.current.clear());
    expect(result.current.profile).toBeNull();
    expect(result.current.matchIds.size).toBe(0);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
