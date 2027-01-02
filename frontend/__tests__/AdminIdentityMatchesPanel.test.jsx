/**
 * MEH-3885 — «עמודים שנראים כמו העסק הזה» on the admin edit page.
 *
 * Real he.json copy. 5-state rule: before the check (nothing loaded), 0
 * matches, 1 mergeable match (confirm closed / open, fill vs remove-only
 * copy), many (one mergeable, one refused with the server's reason), and a
 * failed load. The merge: done (toast + reload), refused (server detail).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import AdminIdentityMatchesPanel from "@/components/admin/AdminIdentityMatchesPanel";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn() } }));

const T = he.admin.producers.identity_matches;
const KEEP = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const LIVE = "33333333-3333-4333-8333-333333333333";
const BLOCKED = "אפשר לאחד לכאן רק עמוד שעוד לא פורסם (טיוטה או ממתין לבדיקה)";

const mergeable = {
  producer_id: OTHER,
  name: "פרמרים שירות",
  status: "pending",
  owner_email: "farmerimservice@example.com",
  reasons: ["phone"],
  can_merge: true,
  merge_blocked: null,
};
const refused = {
  producer_id: LIVE,
  name: "פרמרים",
  status: "approved",
  owner_email: null,
  reasons: ["instagram"],
  can_merge: false,
  merge_blocked: BLOCKED,
};

function renderPanel(status = "draft", blocked = false) {
  const onMerged = vi.fn();
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <AdminIdentityMatchesPanel producerId={KEEP} status={status} blocked={blocked} onMerged={onMerged} />
    </NextIntlClientProvider>,
  );
  return onMerged;
}

async function check(matches) {
  api.get.mockResolvedValueOnce({ data: { matches } });
  fireEvent.click(screen.getByRole("button", { name: T.check }));
  await waitFor(() => expect(api.get).toHaveBeenCalledWith(`/admin/producers/${KEEP}/identity-matches`));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AdminIdentityMatchesPanel", () => {
  it("loads nothing until the admin asks", () => {
    renderPanel();
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: T.check })).toBeTruthy();
  });

  it("0 matches: says so", async () => {
    renderPanel();
    await check([]);
    expect(await screen.findByTestId("identity-matches-empty")).toBeTruthy();
    expect(screen.getByText(T.empty)).toBeTruthy();
  });

  it("1 match, closed: name, reason, owner email and the merge button", async () => {
    renderPanel();
    await check([mergeable]);
    expect(await screen.findByText("פרמרים שירות")).toBeTruthy();
    expect(screen.getByText(/אותו טלפון/, { selector: "span.text-muted" })).toBeTruthy();
    expect(screen.getByText("farmerimservice@example.com")).toBeTruthy();
    expect(screen.getByRole("button", { name: T.merge })).toBeTruthy();
    expect(screen.queryByRole("button", { name: T.confirm_yes })).toBeNull();
  });

  it("1 match, open on a draft: the fill copy, then the merge reloads the page", async () => {
    const onMerged = renderPanel("draft");
    await check([mergeable]);
    fireEvent.click(await screen.findByRole("button", { name: T.merge }));
    expect(screen.getByText(/מה שכבר כתוב כאן נשאר/)).toBeTruthy();
    api.post.mockResolvedValueOnce({
      data: { producer_id: KEEP, status: "draft", products_moved: 1, accounts_unlinked: 1, content_moved: true },
    });
    api.get.mockResolvedValueOnce({ data: { matches: [] } });
    fireEvent.click(screen.getByRole("button", { name: T.confirm_yes }));
    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    // The merged page is gone: the list is read again, not left stale.
    expect(await screen.findByTestId("identity-matches-empty")).toBeTruthy();
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(api.post).toHaveBeenCalledWith(
      `/admin/producers/${KEEP}/merge-owned`,
      { other_producer_id: OTHER },
      expect.objectContaining({ timeout: expect.any(Number) }),
    );
    expect(showToast.success).toHaveBeenCalledWith(T.done);
  });

  it("unsaved changes on the page: the merge waits and says why (MEH-4467)", async () => {
    renderPanel("draft", true);
    await check([mergeable]);
    fireEvent.click(await screen.findByRole("button", { name: T.merge }));
    expect(screen.getByText(T.unsaved)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: T.confirm_yes })).toBeDisabled();
  });

  it("on an approved page the confirmation says nothing moves in", async () => {
    renderPanel("approved");
    await check([mergeable]);
    fireEvent.click(await screen.findByRole("button", { name: T.merge }));
    expect(screen.getByText(/שום דבר מ"פרמרים שירות" לא יעבור אליו/)).toBeTruthy();
  });

  it("many: a refused match shows the server's reason and no button", async () => {
    renderPanel();
    await check([mergeable, refused]);
    expect(await screen.findByText(BLOCKED)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: T.merge })).toHaveLength(1);
    expect(screen.getByText(/בלי בעלים/, { selector: "span.text-muted" })).toBeTruthy();
  });

  it("many, one open: one confirmation, busy on that row only", async () => {
    const second = { ...mergeable, producer_id: LIVE, name: "פרמרים שניים" };
    renderPanel();
    await check([mergeable, second]);
    const [first] = await screen.findAllByRole("button", { name: T.merge });
    fireEvent.click(first);
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names.slice(names.indexOf(T.confirm_yes)).slice(0, 2)).toEqual([T.confirm_yes, he.admin.common.cancel]);
    expect(screen.getAllByRole("button", { name: T.confirm_yes })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: T.merge })).toHaveLength(1);
    api.post.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", { name: T.confirm_yes }));
    // The busy button is renamed «בטעינה…» by ui/Button; exactly one.
    const busy = await screen.findAllByRole("button", { name: "בטעינה…" });
    expect(busy).toHaveLength(1);
    expect(screen.getByRole("button", { name: T.merge }).hasAttribute("disabled")).toBe(false);
    expect(api.post.mock.calls[0][1]).toEqual({ other_producer_id: OTHER });
  });

  it("a refused merge shows the server's message", async () => {
    renderPanel();
    await check([mergeable]);
    fireEvent.click(await screen.findByRole("button", { name: T.merge }));
    api.post.mockRejectedValueOnce({
      response: { data: { detail: { code: "merge_open_orders", message: "לעמוד השני יש הזמנות פתוחות. אפשר לאחד אחרי שיטופלו", params: {} } } },
    });
    fireEvent.click(screen.getByRole("button", { name: T.confirm_yes }));
    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(showToast.error.mock.calls[0][0]).toContain("הזמנות פתוחות");
  });

  it("a failed load says so", async () => {
    renderPanel();
    api.get.mockRejectedValueOnce(new Error("network"));
    fireEvent.click(screen.getByRole("button", { name: T.check }));
    expect(await screen.findByText(T.load_error)).toBeTruthy();
    // The retry asks again.
    api.get.mockResolvedValueOnce({ data: { matches: [] } });
    fireEvent.click(screen.getByTestId("identity-matches-load-error-retry"));
    expect(await screen.findByTestId("identity-matches-empty")).toBeTruthy();
  });
});
