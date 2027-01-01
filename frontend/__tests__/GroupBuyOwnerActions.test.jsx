import { describe, it, expect, vi, beforeEach } from "vitest";
import { uuidFor } from "./helpers/contract-row";
import { render, screen, waitFor, fireEvent, within, act } from "@testing-library/react";

// MEH-2435 (chunk 3) — the owner's action buttons on /producer/dashboard/group-buys.
//
// Each card shows only the moves its state allows (mirrors OWNER_TRANSITIONS
// in backend/app/routers/group_buys.py):
//   open, before deadline → cancel
//   open, past deadline   → close
//   funded                → deliver + cancel
//   cancelled / fulfilled → nothing
// Every move goes through a confirm dialog; only its confirm button sends the
// PATCH. Matrix covered: 0 / 1 / many cards × dialog closed / open.

vi.mock("next-intl", () => ({
  useTranslations: (ns) => {
    const t = (key, vals) => (vals ? `${ns}.${key}:${JSON.stringify(vals)}` : `${ns}.${key}`);
    t.rich = (key) => `${ns}.${key}`;
    t.raw = (key) => `${ns}.${key}`;
    return t;
  },
  useLocale: () => "he",
}));

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));

const stableUser = { id: "u1", role: "producer" };
vi.mock("@/lib/auth-context", () => {
  const useAuth = () => ({ user: stableUser, loading: false });
  return { useAuth, useOptionalAuth: useAuth };
});

const captureMessage = vi.fn();
// MEH-4277: app code reports through the lazy wrapper, not the SDK.
vi.mock("@/lib/sentry-capture", () => ({ captureMessage: (...a) => captureMessage(...a) }));

const toastSuccess = vi.fn();
vi.mock("@/lib/toast", () => ({
  showToast: { success: (...a) => toastSuccess(...a), error: vi.fn(), info: vi.fn() },
}));

const FUTURE = "2099-01-01T09:00:00Z";
const PAST = "2020-01-01T09:00:00Z";

// MEH-1748: the page parses each row with the generated GroupBuyOut, so ids
// are real UUIDs; tests keep short names and `uuidFor` maps them.
const groupBuy = (over = {}) => {
  const row = {
    id: "gb1",
    producer_id: "p1",
    title: "ארגז ירקות שבועי",
    product_name: "ארגז ירקות",
    status: "open",
    price_per_unit_group: "80.00",
    price_per_unit_regular: "100.00",
    commits_count: 2,
    min_participants: 5,
    deadline: FUTURE,
    created_at: "2026-07-01T09:00:00Z",
    ...over,
  };
  return { ...row, id: uuidFor(row.id), producer_id: uuidFor(row.producer_id) };
};

const fixture = { groupBuys: [] };
const getFails = { groupBuys: false };
const patch = vi.fn();
const get = vi.fn((url) => {
  if (url === "/producers/me/dashboard") {
    return Promise.resolve({ data: { producer: { id: "p1", city: "חדרה", status: "approved" } } });
  }
  if (url === "/producers/me/group-buys") {
    return getFails.groupBuys
      ? Promise.reject(new Error("network"))
      : Promise.resolve({ data: fixture.groupBuys });
  }
  return Promise.resolve({ data: [] });
});

vi.mock("@/lib/api", () => ({
  default: {
    get: (...a) => get(...a),
    post: vi.fn().mockResolvedValue({ data: {} }),
    patch: (...a) => patch(...a),
  },
}));

import ProducerGroupBuysPage from "@/app/[locale]/producer/dashboard/group-buys/page";

const A = "group_buys.dashboard.actions";

async function renderWith(items) {
  fixture.groupBuys = items;
  render(<ProducerGroupBuysPage />);
  if (items.length) await screen.findAllByTestId("manage-group-buy-card");
  else await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/me/group-buys"));
}

const actionIds = (card) =>
  within(card)
    .queryAllByRole("button")
    .map((b) => b.getAttribute("data-testid"))
    // MEH-3592: the card also carries the settings disclosure; only state moves count here.
    .filter((id) => id?.startsWith("group-buy-action-"));

// MEH-4821: a card shows one button; every other move is in its ⋮. The moves of a card = its buttons, then its menu items as menu:<key>.
const VIEW = "menu:group_buys.dashboard.view_public";
const menuOf = (card) => within(card).queryByRole("button", { name: /dashboard\.producer\.questions\.menu_aria/ });
const moves = (card) => {
  const ids = actionIds(card);
  const trigger = menuOf(card);
  if (!trigger) return ids;
  fireEvent.click(trigger);
  const items = screen.getAllByRole("menuitem").map((m) => `menu:${m.textContent.replace(`${A}.`, "")}`);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  return [...ids, ...items];
};

// MEH-4821: «ביטול הקבוצה» is always in the card's ⋮. Returns the ⋮, which is
// where focus comes back to.
const pressCancel = (card = screen.getAllByTestId("manage-group-buy-card")[0]) => {
  const trigger = menuOf(card);
  fireEvent.click(trigger);
  fireEvent.click(screen.getByTestId("group-buy-action-cancel"));
  return trigger;
};

beforeEach(() => {
  get.mockClear();
  patch.mockReset();
  toastSuccess.mockReset();
  captureMessage.mockReset();
  getFails.groupBuys = false;
});

describe("which buttons each card shows", () => {
  it("open before the deadline: the public page, cancel in the ⋮", async () => {
    await renderWith([groupBuy()]);
    const [card] = screen.getAllByTestId("manage-group-buy-card");
    expect(within(card).getByRole("link", { name: /view_public/ })).toBeInTheDocument();
    expect(moves(card)).toEqual(["menu:cancel"]);
  });

  it("open past the deadline: close, the public page in the ⋮", async () => {
    await renderWith([groupBuy({ deadline: PAST })]);
    const [card] = screen.getAllByTestId("manage-group-buy-card");
    expect(within(card).queryByRole("link", { name: /view_public/ })).toBeNull();
    expect(moves(card)).toEqual(["group-buy-action-close", VIEW]);
  });

  it("funded: deliver, the rest in the ⋮", async () => {
    await renderWith([groupBuy({ status: "funded", commits_count: 6 })]);
    const [card] = screen.getAllByTestId("manage-group-buy-card");
    expect(moves(card)).toEqual(["group-buy-action-deliver", VIEW, "menu:cancel"]);
  });

  it.each(["cancelled", "fulfilled"])("%s: no action row at all", async (status) => {
    await renderWith([groupBuy({ status })]);
    const [card] = screen.getAllByTestId("manage-group-buy-card");
    expect(within(card).queryByTestId("group-buy-actions")).toBeNull();
  });

  // MEH-4467: the move shares its row with the public-page link; a card with
  // no move keeps the link beside the deadline.
  it("the public-page link sits in the action row when there is one", async () => {
    await renderWith([groupBuy({ id: "a" }), groupBuy({ id: "b", status: "cancelled" })]);
    const rows = screen.getAllByTestId("group-buy-actions");
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByRole("link", { name: /view_public/ })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /view_public/ })).toHaveLength(2);
  });

  it("no group buys: no action row and no dialog", async () => {
    await renderWith([]);
    expect(screen.queryByTestId("group-buy-actions")).toBeNull();
    expect(screen.queryByTestId("group-buy-action-dialog")).toBeNull();
  });

  it("many cards: each gets the buttons of its own state", async () => {
    await renderWith([
      groupBuy({ id: "a" }),
      groupBuy({ id: "b", status: "funded", commits_count: 6 }),
      groupBuy({ id: "c", status: "fulfilled" }),
      groupBuy({ id: "d", deadline: PAST }),
    ]);
    const cards = screen.getAllByTestId("manage-group-buy-card");
    // Drawn in the page's order: what waits for her first, the finished one last.
    expect(cards.map((card) => [card.dataset.groupBuyCard, moves(card)])).toEqual([
      [uuidFor("d"), ["group-buy-action-close", VIEW]],
      [uuidFor("b"), ["group-buy-action-deliver", VIEW, "menu:cancel"]],
      [uuidFor("a"), ["menu:cancel"]],
      [uuidFor("c"), []],
    ]);
  });
});

describe("the confirm dialog", () => {
  it("is closed until a button is pressed", async () => {
    await renderWith([groupBuy()]);
    expect(screen.queryByTestId("group-buy-action-dialog")).toBeNull();
  });

  it("cancel on an open group: title + body, no funded line", async () => {
    await renderWith([groupBuy()]);
    pressCancel();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(`${A}.cancel_title`);
    expect(dialog).toHaveTextContent(`${A}.cancel_body`);
    expect(within(dialog).getByTestId("group-buy-action-confirm")).toHaveTextContent(`${A}.cancel_confirm`);
    expect(screen.queryByTestId("group-buy-cancel-funded-note")).toBeNull();
  });

  it("cancel on a funded group adds how many joined", async () => {
    await renderWith([groupBuy({ status: "funded", commits_count: 6 })]);
    fireEvent.click(menuOf(screen.getByTestId("manage-group-buy-card")));
    fireEvent.click(screen.getByRole("menuitem", { name: `${A}.cancel` }));
    expect(screen.getByTestId("group-buy-cancel-funded-note")).toHaveTextContent(
      `${A}.cancel_funded_note:{"count":6}`,
    );
  });

  it("cancel from a funded card's ⋮: «חזרה» puts focus back on that ⋮, not the top of the page", async () => {
    await renderWith([groupBuy({ status: "funded", commits_count: 6 })]);
    const trigger = menuOf(screen.getByTestId("manage-group-buy-card"));
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: `${A}.cancel` }));
    expect(screen.getByRole("dialog")).toHaveTextContent(`${A}.cancel_title`);
    fireEvent.click(screen.getByText(`${A}.back`));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("close and deliver show their own wording", async () => {
    await renderWith([groupBuy({ id: "a", deadline: PAST }), groupBuy({ id: "b", status: "funded", commits_count: 6 })]);
    fireEvent.click(screen.getByTestId("group-buy-action-close"));
    expect(screen.getByRole("dialog")).toHaveTextContent(`${A}.close_body`);
    fireEvent.click(screen.getByText(`${A}.back`));
    fireEvent.click(screen.getByTestId("group-buy-action-deliver"));
    expect(screen.getByRole("dialog")).toHaveTextContent(`${A}.deliver_body`);
  });

  it("«חזרה» closes it and sends nothing", async () => {
    await renderWith([groupBuy()]);
    pressCancel();
    fireEvent.click(screen.getByText(`${A}.back`));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(patch).not.toHaveBeenCalled();
  });

  it("focus starts on «חזרה», the safe choice", async () => {
    await renderWith([groupBuy()]);
    pressCancel();
    expect(screen.getByText(`${A}.back`)).toHaveFocus();
  });

  it("reopening after a 409 starts unlocked", async () => {
    patch.mockRejectedValueOnce({ response: { status: 409, data: { detail: "x" } } });
    await renderWith([groupBuy()]);
    pressCancel();
    fireEvent.click(screen.getByTestId("group-buy-action-confirm"));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByText(`${A}.back`));
    await screen.findByTestId("manage-group-buy-card");
    pressCancel();
    expect(screen.getByTestId("group-buy-action-confirm")).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Escape closes it and sends nothing", async () => {
    await renderWith([groupBuy()]);
    pressCancel();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(patch).not.toHaveBeenCalled();
  });
});

describe("confirming", () => {
  it.each([
    ["cancel", "cancelled", groupBuy(), "toast_cancelled"],
    ["close", "cancelled", groupBuy({ deadline: PAST }), "toast_cancelled"],
    ["deliver", "fulfilled", groupBuy({ status: "funded", commits_count: 6 }), "toast_fulfilled"],
  ])("%s sends PATCH status=%s and updates the card", async (action, target, gb, toast) => {
    patch.mockResolvedValue({ data: { detail: "סטטוס עודכן", status: target } });
    await renderWith([gb]);
    if (action === "cancel") pressCancel();
    else fireEvent.click(screen.getByTestId(`group-buy-action-${action}`));
    fireEvent.click(screen.getByTestId("group-buy-action-confirm"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(patch).toHaveBeenCalledTimes(1);
    // MEH-2489: the status the card showed rides along as expected_status.
    expect(patch).toHaveBeenCalledWith(`/group-buys/${gb.id}/status`, {
      status: target,
      expected_status: gb.status,
    });
    expect(toastSuccess).toHaveBeenCalledWith(`${A}.${toast}`);
    const [card] = screen.getAllByTestId("manage-group-buy-card");
    expect(card).toHaveTextContent(`group_buys.dashboard.status.${target}`);
    // Both final states: the action row is gone.
    expect(within(card).queryByTestId("group-buy-actions")).toBeNull();
  });

  it("acts on the card it was opened from, not its neighbour", async () => {
    patch.mockResolvedValue({ data: { detail: "ok", status: "cancelled" } });
    await renderWith([groupBuy({ id: "a" }), groupBuy({ id: "b" })]);
    const second = screen.getAllByTestId("manage-group-buy-card")[1];
    pressCancel(second);
    fireEvent.click(screen.getByTestId("group-buy-action-confirm"));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith(`/group-buys/${uuidFor("b")}/status`, {
        status: "cancelled",
        expected_status: "open",
      }),
    );
    const [first] = screen.getAllByTestId("manage-group-buy-card");
    expect(moves(first)).toEqual(["menu:cancel"]);
  });

  it("locks both buttons and ignores Escape while the request is in flight", async () => {
    let resolve;
    patch.mockReturnValue(new Promise((r) => { resolve = r; }));
    await renderWith([groupBuy()]);
    pressCancel();
    fireEvent.click(screen.getByTestId("group-buy-action-confirm"));
    const dialog = screen.getByRole("dialog");
    within(dialog).getAllByRole("button").forEach((b) => expect(b).toBeDisabled());
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async () => resolve({ data: { detail: "ok", status: "cancelled" } }));
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it("a 409 keeps the dialog open with the server's message, locks confirm and reloads the list", async () => {
    patch.mockRejectedValue({ response: { status: 409, data: { detail: "אי אפשר לשנות את קבוצת הרכישה למצב הזה" } } });
    await renderWith([groupBuy()]);
    const before = get.mock.calls.filter(([u]) => u === "/producers/me/group-buys").length;
    pressCancel();
    fireEvent.click(screen.getByTestId("group-buy-action-confirm"));
    expect(await screen.findByRole("alert")).toHaveTextContent("אי אפשר לשנות את קבוצת הרכישה למצב הזה");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    // Confirming again would only repeat the 409; «חזרה» stays usable.
    expect(screen.getByTestId("group-buy-action-confirm")).toBeDisabled();
    expect(screen.getByText(`${A}.back`)).toBeEnabled();
    await waitFor(() =>
      expect(get.mock.calls.filter(([u]) => u === "/producers/me/group-buys").length).toBe(before + 1),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});

describe("Rule 19: the list is validated per row", () => {
  it("drops a row with an unknown status and keeps the rest", async () => {
    await renderWith([groupBuy({ id: "ok" }), groupBuy({ id: "bad", status: "deleted", title: "שבורה" })]);
    const cards = screen.getAllByTestId("manage-group-buy-card");
    expect(cards).toHaveLength(1);
    expect(screen.queryByText("שבורה")).toBeNull();
  });
});

// MEH-2491 item 2: a dropped row is reported, once per load, never silently.
describe("dropped rows are reported (MEH-2491)", () => {
  it("one Sentry warning naming the dropped row", async () => {
    await renderWith([groupBuy({ id: "ok" }), groupBuy({ id: "bad", status: "deleted" })]);
    expect(captureMessage).toHaveBeenCalledTimes(1);
    const [, opts] = captureMessage.mock.calls[0];
    expect(opts.level).toBe("warning");
    expect(opts.extra.dropped.map((d) => d.id)).toEqual([uuidFor("bad")]);
  });

  it("nothing is reported when every row is valid", async () => {
    await renderWith([groupBuy({ id: "a" }), groupBuy({ id: "b" })]);
    expect(captureMessage).not.toHaveBeenCalled();
  });
});

// MEH-2491 item 3: an unreadable PATCH answer reloads the list; if that reload
// fails too, the cards already on screen stay rather than the list emptying.
describe("a failed reload keeps the list (MEH-2491)", () => {
  it("unreadable PATCH answer + failed reload: both cards stay", async () => {
    patch.mockResolvedValue({ data: "<html>proxy error</html>" });
    await renderWith([groupBuy({ id: "a", title: "ראשונה" }), groupBuy({ id: "b", title: "שנייה" })]);
    getFails.groupBuys = true;
    const before = get.mock.calls.filter(([u]) => u === "/producers/me/group-buys").length;
    pressCancel();
    fireEvent.click(screen.getByTestId("group-buy-action-confirm"));
    await waitFor(() =>
      expect(get.mock.calls.filter(([u]) => u === "/producers/me/group-buys").length).toBe(before + 1),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getAllByTestId("manage-group-buy-card")).toHaveLength(2);
    expect(screen.getByText("ראשונה")).toBeInTheDocument();
    expect(screen.getByText("שנייה")).toBeInTheDocument();
  });
});

// MEH-2491 item 1: Tab stays inside the dialog; closing gives focus back.
describe("the confirm dialog keeps and returns focus (MEH-2491)", () => {
  async function open() {
    await renderWith([groupBuy()]);
    return pressCancel();
  }

  it("Tab from «חזרה» (last) wraps to confirm (first), Shift+Tab back", async () => {
    await open();
    const back = screen.getByText(`${A}.back`);
    const confirm = screen.getByTestId("group-buy-action-confirm");
    expect(back).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(confirm).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(back).toHaveFocus();
  });

  it("«חזרה» returns focus to the card's button", async () => {
    const trigger = await open();
    fireEvent.click(screen.getByText(`${A}.back`));
    expect(trigger).toHaveFocus();
  });

  it("Escape returns focus to the card's button", async () => {
    const trigger = await open();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(trigger).toHaveFocus();
  });
});

// Review finding on #3780: a confirmed cancel leaves the card with no action
// row, so the button that opened the dialog is gone at close time.
describe("after a confirmed action focus lands on the card (MEH-2491)", () => {
  it("cancel confirmed: focus is on that card, not <body>", async () => {
    patch.mockResolvedValue({ data: { detail: "ok", status: "cancelled" } });
    await renderWith([groupBuy({ id: "a" }), groupBuy({ id: "b" })]);
    const second = screen.getAllByTestId("manage-group-buy-card")[1];
    const trigger = pressCancel(second);
    fireEvent.click(screen.getByTestId("group-buy-action-confirm"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.contains(trigger)).toBe(false);
    // MEH-4142: focus moves in an effect after the dialog unmounts; wait for it.
    await waitFor(() =>
      expect(screen.getAllByTestId("manage-group-buy-card")[1]).toHaveFocus(),
    );
  });
});

// MEH-4821: the sentence holds the card's own number, so each card says it.
describe("what the off-site fields count is said on its card", () => {
  const HINT = "group_buys.dashboard.outside.hint";

  it("under each field, which is described by it", async () => {
    await renderWith([groupBuy({ id: "a" }), groupBuy({ id: "b" })]);
    expect(screen.getAllByText((text) => text.startsWith(HINT))).toHaveLength(2);
    const fields = screen.getAllByLabelText("group_buys.dashboard.outside.people_label");
    expect(fields).toHaveLength(2);
    for (const field of fields) expect(field).toHaveAccessibleDescription(expect.stringContaining(HINT));
  });

  it("not at all when no card has the fields", async () => {
    await renderWith([groupBuy({ deadline: PAST })]);
    expect(screen.queryByText(HINT)).toBeNull();
  });
});
