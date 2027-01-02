import { describe, it, expect, vi, beforeEach } from "vitest";
import { StrictMode } from "react";
import {
  screen,
  fireEvent,
  renderHook,
  act,
  waitFor,
} from "@testing-library/react";
import AdminReviewChecklist from "@/app/[locale]/admin/producers/AdminReviewChecklist";
import { useReviewChecklist } from "@/app/[locale]/admin/producers/use-review-checklist";
import { approveConfirmMessage } from "@/lib/admin-review-checklist";
import api from "@/lib/api";
import he from "@/messages/he.json";
import { renderHe as render } from "./helpers/render-with-he";
import { FreshSwr } from "./helpers/fresh-swr";

// MEH-4467: the items read goes through useUserApi, which waits for a
// signed-in user; each hook gets its own SWR cache.
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "admin-1", role: "admin" }, loading: false }),
}));

// MEH-3170: the title + confirm copy moved to messages/he.json. Read from the
// catalog the app ships, through a translator built the way next-intl's is.
const ADMIN_REVIEW_CHECKLIST_TITLE = he.admin.producers.review.checklist.title;
const confirmT = (key, values = {}) =>
  he.admin.producers.review.approve_confirm[key].replace(/\{(\w+)\}/g, (_, k) => values[k]);
const confirmMessage = (count) => approveConfirmMessage(confirmT, count);

/**
 * MEH-1396 shipped this as a static config with session-local ticks.
 * MEH-1399 (Phase 2) moved the items to the API and made the ticks persist.
 *
 * ONE PHASE 1 ASSERTION WAS INVERTED ON PURPOSE, not repaired to pass.
 * The old suite asserted "collapsing resets a producer's ticks", which was
 * correct while ticks were ephemeral. They are now server state, so clearing
 * them on collapse would make a reopen render as though the checks had never
 * happened until the refetch landed. The test below now asserts the opposite
 * and says why — see `keeps ticks across collapse`.
 *
 * The static constant keeps two consumers and is still tested: the section
 * title and the approve-confirm copy. Its 7 ITEMS are now only the migration's
 * seed, so the item assertions moved to the API-driven cases.
 */

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn() },
}));

const ITEMS = [
  { id: "11111111-1111-1111-1111-111111111111", label: "פרטים בסיסיים תקינים", hint: "שם, עיר, טלפון" },
  { id: "22222222-2222-2222-2222-222222222222", label: "תמונות שייכות לעסק", hint: "חשד לתמונת סטוק" },
  { id: "33333333-3333-3333-3333-333333333333", label: "רישיון הוצלב", hint: null },
];

function mockApi({ items = ITEMS, checks = [] } = {}) {
  api.get.mockImplementation((url) => {
    if (url.startsWith("/admin/checklist-items")) {
      return Promise.resolve({ data: items });
    }
    return Promise.resolve({ data: { producer_id: "p1", checks } });
  });
  api.put.mockImplementation((_url, body) =>
    Promise.resolve({
      data: {
        producer_id: "p1",
        checks: body.item_ids.map((id) => ({
          item_id: id,
          label_snapshot: "snapshot",
          checked_by_name: "ספיר",
          checked_at: "2026-08-21T00:00:00Z",
        })),
      },
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockApi();
});

describe("admin-review-checklist copy helper", () => {
  it("the confirm copy interpolates the count", () => {
    expect(confirmMessage(3)).toContain("3");
    expect(confirmMessage(3)).toContain("לאשר בכל זאת");
  });
});

describe("AdminReviewChecklist component", () => {
  const baseProps = {
    onToggleOpen: vi.fn(),
    onToggleItem: vi.fn(),
    items: ITEMS,
    itemsError: false,
    onReloadItems: vi.fn(),
    saving: false,
    producer: { id: "p1", name: "מאפייה", city: "צפת", images: [] },
  };

  it("shows only the title when collapsed (no checkboxes)", () => {
    render(<AdminReviewChecklist {...baseProps} open={false} />);
    expect(screen.getByText(ADMIN_REVIEW_CHECKLIST_TITLE)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("renders the API items with labels + hints when expanded", () => {
    render(<AdminReviewChecklist {...baseProps} open />);
    expect(screen.getAllByRole("checkbox")).toHaveLength(ITEMS.length);
    expect(screen.getByText("פרטים בסיסיים תקינים")).toBeInTheDocument();
    expect(screen.getByText("חשד לתמונת סטוק")).toBeInTheDocument();
  });

  it("fires onToggleItem with the item's UUID, not its index", () => {
    const onToggleItem = vi.fn();
    render(
      <AdminReviewChecklist
        {...baseProps}
        open
        checkedIds={new Set([ITEMS[0].id])}
        onToggleItem={onToggleItem}
      />,
    );
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes[0]).toBeChecked();
    expect(boxes[1]).not.toBeChecked();
    fireEvent.click(boxes[1]);
    expect(onToggleItem).toHaveBeenCalledWith(ITEMS[1].id);
  });

  // The 5-state matrix (CLAUDE.md): (loading / 0 items / many) × (closed / open).
  // Loading and empty are separate states on purpose — collapsing them would
  // show "no items" during every load.
  it("distinguishes loading from a genuinely empty list", () => {
    const { rerender } = render(
      <AdminReviewChecklist {...baseProps} open items={null} />,
    );
    expect(screen.getByText("בטעינה…")).toBeInTheDocument();
    expect(screen.queryByText(/אין סעיפים פעילים/)).not.toBeInTheDocument();

    rerender(<AdminReviewChecklist {...baseProps} open items={[]} />);
    expect(screen.queryByText("בטעינה…")).not.toBeInTheDocument();
    expect(screen.getByText(/אין סעיפים פעילים/)).toBeInTheDocument();
  });

  it("the collapsed counter does not claim 0/0 while still loading", () => {
    render(<AdminReviewChecklist {...baseProps} open={false} items={null} />);
    expect(screen.getByText("(…)")).toBeInTheDocument();
    expect(screen.queryByText("(0/0)")).not.toBeInTheDocument();
  });

  // The sibling of the case above, one level down, and the one my own self-QA
  // caught: a producer's ticks are fetched when the row is EXPANDED, so before
  // that `checkedIds` is undefined. Rendering that as `0` is a confident answer
  // that is an artifact of what was never queried — a business somebody already
  // reviewed would read as untouched on the one signal the closed state has.
  it("the collapsed counter does not claim 0 done before the ticks are fetched", () => {
    const { rerender } = render(
      <AdminReviewChecklist {...baseProps} open={false} checkedIds={undefined} />,
    );
    expect(screen.getByText(`(${ITEMS.length})`)).toBeInTheDocument();
    expect(screen.queryByText(`(0/${ITEMS.length})`)).not.toBeInTheDocument();

    // An EMPTY Set is a different fact — fetched, and nothing is ticked. That
    // one is a real zero and must render as one.
    rerender(
      <AdminReviewChecklist {...baseProps} open={false} checkedIds={new Set()} />,
    );
    expect(screen.getByText(`(0/${ITEMS.length})`)).toBeInTheDocument();
    expect(screen.queryByText(`(${ITEMS.length})`)).not.toBeInTheDocument();

    // And a real count still renders.
    rerender(
      <AdminReviewChecklist
        {...baseProps}
        open={false}
        checkedIds={new Set([ITEMS[0].id])}
      />,
    );
    expect(screen.getByText(`(1/${ITEMS.length})`)).toBeInTheDocument();
  });

  it("offers a retry when the item list failed to load", () => {
    const onReloadItems = vi.fn();
    render(
      <AdminReviewChecklist
        {...baseProps}
        open
        items={[]}
        itemsError
        onReloadItems={onReloadItems}
      />,
    );
    fireEvent.click(screen.getByText("נסי שוב"));
    expect(onReloadItems).toHaveBeenCalled();
  });
});

describe("ReviewEvidence (chunk 4) — rendered inside the expanded checklist", () => {
  const props = {
    onToggleOpen: vi.fn(),
    onToggleItem: vi.fn(),
    items: ITEMS,
    itemsError: false,
    onReloadItems: vi.fn(),
    saving: false,
    open: true,
  };

  it("links to the health registry and builds a quoted Google query", () => {
    render(
      <AdminReviewChecklist
        {...props}
        producer={{ id: "p1", name: "מאפיית הגליל", city: "צפת", images: [] }}
      />,
    );
    const google = screen.getByText("חיפוש בגוגל").closest("a");
    // The quotes are the point — an unquoted name matches half the internet.
    expect(decodeURIComponent(google.getAttribute("href"))).toContain(
      '"מאפיית הגליל" צפת',
    );
    expect(screen.getByText("מאגר משרד הבריאות").closest("a")).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
  });

  it("renders a reverse-image link per photo, and says so when there are none", () => {
    const { rerender } = render(
      <AdminReviewChecklist
        {...props}
        producer={{
          id: "p1",
          name: "א",
          city: "ב",
          images: ["https://example.com/a.jpg"],
        }}
      />,
    );
    const lens = screen.getByAltText("חיפוש הפוך לתמונה").closest("a");
    expect(lens.getAttribute("href")).toContain("lens.google.com/uploadbyurl");
    expect(decodeURIComponent(lens.getAttribute("href"))).toContain(
      "https://example.com/a.jpg",
    );

    rerender(
      <AdminReviewChecklist
        {...props}
        producer={{ id: "p1", name: "א", city: "ב", images: [] }}
      />,
    );
    expect(screen.getByText("אין תמונות")).toBeInTheDocument();
  });

  it("shows the licence expiry when present and says so when absent", () => {
    const { rerender } = render(
      <AdminReviewChecklist
        {...props}
        producer={{
          id: "p1",
          name: "א",
          city: "ב",
          images: [],
          producer_license_number: "1234567",
          license_expires_at: "2026-09-10",
        }}
      />,
    );
    expect(screen.getByText("תוקף: 2026-09-10")).toBeInTheDocument();

    rerender(
      <AdminReviewChecklist
        {...props}
        producer={{ id: "p1", name: "א", city: "ב", images: [] }}
      />,
    );
    expect(screen.getByText("אין מספר רישיון")).toBeInTheDocument();
    expect(screen.queryByText(/^תוקף:/)).not.toBeInTheDocument();
  });
});

describe("useReviewChecklist — persistence + the soft approve gate", () => {
  it("loads the active items on mount", async () => {
    const { result } = renderHook(() => useReviewChecklist(vi.fn()), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.items).toHaveLength(ITEMS.length));
    expect(api.get.mock.calls.map((c) => c[0])).toEqual(["/admin/checklist-items"]);
  });

  it("persists a tick through the API", async () => {
    const { result } = renderHook(() => useReviewChecklist(vi.fn()), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.items).toHaveLength(3));

    await act(async () => result.current.loadChecks("p1")); // a tick needs the recorded set first
    await act(async () => result.current.toggleItem("p1", ITEMS[0].id));

    expect(api.put).toHaveBeenCalledWith("/admin/producers/p1/review-checks", {
      item_ids: [ITEMS[0].id],
    });
    await waitFor(() =>
      expect(result.current.checked.p1.has(ITEMS[0].id)).toBe(true),
    );
  });

  it("rolls the optimistic tick back when the save fails", async () => {
    // The dangerous direction is leaving the tick on screen after a failed
    // save: the admin would believe a check was recorded when nothing was.
    api.put.mockRejectedValueOnce(new Error("boom"));
    const { result } = renderHook(() => useReviewChecklist(vi.fn()), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.items).toHaveLength(3));

    await act(async () => result.current.loadChecks("p1")); // a tick needs the recorded set first
    await act(async () => result.current.toggleItem("p1", ITEMS[0].id));

    await waitFor(() =>
      expect(result.current.checked.p1?.has(ITEMS[0].id)).toBeFalsy(),
    );
  });

  it("keeps ticks across collapse — INVERTED from Phase 1, deliberately", async () => {
    // Phase 1 cleared on collapse because ticks were ephemeral. They are server
    // state now, so clearing would make a reopen look like the checks never
    // happened until the refetch landed. Asserting the new contract rather than
    // deleting the old test.
    const { result } = renderHook(() => useReviewChecklist(vi.fn()), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.items).toHaveLength(3));

    await act(async () => result.current.loadChecks("p1")); // a tick needs the recorded set first
    await act(async () => result.current.toggleItem("p1", ITEMS[0].id));
    await waitFor(() => expect(result.current.checked.p1.size).toBe(1));

    act(() => result.current.toggleOpen("p1"));
    act(() => result.current.toggleOpen("p1"));

    expect(result.current.openId).toBeNull();
    expect(result.current.checked.p1.size).toBe(1);
  });

  it("opens the confirm dialog (does not approve) when items remain unticked", async () => {
    const approve = vi.fn();
    const { result } = renderHook(() => useReviewChecklist(approve), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.items).toHaveLength(3));

    act(() => result.current.attemptApprove({ id: "p1" }));
    expect(approve).not.toHaveBeenCalled();
    // Count comes from the API list length, not the static constant's 7.
    expect(result.current.approveConfirm).toEqual({
      producer: { id: "p1" },
      count: 3,
    });
  });

  it("a tick of an item that was switched off does not hide the question (MEH-4467)", async () => {
    const snap = { label_snapshot: "x", checked_by_name: "ספיר", checked_at: "2026-08-21T00:00:00Z" };
    mockApi({
      checks: [
        { item_id: ITEMS[0].id, ...snap },
        { item_id: ITEMS[1].id, ...snap },
        { item_id: "99999999-9999-9999-9999-999999999999", ...snap },
      ],
    });
    const approve = vi.fn();
    const { result } = renderHook(() => useReviewChecklist(approve), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    await act(async () => result.current.loadChecks("p1"));

    act(() => result.current.attemptApprove({ id: "p1" }));
    expect(approve).not.toHaveBeenCalled();
    expect(result.current.approveConfirm).toEqual({ producer: { id: "p1" }, count: 1 });
  });

  it("approves straight through (no dialog) when all items are ticked", async () => {
    const approve = vi.fn();
    const { result } = renderHook(() => useReviewChecklist(approve), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.items).toHaveLength(3));

    await act(async () => result.current.loadChecks("p1")); // a tick needs the recorded set first
    for (const item of ITEMS) {
      await act(async () => result.current.toggleItem("p1", item.id));
    }
    await waitFor(() => expect(result.current.uncheckedCount("p1")).toBe(0));

    act(() => result.current.attemptApprove({ id: "p1" }));
    expect(approve).toHaveBeenCalledWith({ id: "p1" });
    expect(result.current.approveConfirm).toBeNull();
  });

  it("confirmApprove fires the real approve and closes the dialog", async () => {
    const approve = vi.fn();
    const { result } = renderHook(() => useReviewChecklist(approve), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.items).toHaveLength(3));

    act(() => result.current.attemptApprove({ id: "p3" }));
    act(() => result.current.confirmApprove());
    expect(approve).toHaveBeenCalledWith({ id: "p3" });
    expect(result.current.approveConfirm).toBeNull();
  });

  // --- MEH-2175 -----------------------------------------------------------
  //
  // All four were shown RED against the pre-fix hook. Each names what the old
  // code did, because a test that only asserts the new behaviour cannot tell a
  // reader whether it ever discriminated.

  it("fails CLOSED: a failed item fetch still shows the confirm", async () => {
    // Pre-fix: the catch set items=[], so totalItems=0, so remaining=0, so
    // `attemptApprove` took the else-branch and approved with NO dialog. The
    // old code called approve() here and approveConfirm stayed null.
    api.get.mockRejectedValueOnce(new Error("network"));
    const approve = vi.fn();
    const { result } = renderHook(() => useReviewChecklist(approve), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.itemsError).toBe(true));

    act(() => result.current.attemptApprove({ id: "p1" }));

    expect(approve).not.toHaveBeenCalled();
    expect(result.current.approveConfirm).toEqual({
      producer: { id: "p1" },
      count: null,
    });
  });

  it("fails CLOSED before the fetch resolves, too", async () => {
    // The other half of the same ambiguity: `items === null` is also a falsy
    // length. An admin who clicks approve while the list is in flight must not
    // get a silent approval either.
    let settle;
    api.get.mockImplementationOnce(
      () => new Promise((resolve) => (settle = resolve)),
    );
    const approve = vi.fn();
    const { result } = renderHook(() => useReviewChecklist(approve), { wrapper: FreshSwr });

    act(() => result.current.attemptApprove({ id: "p1" }));

    expect(approve).not.toHaveBeenCalled();
    expect(result.current.approveConfirm?.count).toBeNull();
    await act(async () => settle({ data: ITEMS }));
  });

  it("says the list is unavailable instead of reporting a count", () => {
    // The copy has to branch, or the dialog reads "נשארו null סעיפים".
    const unavailable = confirmMessage(null);
    expect(unavailable).toBe(
      "לא הצלחנו לטעון את רשימת הבדיקה, אז אי אפשר לוודא שכל הסעיפים נבדקו.",
    );
    expect(unavailable).not.toMatch(/null|\d/);
    // …and the counted case is untouched.
    expect(confirmMessage(3)).toContain("3");
  });

  it("a double click still collapses, and costs ONE GET — not two", async () => {
    // Guards the ref, and it is the reason the fix uses one. The obvious
    // rewrite of `toggleOpen` reads the `openId` STATE instead: two clicks
    // batched into a single React tick then both close over the same stale
    // value, both take the open branch, and the row ends up expanded having
    // fired two requests. Written against that rewrite this goes red on both
    // assertions.
    //
    // Deterministic — it depends on React batching two calls in one act(),
    // not on how many times React chooses to invoke an updater.
    const { result } = renderHook(() => useReviewChecklist(vi.fn()), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    api.get.mockClear();

    await act(async () => {
      result.current.toggleOpen("p1");
      result.current.toggleOpen("p1");
    });

    expect(result.current.openId).toBeNull();
    const checkCalls = api.get.mock.calls.filter(([url]) =>
      url.includes("/review-checks"),
    );
    expect(checkCalls).toHaveLength(1);
  });

  it("confirmApprove approves ONCE even under StrictMode", async () => {
    // Sibling of the finding-4 defect, found by the Bug Protocol grep and not
    // named in the ticket: approve() was called from inside the
    // setApproveConfirm updater, so a double-invoke sent two approve requests.
    const approve = vi.fn();
    const { result } = renderHook(() => useReviewChecklist(approve), {
      wrapper: ({ children }) => <StrictMode><FreshSwr>{children}</FreshSwr></StrictMode>,
    });
    await waitFor(() => expect(result.current.items).toHaveLength(3));

    act(() => result.current.attemptApprove({ id: "p9" }));
    act(() => result.current.confirmApprove());

    expect(approve).toHaveBeenCalledTimes(1);
    expect(result.current.approveConfirm).toBeNull();
  });

  it("cancelApprove closes the dialog WITHOUT approving", async () => {
    const approve = vi.fn();
    const { result } = renderHook(() => useReviewChecklist(approve), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.items).toHaveLength(3));

    act(() => result.current.attemptApprove({ id: "p4" }));
    act(() => result.current.cancelApprove());
    expect(approve).not.toHaveBeenCalled();
    expect(result.current.approveConfirm).toBeNull();
  });
});
