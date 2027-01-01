/**
 * MEH-2359 — «להתחיל»: everything that waits for the admin, one item at a time
 * (Sapir 30/12/2026). What each answer sends, that «ביטול» sends nothing, that a
 * refused send brings the item back, and that a list that could not be read is
 * never «סיימת».
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import he from "../messages/he.json";
import api from "@/lib/api";
import AdminApprovalsPage from "@/app/[locale]/admin/approvals/page";
import Toaster from "@/components/Toaster";
import { UNDO_MS } from "@/lib/use-undo-delete";
import { FreshSwr } from "./helpers/fresh-swr";
import { HeIntl } from "./helpers/render-with-he";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: "a1", role: "admin" }, loading: false }) }));
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  usePathname: () => "/admin/approvals",
  useRouter: () => ({ push: vi.fn() }),
}));
const query = vi.hoisted(() => ({ kind: "" }));
vi.mock("next/navigation", async (original) => ({ ...(await original()), useSearchParams: () => new URLSearchParams(query.kind ? { kind: query.kind } : {}) }));

const T = he.admin.approvals;
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const shop = (n, name) => ({ id: ID(n), name, slug: `shop-${n}`, status: "approved", city: "חיפה" });
const base = (kind, n, business, rest) => ({
  key: `${kind}:${n}`, kind, id: ID(n), business, waiting_since: "2026-12-28T08:00:00Z", urgent: false, why: kind,
  images: [], history: null, reasons: [], reason_is_emailed: false, can_note: false, ...rest,
});
const REPORT = base("report", 1, shop(1, "מאפיית הכפר"), {
  urgent: true,
  history: { registered_at: "2026-05-03T08:00:00Z", approved: 0, rejected: 2 },
  report: {
    target_kind: "business", target_id: ID(1), target_title: null, target_path: "/v/shop-1", take_down: "business",
    lines: [
      { id: ID(11), reason: "קיבלתי עוגה עם עובש", category: "food_safety", guest: false, created_at: "2026-12-29T08:00:00Z" },
      { id: ID(12), reason: "גם אצלי", category: "food_safety", guest: true, created_at: "2026-12-29T09:00:00Z" },
    ],
  },
});
const BUSINESS = base("business", 2, { ...shop(2, "חוות האגס"), status: "pending" }, {
  reason_is_emailed: true, can_note: true,
  reasons: [{ key: "missing_details", label: "חסרים פרטים" }],
  new_business: { description: "אגסים ומיצים", phone: "0501234567", categories: ["פירות"], products: 2, missing: [], same_as: [], resubmitted: false, blocked: null, suggested_slug: null },
});
const SHEET = base("sheet", 3, shop(3, "דבש הגליל"), {
  sheet: [
    { id: ID(31), name: "דבש תמר", description: null, price: 40, price_unit: null, seen: "v1" },
    { id: ID(32), name: "דבש פלא", description: "מרפא הכול", price: null, price_unit: null, seen: "v2" },
  ],
});
const CERT = base("certificate", 4, shop(4, "חלב הרים"), {
  reason_is_emailed: true, certificate: { badge_code: "kosher", supervisor_name: null, cert_url: null },
});

let view;
const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const listed = (items) => api.get.mockImplementation((url) => Promise.resolve({ data: url === "/admin/approvals" ? { total: items.length, items } : [] }));
async function open(items) {
  if (items) listed(items);
  view = render(<HeIntl><AdminApprovalsPage /><Toaster /></HeIntl>, { wrapper: FreshSwr });
  await tick();
  await tick(500); // past the moment a second press is ignored
}
const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const press = async (id) => { fireEvent.click(screen.getByTestId(id)); await tick(500); };
const sent = () => [...api.post.mock.calls, ...api.patch.mock.calls, ...api.delete.mock.calls].map(([url]) => url);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-30T10:00:00Z") });
  vi.clearAllMocks();
  query.kind = "";
  window.scrollTo = vi.fn();
  for (const m of ["post", "patch", "delete"]) api[m].mockResolvedValue({ data: {} });
});
afterEach(async () => {
  view.unmount();
  await tick(20_000);
  vi.useRealTimers();
});

describe("one item at a time", () => {
  it("shows the report first, both lines together, and why it is here", async () => {
    await open([REPORT, BUSINESS]);
    expect(title()).toBe("מאפיית הכפר");
    expect(screen.getByText("שני דיווחים על אותו דבר")).toBeInTheDocument();
    expect(screen.getByText("קיבלתי עוגה עם עובש")).toBeInTheDocument();
    expect(screen.getByText("גם אצלי")).toBeInTheDocument();
    expect(screen.getByTestId("approval-why")).toHaveTextContent(T.why.report);
    expect(screen.getByTestId("approvals-left")).toHaveTextContent("נשארו שניים");
    expect(screen.getByText("מחכה יומיים")).toBeInTheDocument();
    expect(screen.getByTestId("approval-history")).toHaveTextContent("שני דיווחים קודמים נסגרו כי הכול היה תקין.");
  });

  it("the first item answers the moment it is drawn; the one after a press waits a little", async () => {
    listed([BUSINESS, CERT]);
    view = render(<HeIntl><AdminApprovalsPage /><Toaster /></HeIntl>, { wrapper: FreshSwr });
    await tick();
    fireEvent.click(screen.getByTestId("approval-skip"));
    await tick();
    expect(title()).toBe("חלב הרים");
    fireEvent.click(screen.getByTestId("approval-skip"));
    await tick();
    expect(title()).toBe("חלב הרים");
  });

  it("approving sends only after «ביטול» is gone, then the next item is on screen", async () => {
    await open([BUSINESS, CERT]);
    await press("approval-approve");
    expect(title()).toBe("חלב הרים");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    expect(sent()).toEqual([]);
    listed([CERT]);
    await tick(UNDO_MS);
    expect(api.post).toHaveBeenCalledWith(`/admin/producers/${ID(2)}/approve`, null, { params: { expected_status: "pending" } });
    expect(screen.getByTestId("approvals-left")).toHaveTextContent(T.left.match(/one \{(.+?)\}/)[1]);
  });

  it("«ביטול» brings the item back and nothing is sent", async () => {
    await open([BUSINESS, CERT]);
    await press("approval-approve");
    fireEvent.click(screen.getByRole("button", { name: he.common.undo }));
    await tick(UNDO_MS + 500);
    expect(title()).toBe("חוות האגס");
    expect(sent()).toEqual([]);
  });

  it("a refused send puts the item back in the list and says so", async () => {
    await open([BUSINESS, CERT]);
    api.post.mockRejectedValue({ response: { status: 500, data: {} } });
    await press("approval-approve");
    await tick(UNDO_MS);
    expect(screen.getByTestId("approvals-left")).toHaveTextContent("נשארו שניים");
    expect(title()).toBe("חלב הרים");
    expect(screen.getByText(/חוות האגס: ההחלטה לא נשמרה/)).toBeInTheDocument();
  });

  it("skipping moves it to the end; the last one can't be skipped", async () => {
    await open([BUSINESS, CERT]);
    await press("approval-skip");
    expect(title()).toBe("חלב הרים");
    await press("approval-skip");
    expect(title()).toBe("חוות האגס");
    await press("approval-approve");
    expect(screen.getByTestId("approval-skip")).toBeDisabled();
  });

  it("starts with the kind she chose, and goes on to the rest", async () => {
    query.kind = "certificate";
    await open([REPORT, BUSINESS, CERT]);
    expect(title()).toBe("חלב הרים");
    await press("approval-skip");
    expect(title()).toBe("מאפיית הכפר");
  });
});

describe("what each answer sends", () => {
  it("a report: the business is hidden, then each line is closed", async () => {
    await open([REPORT]);
    fireEvent.click(screen.getByRole("button", { name: T.take_down_business }));
    await tick(UNDO_MS + 500);
    expect(sent()).toEqual([`/admin/producers/${ID(1)}/toggle-status`, `/admin/reports/${ID(11)}/resolve`, `/admin/reports/${ID(12)}/resolve`]);
  });

  it("a report with no problem: only the lines are closed, the business stays", async () => {
    await open([REPORT]);
    await press("approval-reject");
    await tick(UNDO_MS);
    expect(sent()).toEqual([`/admin/reports/${ID(11)}/dismiss`, `/admin/reports/${ID(12)}/dismiss`]);
  });

  it("a refusal asks why: one tap sends the ready reason", async () => {
    await open([BUSINESS]);
    await press("approval-reject");
    expect(sent()).toEqual([]);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "חסרים פרטים" }));
    await tick(UNDO_MS + 500);
    expect(api.post).toHaveBeenCalledWith(`/admin/producers/${ID(2)}/reject`, { preset_key: "missing_details", expected_status: "pending" });
  });

  it("her own words need 3 characters, and closing the dialog keeps them", async () => {
    await open([BUSINESS]);
    await press("approval-reject");
    const words = () => screen.getByLabelText(he.dashboard.producer.orders.actions.reason_other, { exact: false });
    fireEvent.change(words(), { target: { value: "לא" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: he.admin.name_change_requests.reject }));
    expect(screen.getByText(T.words_missing)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: he.common.back }));
    await tick(500);
    await press("approval-reject");
    expect(words()).toHaveValue("לא");
    fireEvent.change(words(), { target: { value: "אין פה אוכל" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: he.admin.name_change_requests.reject }));
    await tick(UNDO_MS + 500);
    expect(api.post).toHaveBeenCalledWith(`/admin/producers/${ID(2)}/reject`, { preset_key: "other", expected_status: "pending", reason: "אין פה אוכל" });
  });

  it("a note goes to the business and counts as returned", async () => {
    await open([BUSINESS]);
    await press("approval-note");
    fireEvent.change(within(screen.getByRole("dialog")).getByRole("textbox"), { target: { value: "חסרה תמונה" } });
    fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.orders.actions.send }));
    listed([]);
    await tick(UNDO_MS + 500);
    expect(api.post).toHaveBeenCalledWith(`/admin/producers/${ID(2)}/request-changes`, { feedback: "חסרה תמונה" });
    expect(within(screen.getByTestId("approvals-end")).getAllByRole("listitem")[2]).toHaveTextContent(`1 ${T.tally.returned}`);
  });

  it("a sheet: the ticked products go up with the version she saw, the rest are removed", async () => {
    await open([SHEET]);
    fireEvent.click(screen.getByRole("checkbox", { name: /דבש פלא/ }));
    await press("approval-approve");
    await tick(UNDO_MS);
    expect(api.post).toHaveBeenCalledWith(`/admin/producers/${ID(3)}/product-drafts/approve`, { product_ids: [ID(31)], seen: { [ID(31)]: "v1" } });
    expect(api.delete.mock.calls.map(([url]) => url)).toEqual([`/admin/producers/${ID(3)}/product-drafts/${ID(32)}`]);
  });

  it("a sheet with nothing ticked can't be approved", async () => {
    await open([SHEET]);
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    expect(screen.getByTestId("approval-approve")).toBeDisabled();
    expect(screen.getByTestId("approval-needs")).toHaveTextContent(T.needs.picked);
  });

  it("a certificate can't be approved before its date is chosen", async () => {
    await open([CERT]);
    expect(screen.getByTestId("approval-approve")).toBeDisabled();
    expect(screen.getByTestId("approval-needs")).toHaveTextContent(T.needs.date);
  });

  it("a business the server blocks says why, and can't be approved", async () => {
    await open([{ ...BUSINESS, new_business: { ...BUSINESS.new_business, blocked: "חסרה עיר" } }]);
    expect(screen.getByTestId("approval-blocked")).toHaveTextContent("חסרה עיר");
    expect(screen.getByTestId("approval-approve")).toBeDisabled();
  });
});

describe("the keyboard", () => {
  const key = async (code, extra = {}, target = document.activeElement) => { fireEvent.keyDown(target, { code, ...extra }); await tick(500); };

  it("1 approves, 4 skips, Ctrl+Z takes it back", async () => {
    await open([BUSINESS, CERT]);
    await key("Digit4");
    expect(title()).toBe("חלב הרים");
    await key("Digit4");
    await key("Digit1");
    expect(title()).toBe("חלב הרים");
    await key("KeyZ", { ctrlKey: true });
    expect(title()).toBe("חוות האגס");
    await tick(UNDO_MS);
    expect(sent()).toEqual([]);
  });

  it("a digit does nothing outside the item, in a text field, or held down", async () => {
    await open([BUSINESS, CERT]);
    await key("Digit1", {}, document.body);
    await key("Digit1", { repeat: true });
    await press("approval-reject");
    await key("Digit1", {}, screen.getByLabelText(he.dashboard.producer.orders.actions.reason_other, { exact: false }));
    expect(title()).toBe("חוות האגס");
  });

  it("a second press right after a decision does not decide the next item", async () => {
    await open([{ ...BUSINESS, key: "business:9", id: ID(9) }, BUSINESS]);
    fireEvent.click(screen.getByTestId("approval-approve"));
    await tick();
    fireEvent.click(screen.getByTestId("approval-approve"));
    await tick(500);
    expect(screen.getByTestId("approvals-left")).toHaveTextContent("נשאר אחד");
  });
});

describe("the end", () => {
  it("nothing waits: says so, with no counts", async () => {
    await open([]);
    expect(title()).toBe(T.empty_title);
    expect(screen.queryByText(T.tally.approved)).toBeNull();
  });

  it("after the last one: «סיימת» and what she did", async () => {
    await open([BUSINESS]);
    await press("approval-approve");
    expect(title()).toBe(T.end_title);
    expect(within(screen.getByTestId("approvals-end")).getAllByRole("listitem")[0]).toHaveTextContent(`1 ${T.tally.approved}`);
  });

  it("a list that could not be read is an error with «נסו שוב», never the end", async () => {
    api.get.mockRejectedValue({ response: { status: 500 } });
    await open();
    expect(screen.getByTestId("approvals-load-error")).toBeInTheDocument();
    expect(screen.queryByTestId("approvals-end")).toBeNull();
  });

  it("a list in a shape we don't know is an error too", async () => {
    api.get.mockResolvedValue({ data: { items: "x" } });
    await open();
    expect(screen.getByTestId("approvals-load-error")).toBeInTheDocument();
  });
});
