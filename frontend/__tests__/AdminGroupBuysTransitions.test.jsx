/**
 * MEH-2868 — /admin/group-buys shows only the moves the server accepts
 * (MEH-2866: ADMIN_TRANSITIONS = OWNER_TRANSITIONS), sends expected_status,
 * and reloads on a 409.
 */
import { getToasts } from "@/lib/toast";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { ADMIN_NEXT_STATUSES } from "@/lib/group-buy-transitions";
import Page from "@/app/[locale]/admin/group-buys/page";
import { FreshSwr } from "./helpers/fresh-swr";
import { confirmAsked } from "./helpers/ask-first";

// MEH-4467: the list reads through useAdminList (SWR + the signed-in user).
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "admin-1", role: "admin" }, loading: false }),
}));

const apiMock = vi.hoisted(() => ({ rows: [], get: vi.fn(), patch: vi.fn(), held: null }));
vi.mock("@/lib/api", () => ({
  default: {
    get: (...a) => {
      apiMock.get(...a);
      // `held`: a test that needs the answer to wait sets a promise here.
      if (apiMock.held) return apiMock.held;
      return Promise.resolve({ data: apiMock.rows });
    },
    patch: (...a) => apiMock.patch(...a),
  },
}));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, ...p }) => <a href={String(href)} {...p}>{children}</a> }));

const gb = (id, status) => ({
  id, status, title: `קבוצה ${id}`, producer_name: "חוות", city: "חיפה",
  price_per_unit_group: 30, price_per_unit_regular: 40, commits_count: 1,
  min_participants: 5, deadline: "2026-12-01",
});
const G = he.admin.group_buys;

async function renderWith(rows) {
  apiMock.rows = rows;
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <Page />
    </NextIntlClientProvider>,
    { wrapper: FreshSwr },
  );
  await screen.findByText(rows[0].title);
}
const card = (title) => within(screen.getByText(title).closest("div.bg-surface"));

beforeEach(() => {
  apiMock.held = null;
  apiMock.get.mockClear();
  apiMock.patch.mockReset();
});

describe("the business line under a title (MEH-4467)", () => {
  it("has no dot after the name when the group has no city", async () => {
    await renderWith([{ ...gb(1, "open"), city: "" }]);
    expect(card("קבוצה 1").getByText("חוות")).toHaveTextContent(/^חוות$/);
  });
});

describe("the frontend map mirrors the server's table", () => {
  it("equals OWNER_TRANSITIONS in backend/app/services/group_buy_state.py", () => {
    const src = readFileSync(path.resolve(__dirname, "../../backend/app/services/group_buy_state.py"), "utf8");
    const block = src.match(/OWNER_TRANSITIONS = frozenset\(\s*\{([\s\S]*?)\}\s*\)/);
    expect(block, "OWNER_TRANSITIONS not found — did it move?").not.toBeNull();
    const pairs = [...block[1].matchAll(/\("(\w+)",\s*"(\w+)"\)/g)].map((m) => `${m[1]}>${m[2]}`).sort();
    expect(pairs.length).toBeGreaterThan(0);
    const mine = Object.entries(ADMIN_NEXT_STATUSES).flatMap(([a, bs]) => bs.map((b) => `${a}>${b}`)).sort();
    expect(mine).toEqual(pairs);
  });

  it("the admin route enforces that same table (one check for owner and admin)", () => {
    // Review of #4258: the comparison above is only right while the admin
    // route checks OWNER_TRANSITIONS. The admin route moves the group through
    // change_group_buy_status(by="admin"), whose one check reads that table
    // (MEH-4467 moved both out of routers/group_buys.py). If the admin gets
    // its own table, this goes red and the map above must follow it instead.
    const read = (file) => readFileSync(path.resolve(__dirname, "../../backend/app", file), "utf8");
    const route = read("routers/group_buys.py");
    const admin = route.slice(route.indexOf("def admin_update_status("));
    expect(admin).toMatch(/change_group_buy_status\([\s\S]*?by="admin"/);
    const writes = read("services/group_buy_writes.py");
    const change = writes.slice(writes.indexOf("def change_group_buy_status("));
    expect(change).toMatch(/^ {4}_refuse_unless_allowed\(gb, new_status, expected_status\)$/m);
    const refuse = writes.slice(writes.indexOf("def _refuse_unless_allowed("), writes.indexOf("def change_group_buy_status("));
    expect(refuse).toMatch(/not in OWNER_TRANSITIONS:/);
  });
});

describe("buttons per status (0 / 1 / many)", () => {
  it("open → «בוטלה» only · funded → «הושלמה» + «בוטלה» · cancelled and fulfilled → none, no label", async () => {
    await renderWith([gb(1, "open"), gb(2, "funded"), gb(3, "cancelled"), gb(4, "fulfilled")]);
    expect(card("קבוצה 1").queryAllByRole("button").map((b) => b.dataset.testid)).toEqual(["gb-move-cancelled"]);
    expect(card("קבוצה 2").queryAllByRole("button").map((b) => b.dataset.testid)).toEqual(["gb-move-fulfilled", "gb-move-cancelled"]);
    for (const t of ["קבוצה 3", "קבוצה 4"]) {
      expect(card(t).queryAllByRole("button")).toHaveLength(0);
      expect(card(t).queryByText(G.change_status)).not.toBeInTheDocument();
    }
    expect(card("קבוצה 1").getByText(G.change_status)).toBeInTheDocument();
  });
});

// MEH-4467: the answer is a toast, seen from any row of the list.
const said = (type) => getToasts().filter((x) => x.type === type).map((x) => x.message);

describe("the request and a 409", () => {
  it("sends expected_status = the status on screen", async () => {
    apiMock.patch.mockResolvedValue({ data: {} });
    await renderWith([gb(5, "funded")]);
    fireEvent.click(screen.getByTestId("gb-move-fulfilled"));
    await waitFor(() => expect(apiMock.patch).toHaveBeenCalled());
    expect(apiMock.patch.mock.calls[0][2]).toEqual({ params: { status: "fulfilled", expected_status: "funded" } });
  });

  it("a 409 shows the server's message and reloads the list", async () => {
    apiMock.patch.mockRejectedValue({ response: { status: 409, data: { detail: "קבוצת הרכישה השתנתה" } } });
    await renderWith([gb(6, "open")]);
    const before = apiMock.get.mock.calls.length;
    fireEvent.click(screen.getByTestId("gb-move-cancelled"));
    confirmAsked(apiMock.patch);
    await waitFor(() => expect(said("error")).toContain("קבוצת הרכישה השתנתה"));
    await waitFor(() => expect(apiMock.get.mock.calls.length).toBeGreaterThan(before));
  });

  it("the next action that succeeds says so", async () => {
    apiMock.patch.mockRejectedValueOnce({ response: { status: 409, data: { detail: "קבוצת הרכישה השתנתה" } } });
    apiMock.patch.mockResolvedValueOnce({ data: {} });
    await renderWith([gb(7, "funded")]);
    fireEvent.click(screen.getByTestId("gb-move-fulfilled"));
    await waitFor(() => expect(said("error")).toContain("קבוצת הרכישה השתנתה"));
    fireEvent.click(await screen.findByTestId("gb-move-cancelled"));
    confirmAsked();
    await waitFor(() => expect(apiMock.patch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(said("success")).toHaveLength(1));
  });
});

// MEH-4467: the list is a useAdminList read keyed by the filter.
describe("the status filter", () => {
  it("asks the server for that status, and keeps the rows on screen until it answers", async () => {
    await renderWith([gb(8, "open")]);
    let answer;
    apiMock.held = new Promise((r) => { answer = r; });
    fireEvent.click(screen.getByRole("button", { name: G.status.funded }));
    await waitFor(() =>
      expect(apiMock.get).toHaveBeenLastCalledWith("/admin/group-buys", expect.objectContaining({ params: { status: "funded" } })),
    );
    // No skeleton while the filtered answer is on its way.
    expect(screen.getByText("קבוצה 8")).toBeInTheDocument();
    answer({ data: [gb(9, "funded")] });
    expect(await screen.findByText("קבוצה 9")).toBeInTheDocument();
    expect(screen.queryByText("קבוצה 8")).not.toBeInTheDocument();
  });
});
