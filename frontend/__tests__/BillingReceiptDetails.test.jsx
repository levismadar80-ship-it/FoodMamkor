// MEH-3180: the receipt details on «המסלול שלכם», with the REAL messages.
// States: not asked · nothing saved · missing / invalid · saving refused ·
// saved · changing · cancelled.
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import SHARED from "../lib/server-constants.json";

const { AUTH, ROUTER, server } = vi.hoisted(() => ({
  AUTH: { user: { id: 1, role: "producer" }, loading: false },
  ROUTER: { push: () => {} },
  server: { account: null, posts: [], answer: null },
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => AUTH }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => createElement("a", { href, ...props }, children),
  useRouter: () => ROUTER,
}));
vi.mock("@/lib/api", () => ({
  default: {
    get: (url) => Promise.resolve({ data: url.endsWith("/statements") ? [] : server.account }),
    post: (url, body) => {
      server.posts.push([url, body]);
      return server.answer();
    },
  },
}));

import BillingPage from "../app/[locale]/producer/dashboard/billing/page";

const DETAILS = { payer_name: "נועה לוי", email: "noa@example.com", consented_on: "2027-01-03" };
const ACCOUNT = {
  state: "active",
  choose_until: null,
  stopped_since: null,
  reduced_ended: false,
  offered: [],
  approved: true,
  reduced_rate: false,
  track: "monthly",
  track_starts_on: "2027-01-01",
  prices: {
    version: 2,
    subscription_monthly_agorot: 4900,
    subscription_yearly_agorot: 49000,
    paid_booking_percent: 5,
    subscriber_booking_percent: 3,
    rescue_bag_fee_agorot: 200,
    subscriber_bag_fee_agorot: 100,
    threshold_paid_bookings_agorot: 100000,
    launch_joiner_months: 12,
  },
  receipts_open: true,
  receipt_details: null,
};
const words = he.dashboard.producer.billing.receipts;

const show = async (account) => {
  server.account = account;
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <BillingPage />
    </NextIntlClientProvider>,
  );
  await screen.findByTestId("billing-content");
  // The saved details stand under the two lists, hidden until both have come.
  await waitFor(() => expect(screen.queryByTestId("billing-history-loading")).toBeNull());
};
const nameField = () => screen.getByLabelText(words.name, { exact: false });
const emailField = () => screen.getByLabelText(words.email, { exact: false });
const box = () => screen.getByRole("checkbox");
const press = (name) => fireEvent.click(screen.getByRole("button", { name }));
const fill = (name, email) => {
  fireEvent.change(nameField(), { target: { value: name } });
  fireEvent.change(emailField(), { target: { value: email } });
};

beforeEach(() => {
  server.posts = [];
  server.answer = () => Promise.resolve({ data: { ...ACCOUNT, receipt_details: DETAILS } });
});

describe("the receipt details", () => {
  it("are not asked for until the server says so", async () => {
    await show({ ...ACCOUNT, receipts_open: false });
    expect(screen.queryByTestId("billing-receipts")).toBeNull();
  });

  it("say what is missing, one line per field, and send nothing", async () => {
    await show(ACCOUNT);
    expect(box()).not.toBeChecked();
    press(words.save);
    expect(screen.getByText(words.name_missing)).toBeInTheDocument();
    expect(screen.getByText(he.forms.missing.email)).toBeInTheDocument();
    expect(screen.getByText(words.consent_missing)).toBeInTheDocument();
    expect(nameField()).toHaveFocus();
    fill("נועה לוי", "noa@example.com");
    press(words.save);
    expect(box()).toHaveFocus();
    expect(box()).toHaveAccessibleDescription(words.consent_missing);
    expect(server.posts).toEqual([]);
  });

  it("are saved with the wording that was ticked, and then read back", async () => {
    await show(ACCOUNT);
    fill(" נועה לוי ", " noa@example.com ");
    fireEvent.click(box());
    press(words.save);
    const saved = await screen.findByTestId("billing-receipt-saved");
    expect(server.posts).toEqual([[
      "/producers/me/billing/receipt-details",
      { payer_name: "נועה לוי", email: "noa@example.com", consent: true, consent_version: SHARED.receipt_consent_version },
    ]]);
    expect(saved.textContent).toBe(
      "הקבלות יוצאות על שם נועה לוי ונשלחות אל noa@example.com. אישרתם קבלות במייל ב-03.01.2027.",
    );
    expect(screen.queryByTestId("billing-receipt-form")).toBeNull();
    expect(screen.getByRole("button", { name: words.change })).toHaveFocus();
  });

  it("a refusal keeps what was typed and says why", async () => {
    await show(ACCOUNT);
    fill("נועה לוי", "noa@example.com");
    fireEvent.click(box());
    server.answer = () => Promise.reject(new Error("down"));
    press(words.save);
    expect(await screen.findByText(words.save_error)).toBeInTheDocument();
    expect(nameField()).toHaveValue("נועה לוי");
    server.answer = () => Promise.reject({ response: { data: { detail: { code: "x", message: "הנוסח השתנה" } } } });
    press(words.save);
    expect(await screen.findByText("הנוסח השתנה")).toBeInTheDocument();
  });

  it("a change starts from what is saved, and asks for the consent again", async () => {
    await show({ ...ACCOUNT, receipt_details: DETAILS });
    press(words.change);
    await waitFor(() => expect(nameField()).toHaveFocus());
    expect(nameField()).toHaveValue(DETAILS.payer_name);
    expect(emailField()).toHaveValue(DETAILS.email);
    expect(box()).not.toBeChecked();
    press(he.report.cancel);
    expect(screen.getByTestId("billing-receipt-saved")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: words.change })).toHaveFocus();
    expect(server.posts).toEqual([]);
  });

  it("whoever does not want email has a way to write to us", async () => {
    await show(ACCOUNT);
    expect(screen.getByRole("link", { name: "כתבו לנו" })).toHaveAttribute("href", "/contact");
  });
});
