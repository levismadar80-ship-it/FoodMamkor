/**
 * MEH-4467 — the admin screen «פניות»: 0 / 1 / many × waiting / answered, the
 * way to answer each kind, the mark and taking it back.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import AdminRequestsPage from "@/app/[locale]/admin/requests/page";
import { FreshSwr } from "./helpers/fresh-swr";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: "a", role: "admin" }, loading: false }) }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("./helpers/plain-link")).PlainLink }));

const T = he.admin.requests;
const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const contact = { ids: [id(1)], source: "contact", name: "דנה", email: "dana@example.com", text: "שורה ראשונה\nשורה שנייה", sent_at: "2026-12-29T09:00:00Z" };
const chat = { ids: [id(2), id(3)], source: "whatsapp", phone: "972501234567", text: "שלום\n[image]", sent_at: "2026-12-29T09:05:00Z" };
const wrong = { ids: [id(4)], source: "wrong_info", producer_id: id(9), producer_name: "מאפייה", text: "הטלפון שגוי", sent_at: "2026-12-29T09:06:00Z" };
const newLink = { ids: [id(5)], source: "new_link", producer_id: null, text: "", sent_at: "2026-12-29T09:07:00Z" };

let server;
beforeEach(() => {
  vi.clearAllMocks();
  server = { waiting: [], answered: [] };
  api.get.mockImplementation((_url, { params }) => Promise.resolve({ data: server[params.state] }));
  api.post.mockImplementation((_url, { ids, answered }) => {
    const [from, to] = answered ? ["waiting", "answered"] : ["answered", "waiting"];
    const item = server[from].find((r) => r.ids[0] === ids[0]);
    server[from] = server[from].filter((r) => r !== item);
    server[to] = [...server[to], { ...item, answered_at: answered ? "2026-12-29T10:00:00Z" : null }];
    return Promise.resolve({ data: "" });
  });
});

const show = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={(e) => { throw e; }}>
      <FreshSwr><AdminRequestsPage /></FreshSwr>
    </NextIntlClientProvider>,
  );
const rows = () => screen.findAllByTestId("request-row");

describe("the admin's messages", () => {
  it("nothing waits, nothing answered", async () => {
    show();
    expect(await screen.findByText(T.empty)).toBeInTheDocument();
    fireEvent.click(screen.getByText(T.view_answered));
    expect(await screen.findByText(T.empty_answered)).toBeInTheDocument();
  });

  it("keeps mail query characters in the address", async () => {
    server.waiting = [{ ...contact, email: "a@b?c=d&e@f" }];
    show();
    const [mail] = await rows();
    expect(within(mail).getByTestId("request-reply")).toHaveAttribute("href", "mailto:a@b%3Fc%3Dd%26e@f");
  });

  it("each kind says how to answer it", async () => {
    server.waiting = [contact, chat, wrong, newLink];
    show();
    const [mail, whatsapp, report, link] = await rows();
    expect(within(mail).getByTestId("request-reply")).toHaveAttribute("href", "mailto:dana@example.com");
    expect(within(mail).getByText("שורה שנייה")).toBeInTheDocument();
    expect(within(whatsapp).getByTestId("request-reply")).toHaveAttribute("href", "https://wa.me/972501234567");
    expect(within(whatsapp).getByText(T.not_text)).toBeInTheDocument();
    expect(within(report).queryByTestId("request-reply")).toBeNull();
    expect(within(report).getByText(T.reply_in_mail)).toBeInTheDocument();
    expect(within(report).getByText("מאפייה")).toHaveAttribute("href", `/admin/producers/${id(9)}/edit`);
    expect(within(link).getByText(T.new_link_text)).toBeInTheDocument();
    expect(within(link).getByText(T.business_gone)).toBeInTheDocument();
  });

  it("the mark sends every message of the person, and «ביטול» brings the row back", async () => {
    server.waiting = [chat, wrong];
    show();
    fireEvent.click(within((await rows())[0]).getByTestId("request-mark"));
    await waitFor(() => expect(screen.getAllByTestId("request-row")).toHaveLength(1));
    expect(api.post).toHaveBeenCalledWith("/admin/requests/answered", { source: "whatsapp", ids: chat.ids, answered: true });
    await waitFor(() => expect(showToast.success).toHaveBeenCalled());
    const [message, { action }] = showToast.success.mock.calls[0];
    expect(message).toBe(T.marked_toast);
    await act(() => action.onClick());
    await waitFor(() => expect(screen.getAllByTestId("request-row")).toHaveLength(2));
  });

  it("an answered one can go back to the list", async () => {
    server.answered = [{ ...contact, answered_at: "2026-12-29T10:00:00Z" }];
    show();
    fireEvent.click(await screen.findByText(T.view_answered));
    const row = within((await rows())[0]);
    expect(row.queryByTestId("request-reply")).toBeNull();
    fireEvent.click(row.getByText(T.unmark));
    expect(await screen.findByText(T.empty_answered)).toBeInTheDocument();
    expect(server.waiting).toHaveLength(1);
  });

  it("a mark that failed says so and the row stays", async () => {
    server.waiting = [contact];
    api.post.mockRejectedValue(new Error("x"));
    show();
    fireEvent.click(within((await rows())[0]).getByTestId("request-mark"));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith(T.update_error));
    expect(screen.getAllByTestId("request-row")).toHaveLength(1);
  });

  it("an answer in another shape is an error, never «nothing waits»", async () => {
    server.waiting = [{ ids: "no" }];
    show();
    expect(await screen.findByTestId("requests-error")).toBeInTheDocument();
    expect(screen.queryByText(T.empty)).toBeNull();
  });
});
