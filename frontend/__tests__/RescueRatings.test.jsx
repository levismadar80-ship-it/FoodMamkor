// MEH-4467: the owner's summary of bag ratings. States: not read, 0, 1, many.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";

import RescueRatings from "@/components/dashboard/RescueRatings";
import he from "../messages/he.json";
import { renderHe } from "./helpers/render-with-he";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get } }));

const text = he.rescue.dashboard.ratings;
const answer = (/** @type {any} */ data) => get.mockResolvedValueOnce({ data });
const counts = (/** @type {Record<string, number>} */ given) => ({ 5: 0, 4: 0, 3: 0, 2: 0, 1: 0, ...given });

beforeEach(() => {
  get.mockReset();
});

describe("the owner's bag ratings", () => {
  it("no ratings: nothing on the screen", async () => {
    answer({ count: 0, average: null, counts: counts({}), contents: {} });
    const { container } = renderHe(<RescueRatings />);
    await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/me/rescue/ratings"));
    expect(container).toBeEmptyDOMElement();
  });

  it("one rating of one star is there, and no tags line without tags", async () => {
    answer({ count: 1, average: 1, counts: counts({ 1: 1 }), contents: {} });
    renderHe(<RescueRatings />);
    expect((await screen.findByTestId("rescue-ratings-few")).textContent).toBe("דירוג אחד");
    expect(screen.queryByTestId("rescue-ratings-average")).toBeNull();
    expect(screen.getByLabelText("1 מתוך 5 · דירוג אחד")).toBeInTheDocument();
    expect(screen.queryByTestId("rescue-ratings-contents")).toBeNull();
    expect(screen.queryByTestId("rescue-ratings-written")).toBeNull();
    expect(screen.getByText(text.note)).toBeInTheDocument();
  });

  it("many: the average, every star, and what was in the bags", async () => {
    answer({ count: 12, average: 4.3, counts: counts({ 5: 8, 4: 3, 1: 1 }), contents: { bread: 9, pastry: 4 }, written: ["לחם שאור", "שתי חלות"] });
    renderHe(<RescueRatings />);
    expect((await screen.findByTestId("rescue-ratings-average")).textContent).toContain("4.3 (12)");
    expect(screen.queryByTestId("rescue-ratings-few")).toBeNull();
    expect(screen.getByLabelText("5 מתוך 5 · 8 דירוגים")).toBeInTheDocument();
    expect(screen.getByTestId("rescue-ratings-contents").textContent).toBe("מה היה בסלים: לחם (9), מאפים (4)");
    expect(screen.getAllByRole("listitem").slice(-2).map((li) => li.textContent)).toEqual(["לחם שאור", "שתי חלות"]);
  });

  it("a failed read says so, and the retry reads again", async () => {
    get.mockRejectedValueOnce(new Error("down"));
    renderHe(<RescueRatings />);
    const box = await screen.findByTestId("rescue-ratings-error");
    expect(box.textContent).toContain(text.load_failed);
    answer({ count: 1, average: 5, counts: counts({ 5: 1 }), contents: {} });
    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByTestId("rescue-ratings")).toBeInTheDocument();
  });
});
