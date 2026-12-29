/**
 * MEH-3180: every live business has its line about the written notice (business
 * terms §4 «launch»), whether it had a booking this month or not. The real he
 * messages, so the sentences are what the admin reads.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const server = vi.hoisted(() => ({
  rows: () => Promise.resolve({ data: { rows: [] } }),
  posts: /** @type {any[]} */ ([]),
  answer: () => Promise.resolve({ data: { sent_on: "2027-03-02", ends_on: "2027-05-01" } }),
}));
vi.mock("@/lib/api", () => ({
  default: {
    get: () => server.rows(),
    post: (/** @type {any[]} */ ...args) => (server.posts.push(args), server.answer()),
  },
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import BillingNotices from "../components/admin/BillingNotices";

const words = he.admin.billing.notice;
let next = 0;
const business = (name, extra = {}) => ({
  producer_id: `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}`,
  name,
  billing_state: "launch",
  notice_ends_on: null,
  undelivered: false,
  no_owner: false,
  ...extra,
});
const showRows = async (...rows) => {
  server.rows = () => Promise.resolve({ data: { rows } });
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <BillingNotices days={60} />
    </NextIntlClientProvider>,
  );
  return rows.length ? screen.findAllByTestId("admin-billing-notice-row") : screen.findByText(words.empty);
};

beforeEach(() => {
  server.posts.length = 0;
  server.answer = () => Promise.resolve({ data: { sent_on: "2027-03-02", ends_on: "2027-05-01" } });
});

describe("BillingNotices", () => {
  it("0 businesses: one sentence", async () => {
    expect(await showRows()).toBeInTheDocument();
  });

  it("asks before sending, sends to that business, and then says until when", async () => {
    const bakery = business("מאפייה");
    await showRows(bakery);
    fireEvent.click(screen.getByTestId("billing-notice-open"));
    expect(screen.getByRole("dialog")).toHaveTextContent("לשלוח למאפייה הודעה");
    expect(screen.getByRole("dialog")).toHaveTextContent("תתחיל אחרי 60 ימים");
    expect(server.posts).toEqual([]);
    fireEvent.click(screen.getByTestId("billing-notice-send"));
    expect(await screen.findByTestId("billing-notice-sent")).toHaveTextContent("עד 01.05.2027, כולל");
    expect(server.posts).toEqual([[`/admin/producers/${bakery.producer_id}/billing/notice`]]);
    expect(screen.queryByTestId("billing-notice-open")).toBeNull();
  });

  it("a sent notice stays sent after turning the list's page and back", async () => {
    await showRows(...Array.from({ length: 60 }, (_, i) => business(`עסק ${i}`)));
    const shown = screen.getAllByTestId("billing-notice-open").length;
    fireEvent.click(screen.getAllByTestId("billing-notice-open")[0]);
    fireEvent.click(screen.getByTestId("billing-notice-send"));
    await screen.findByTestId("billing-notice-sent");
    fireEvent.click(screen.getByRole("button", { name: "עמוד 2" }));
    expect(screen.queryByTestId("billing-notice-sent")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "עמוד 1" }));
    expect(screen.getByTestId("billing-notice-sent")).toBeInTheDocument();
    expect(screen.getAllByTestId("billing-notice-open")).toHaveLength(shown - 1);
  });

  it("a refusal stays in the dialog and nothing reads as sent", async () => {
    server.answer = () => Promise.reject({ response: { data: { detail: "המייל לא יצא" } } });
    await showRows(business("מאפייה"));
    fireEvent.click(screen.getByTestId("billing-notice-open"));
    fireEvent.click(screen.getByTestId("billing-notice-send"));
    expect(await screen.findByRole("alert")).toHaveTextContent("המייל לא יצא");
    expect(screen.queryByTestId("billing-notice-sent")).toBeNull();
  });

  it("says what each business has instead of a button", async () => {
    const rows = await showRows(
      business("א", { notice_ends_on: "2027-05-01", billing_state: "notice", undelivered: true }),
      business("ב", { notice_ends_on: "2027-05-01", billing_state: "page_only" }),
      business("ג", { no_owner: true }),
    );
    expect(within(rows[0]).getByText(words.undelivered)).toBeInTheDocument();
    expect(within(rows[0]).getByTestId("billing-notice-sent")).toBeInTheDocument();
    expect(within(rows[1]).getByText(words.state.page_only)).toBeInTheDocument();
    expect(within(rows[2]).getByText(words.no_owner)).toBeInTheDocument();
    expect(screen.queryByTestId("billing-notice-open")).toBeNull();
  });

  it("a notice that came back is said, and can be sent again", async () => {
    const [row] = await showRows(business("מאפייה", { undelivered: true }));
    expect(within(row).getByText(words.undelivered)).toBeInTheDocument();
    expect(within(row).getByTestId("billing-notice-open")).toBeInTheDocument();
  });

  it("a failed load says so and loads again", async () => {
    server.rows = () => Promise.reject(new Error("down"));
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <BillingNotices days={60} />
      </NextIntlClientProvider>,
    );
    const failed = await screen.findByTestId("admin-billing-notices-error");
    server.rows = () => Promise.resolve({ data: { rows: [business("מאפייה")] } });
    fireEvent.click(within(failed).getByRole("button"));
    expect(await screen.findByText("מאפייה")).toBeInTheDocument();
  });
});
