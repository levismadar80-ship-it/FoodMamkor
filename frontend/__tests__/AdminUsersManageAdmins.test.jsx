/**
 * Refs MEH-4467 — who the users page offers admin decisions to. The server
 * refuses the rest (tests/test_meh4467_admin_permissions.py); here the screen
 * must not offer a button that always fails. Real he.json, so the labels are
 * the ones on the site.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import api from "@/lib/api";
import he from "@/messages/he.json";
import AdminUsersPage from "@/app/[locale]/admin/users/page";
import { FreshSwr } from "./helpers/fresh-swr";

const L = he.admin.users.actions;
const row = (over) => ({
  city: "חיפה", is_blocked: false, favorites_count: 0, created_at: "2026-07-01T10:00:00", ...over,
});
const USERS = [
  row({ id: "c", name: "נועה לקוחה", email: "c@example.com", role: "consumer" }),
  row({ id: "a", name: "דנה אדמין", email: "a@example.com", role: "admin" }),
  row({ id: "s", name: "ראשית", email: "s@example.com", role: "admin", is_super_admin: true }),
];

const state = vi.hoisted(() => ({ me: /** @type {any} */ (null), users: /** @type {any[]} */ ([]) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: state.users })) } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: state.me }) }));
vi.mock("@/components/admin/AdminRowMenu", () => ({
  // eslint-disable-next-line design-system/no-html-button -- a test double, not a control on the site
  default: ({ items = [] }) => items.map((it) => <button key={it.key} type="button">{it.label}</button>),
}));

async function buttonsOf(name) {
  await screen.findAllByText(name);
  const tr = /** @type {HTMLElement} */ (screen.getAllByRole("row").find((row) => within(row).queryAllByText(name).length > 0));
  const all = [L.block, L.unblock, L.promote, L.demote, L.delete];
  return within(tr).getAllByRole("button").map((b) => b.textContent ?? "").filter((x) => all.includes(x));
}
const show = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <FreshSwr><AdminUsersPage /></FreshSwr>
    </NextIntlClientProvider>,
  );

describe("/admin/users: admin decisions belong to the main admin (Refs MEH-4467)", () => {
  beforeEach(() => { state.users = USERS; });

  it("the main admin sees every action, and none that blocks her own account", async () => {
    state.me = { id: "s", role: "admin", is_super_admin: true, can_manage_admins: true };
    show();
    expect(await buttonsOf("נועה לקוחה")).toEqual([L.block, L.promote, L.delete]);
    expect(await buttonsOf("דנה אדמין")).toEqual([L.block, L.demote]);
    expect(await buttonsOf("ראשית")).toEqual([]);
  });

  it("another admin keeps blocking and deleting customers, and gets no admin decisions", async () => {
    state.me = { id: "other", role: "admin", can_manage_admins: false };
    show();
    expect(await buttonsOf("נועה לקוחה")).toEqual([L.block, L.delete]);
    expect(await buttonsOf("דנה אדמין")).toEqual([]);
    expect(await buttonsOf("ראשית")).toEqual([]);
  });

  it("a main admin blocked before this rule can still be released by another admin", async () => {
    state.me = { id: "other", role: "admin", can_manage_admins: false };
    state.users = [{ ...USERS[2], is_blocked: true }];
    show();
    expect(await buttonsOf("ראשית")).toEqual([L.unblock]);
  });
});

describe("/admin/users: a user's saved businesses", () => {
  it("a failed read is said in the opened row, and «נסו שוב» brings the list", async () => {
    state.me = { id: "s", role: "admin", is_super_admin: true, can_manage_admins: true };
    state.users = [{ ...USERS[0], favorites_count: 1 }];
    let reads = 0;
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (!String(url).endsWith("/favorites")) return { data: state.users };
      reads += 1;
      if (reads === 1) throw new Error("network");
      return { data: [{ producer_id: "p1", producer_name: "מאפיית הדגמה" }] };
    });
    show();
    await screen.findAllByText("נועה לקוחה");
    fireEvent.click(screen.getByTestId("admin-user-favorites"));
    fireEvent.click(await screen.findByTestId("admin-user-favorites-error-retry"));
    expect(await screen.findByText("מאפיית הדגמה")).toBeTruthy();
    expect(screen.queryByTestId("admin-user-favorites-error")).toBeNull();
  });
});
