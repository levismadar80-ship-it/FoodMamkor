// MEH-4802: people who joined a group buy off the site. The owner types them on
// her card (saved at once, asked about first when they cross the goal), and
// every customer count includes them.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import GroupBuyOutsideCounts from "@/components/group-buy/GroupBuyOutsideCounts";
import { groupBuyJoined } from "@/lib/group-buy-progress";
import { buildGroupBuyJsonLd } from "@/lib/seo";
import { showToast } from "@/lib/toast";
import api from "@/lib/api";

vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api", () => ({ default: { patch: vi.fn() } }));

const GB = {
  id: "gb-1", status: "open", min_participants: 5, max_participants: null, max_units: null,
  commits_count: 2, units_total: 4, outside_participants: 0, outside_units: 0,
};
const onSaved = vi.fn();
const show = (over) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <GroupBuyOutsideCounts gb={{ ...GB, ...over }} onSaved={onSaved} />
    </NextIntlClientProvider>
  );
const type = (label, n) => {
  const field = screen.getByLabelText(label);
  fireEvent.change(field, { target: { value: String(n) } });
  fireEvent.blur(field);
  return field;
};
const PEOPLE = "הצטרפו בטלפון או בוואטסאפ";
const UNITS = "יחידות שהוזמנו בטלפון או בוואטסאפ";

beforeEach(() => {
  vi.clearAllMocks();
  api.patch.mockImplementation((_url, body) => Promise.resolve({ data: body }));
});

describe("GroupBuyOutsideCounts", () => {
  // MEH-4821: the sentence names how many joined on the site, so it is on each card.
  it.each([
    [0, "גם הלקוחות רואים את המספר."],
    [1, "מתווספים לאחד שהצטרף באתר. גם הלקוחות רואים את המספר."],
    [2, "מתווספים ל-2 שהצטרפו באתר. גם הלקוחות רואים את המספר."],
    [7, "מתווספים ל-7 שהצטרפו באתר. גם הלקוחות רואים את המספר."],
  ])("says what the number is added to: %i joined on the site", (commits_count, hint) => {
    show({ commits_count });
    expect(screen.getByLabelText(PEOPLE)).toHaveAccessibleDescription(expect.stringContaining(hint));
  });

  it("saves a number below the goal at once", async () => {
    show({});
    type(PEOPLE, 2);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith("/group-buys/gb-1/settings", { outside_participants: 2 });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks before the number takes the group to its goal, and saves on yes", async () => {
    show({});
    type(PEOPLE, 3);
    expect(await screen.findByText("הקבוצה תגיע ליעד. לשמור את המספר?")).toBeInTheDocument();
    expect(screen.getByText(/מי שהצטרפו דרך האתר יקבלו על כך מייל/)).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("group-buy-outside-confirm"));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/group-buys/gb-1/settings", { outside_participants: 3 }));
  });

  it("keeps the Enter that saved from pressing the dialog's button", async () => {
    show({});
    const field = screen.getByLabelText(PEOPLE);
    field.focus();
    fireEvent.change(field, { target: { value: "3" } });
    // false = default prevented, so the browser sends no key press to «חזרה».
    expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
    expect(await screen.findByTestId("group-buy-outside-dialog")).toBeInTheDocument();
  });

  it("puts the number back, unsaved, on «חזרה»", async () => {
    show({ status: "funded", outside_participants: 3 });
    const field = type(PEOPLE, 1);
    expect(await screen.findByText("הקבוצה תרד מתחת ליעד. לשמור את המספר?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("חזרה"));
    await waitFor(() => expect(field).toHaveValue(3));
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("does not promise an email when nobody joined on the site", async () => {
    show({ commits_count: 0 });
    type(PEOPLE, 5);
    await screen.findByText("הקבוצה תגיע ליעד. לשמור את המספר?");
    expect(screen.queryByText(/יקבלו על כך מייל/)).toBeNull();
  });

  it("holds each number to the places left, and shows units only with a units cap", async () => {
    show({ max_participants: 6, max_units: 10, min_participants: 20 });
    type(PEOPLE, 50);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/group-buys/gb-1/settings", { outside_participants: 4 }));
    type(UNITS, 50);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/group-buys/gb-1/settings", { outside_units: 6 }));
  });

  it("keeps the units field when the cap was removed after units were written down", () => {
    show({ max_units: null, outside_units: 7 });
    expect(screen.getByLabelText(UNITS).value).toBe("7");
  });

  it("has no units field and no «of N» in a group with no caps", () => {
    show({});
    expect(screen.queryByLabelText(UNITS)).toBeNull();
    expect(screen.queryByText(/^מתוך/)).toBeNull();
  });

  it("shows the server's words when a save is refused", async () => {
    const detail = "ב-24 השעות שלפני המועד האחרון אי אפשר להוריד את הקבוצה מתחת ליעד";
    api.patch.mockRejectedValue({ response: { data: { detail } } });
    show({ outside_participants: 1 });
    const field = type(PEOPLE, 0);
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith(detail));
    expect(field).toHaveValue(1);
  });
});

describe("what customers count", () => {
  it("adds both kinds of people, and treats a missing number as none", () => {
    expect(groupBuyJoined({ commits_count: 2, outside_participants: 3 })).toBe(5);
    expect(groupBuyJoined({ commits_count: 2 })).toBe(2);
  });

  it("a group filled off the site is sold out for Google", () => {
    const gb = {
      id: "g", title: "קמח", status: "open", deadline: "2099-01-01T00:00:00",
      price_per_unit_group: 10, price_per_unit_regular: 12, max_participants: 5, commits_count: 2,
    };
    expect(JSON.stringify(buildGroupBuyJsonLd({ ...gb, outside_participants: 3 }))).toMatch(/SoldOut|OutOfStock/);
    expect(JSON.stringify(buildGroupBuyJsonLd({ ...gb, outside_participants: 2 }))).toMatch(/InStock/);
  });
});
