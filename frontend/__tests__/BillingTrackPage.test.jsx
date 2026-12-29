// MEH-3180 stage 3: «המסלול שלכם». Rendered with the REAL messages, so what is
// checked is what the owner reads about her money.
// States: error · no notice · a notice · launch joiner · approved · running ·
// stopped with no approval · opened again.
import { createElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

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
    // The monthly summaries have their own test (BillingStatements.test.jsx).
    get: (url) => url.includes("/statements/") ? server.detail : url.endsWith("/billing/receipts") ? Promise.resolve({ data: server.receipts ?? [] }) : url.endsWith("/statements") ? (server.hold ?? Promise.resolve({ data: server.summaries ?? [] })) : (server.account ? Promise.resolve({ data: server.account }) : Promise.reject(new Error("down"))),
    post: (url, body) => {
      server.posts.push([url, body]);
      return server.answer();
    },
  },
}));

import BillingPage from "../app/[locale]/producer/dashboard/billing/page";

const PRICES = {
  version: 3,
  subscription_monthly_agorot: 5500,
  subscription_yearly_agorot: 55000,
  paid_booking_percent: 4.5,
  subscriber_booking_percent: 1.5,
  rescue_bag_fee_agorot: 300,
  subscriber_bag_fee_agorot: 100,
  threshold_paid_bookings_agorot: 120000,
  launch_joiner_months: 12,
};
const LAUNCH = {
  state: "launch",
  choose_until: null,
  stopped_since: null,
  reduced_ended: false,
  offered: [],
  approved: false,
  reduced_rate: true,
  track: null,
  track_starts_on: null,
  prices: PRICES,
  receipts_open: false,
  receipt_details: null,
};
const NOTICE = {
  ...LAUNCH,
  state: "notice",
  choose_until: "2027-02-28",
  offered: ["monthly", "yearly", "commission"],
  reduced_rate: false,
};
const JOINER = { ...NOTICE, offered: ["commission"], reduced_rate: true };
const STOPPED = { ...NOTICE, state: "page_only", choose_until: null, stopped_since: "2027-03-01" };

const show = async (account, { locale = "he", messages = he } = {}) => {
  server.account = account;
  render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <BillingPage />
    </NextIntlClientProvider>,
  );
  return screen.findByTestId(account ? "billing-content" : "billing-error");
};
const tick = () => fireEvent.click(screen.getByRole("checkbox"));
const save = () => fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.billing.save }));

beforeEach(() => {
  server.hold = null;
  server.detail = null;
  server.receipts = null;
  vi.unstubAllEnvs();
  server.posts = [];
  server.summaries = [];
});

const SUMMARY = {
  id: "00000000-0000-4000-8000-000000000001", month: "2027-03", status: "due", bookings: 1, value_agorot: 150000,
  threshold_agorot: 100000, commission_agorot: 7500, subscription_fee_agorot: 0, adjustment_agorot: 0, total_agorot: 7500,
  report_until: "2027-04-15", can_report: false, open_reports: 0,
};

describe("one track on offer to a business that is not a launch joiner", () => {
  // No subscription is sold yet, so one track is also what a later joiner gets.
  it.each([["the notice", NOTICE], ["the stop", STOPPED]])("%s shows the full commission and no launch gift", async (_, account) => {
    const content = await show({ ...account, offered: ["commission"] });
    expect(content).not.toHaveTextContent("הצטרפתם בתקופת ההשקה");
    expect(content).not.toHaveTextContent("עמלה מופחתת");
    expect(screen.getByRole("radio")).not.toBeChecked();
    expect(screen.queryByTestId("billing-approve-only")).toBeNull();
  });
});

describe("the monthly summaries on the page", () => {
  it("show once charging began", async () => {
    server.summaries = [SUMMARY];
    await show({ ...LAUNCH, state: "active", track: "commission", track_starts_on: "2027-03-01", reduced_rate: false });
    expect(await screen.findByTestId("billing-summary")).toHaveTextContent("מרץ 2027");
  });

  it("never show at launch", async () => {
    server.summaries = [SUMMARY];
    await show(LAUNCH);
    await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
    expect(screen.queryByTestId("billing-summary")).toBeNull();
  });
});

describe("before a notice", () => {
  it("says everything is free and offers nothing to choose", async () => {
    expect(await show(LAUNCH)).toHaveTextContent("כרגע הכול בחינם");
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByTestId("billing-threshold")).toBeNull();
  });

  it("a failed read shows an error, never «הכול בחינם»", async () => {
    expect(await show(null)).toHaveTextContent("לא הצלחנו לטעון");
    expect(screen.queryByTestId("billing-free")).toBeNull();
    server.account = LAUNCH;
    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByTestId("billing-free")).toBeInTheDocument();
  });
});

describe("a notice with several tracks", () => {
  it("names the last free day, the day after it, and every price from the answer", async () => {
    const content = await show(NOTICE);
    expect(screen.getByTestId("billing-notice-lead")).toHaveTextContent("מ-01.03.2027 מתחילה עמלה");
    expect(screen.getByTestId("billing-notice-lead")).toHaveTextContent("עד 28.02.2027, כולל");
    expect(screen.getByTestId("billing-counted")).toHaveTextContent("החנות שלכם נשארת בחינם. העמלה היא רק על");
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    const words = content.textContent;
    expect(words).toMatch(/55\s?₪ לחודש, ועמלה של 1\.5%/);
    expect(words).toMatch(/550\s?₪ לשנה, ועמלה של 1\.5%/);
    expect(words).toContain("בלי מנויעמלה של 4.5% על הזמנה בתשלום, ובלי דמי מנוי.");
  });

  it("picks and ticks nothing for her, and says what happens without an approval", async () => {
    await show(NOTICE);
    for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByTestId("billing-no-choice")).toHaveTextContent("אם לא תאשרו עד 28.02.2027, לא נחייב אתכם");
    expect(screen.getByTestId("billing-no-choice")).toHaveTextContent("ייעצרו ב-01.03.2027");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("צריך לבחור אחת מהאפשרויות");
    expect(server.posts).toEqual([]);
    expect(screen.getAllByRole("radio")[0]).toHaveFocus();
  });

  it("a track without the tick is not sent; the tick is asked for by name", async () => {
    await show(NOTICE);
    fireEvent.click(screen.getAllByRole("radio")[0]);
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("צריך לסמן שאתם מאשרים");
    expect(server.posts).toEqual([]);
    expect(screen.getByRole("checkbox")).toHaveFocus();
    expect(screen.getByRole("checkbox")).toBeInvalid();
    tick();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("the tick links to the payment section, and what the commission is on stands right above it, at the rate of the track picked", async () => {
    await show(NOTICE);
    expect(screen.getByRole("link", { name: "התנאים לבתי עסק" })).toHaveAttribute("href", "/terms/business#pricing");
    const note = screen.getByRole("checkbox").closest("label").previousElementSibling;
    expect(note).toHaveTextContent(/על 1,?200\s?₪ הראשונים בכל חודש אין עמלה/);
    // 4.5% of the 2,400 above 1,200; then 1.5% of the same.
    expect(note).toHaveTextContent(/כשהעמלה 4\.5%: על הזמנות ב-3,?600\s?₪ משלמים 108\s?₪/);
    fireEvent.click(screen.getByRole("radio", { name: /^מנוי חודשי/ }));
    expect(note).toHaveTextContent(/כשהעמלה 1\.5%: על הזמנות ב-3,?600\s?₪ משלמים 36\s?₪/);
  });

  it("sends the approval with the price list on the screen, and confirms it", async () => {
    server.answer = () => Promise.resolve({ data: { ...NOTICE, approved: true, track: "yearly", track_starts_on: "2027-03-01" } });
    await show(NOTICE);
    fireEvent.click(screen.getByRole("radio", { name: /^מנוי שנתי/ }));
    tick();
    save();
    expect(await screen.findByTestId("billing-track-saved")).toHaveTextContent("המסלול מתחיל ב-01.03.2027");
    expect(server.posts).toEqual([["/producers/me/billing/track", { track: "yearly", price_list_version: 3, terms_accepted: true }]]);
    expect(screen.queryByTestId("billing-no-choice")).toBeNull();
    expect(screen.getByRole("checkbox")).not.toBeChecked(); // a change is approved again
    fireEvent.click(screen.getByRole("radio", { name: /^מנוי חודשי/ }));
    expect(screen.queryByTestId("billing-track-saved")).toBeNull(); // «saved» is about the other one
  });

  it("a choice saved on an earlier visit says so, and until when it can change", async () => {
    await show({ ...NOTICE, approved: true, track: "yearly", track_starts_on: "2027-03-01" });
    expect(screen.getByTestId("billing-choice-kept")).toHaveTextContent("הבחירה נשמרה. אפשר לשנות עד 28.02.2027, כולל.");
    fireEvent.click(screen.getByRole("radio", { name: /^מנוי חודשי/ }));
    expect(screen.queryByTestId("billing-choice-kept")).toBeNull(); // about the other one
  });

  it("a refusal is shown and nothing reads as saved", async () => {
    server.answer = () => Promise.reject({ response: { data: { detail: "המחירים השתנו" } } });
    await show(NOTICE);
    fireEvent.click(screen.getByRole("radio", { name: /^בלי מנוי/ }));
    tick();
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("המחירים השתנו");
    expect(screen.queryByTestId("billing-track-saved")).toBeNull();
  });

  it("opens on the track she already chose", async () => {
    await show({ ...NOTICE, approved: true, track: "monthly", track_starts_on: "2027-03-01" });
    expect(screen.getByRole("radio", { name: /^מנוי חודשי/ })).toBeChecked();
  });
});

describe("rescue bags", () => {
  it("their fee, and that they count, are named only while the pilot is on", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    const content = await show(NOTICE);
    expect(content).toHaveTextContent(/1\.5% על הזמנה בתשלום ו-1\s?₪ על סל הפתעה שנאסף/);
    expect(content).toHaveTextContent(/עמלה של 4\.5% על הזמנה בתשלום ו-3\s?₪ על סל הפתעה שנאסף/);
    expect(content).toHaveTextContent("קבוצות רכישה, סלי הפתעה והרשמות");
  });

  it("nothing about them while it is off", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "");
    expect(await show(NOTICE)).not.toHaveTextContent("סל הפתעה");
  });
});

describe("a launch joiner whose reduced months are over", () => {
  const ENDS = { ...NOTICE, state: "active", track: "commission", track_starts_on: "2026-01-01" };

  it("reads that the reduced rate ends, never that a commission begins", async () => {
    const content = await show(ENDS);
    expect(screen.getByTestId("billing-notice-lead")).toHaveTextContent(
      "העמלה המופחתת שלכם (1.5%) נגמרת ב-28.02.2027, כולל. עד אז בוחרים איך להמשיך מ-01.03.2027.",
    );
    expect(content).not.toHaveTextContent("הכול עדיין בחינם");
    expect(screen.queryByTestId("billing-counted")).toBeNull();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    // It was charged until now, so «without a charge» is only from the day after.
    expect(screen.getByTestId("billing-no-choice")).toHaveTextContent("על הזמנות מ-01.03.2027 ואילך לא תחויבו");
    expect(content).not.toHaveTextContent("בלי עמלה");
  });
});

it("nothing can be picked while the choice is being saved", async () => {
  await show(NOTICE);
  server.answer = () => new Promise(() => {});
  fireEvent.click(screen.getAllByRole("radio")[0]);
  tick();
  fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.billing.save }));
  for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
});

it("a track that already runs is not shown as the choice for after this notice", async () => {
  await show({ ...NOTICE, track: "commission", track_starts_on: "2026-01-01" });
  for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
  expect(screen.getByTestId("billing-no-choice")).toBeInTheDocument();
});

describe("a launch joiner", () => {
  const card = () => screen.getByTestId("billing-running");

  it("picks no track and is asked only to approve", async () => {
    const content = await show(JOINER);
    expect(card()).toHaveTextContent("עמלה מופחתת, בלי דמי מנוי");
    expect(screen.getByTestId("billing-counted")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(content).toHaveTextContent("1.5% על הזמנה בתשלום, ב-12 החודשים הראשונים");
    expect(content).toHaveTextContent("אין צורך לבחור מסלול, רק לאשר את תנאי התשלום");
    expect(screen.getByTestId("billing-no-choice")).toHaveTextContent("לא נחייב אתכם");
    expect(content).not.toHaveTextContent("איך ממשיכים?");
    expect(content).not.toHaveTextContent("המסלול שלכם מ-"); // nothing is hers before the tick
    expect(content).not.toHaveTextContent("4.5%");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("צריך לסמן");
    expect(server.posts).toEqual([]);
  });

  it("once approved reads that it is saved, with nothing left to press", async () => {
    server.answer = () =>
      Promise.resolve({ data: { ...JOINER, approved: true, track: "commission", track_starts_on: "2027-03-01" } });
    await show(JOINER);
    tick();
    save();
    expect(await screen.findByTestId("billing-track-saved")).toHaveTextContent("האישור נשמר. המסלול מתחיל ב-01.03.2027");
    expect(server.posts[0][1]).toEqual({ track: "commission", price_list_version: 3, terms_accepted: true });
    expect(card()).toHaveTextContent("המסלול שלכם מ-01.03.2027");
    // The form is gone. The focus moves in an effect, which may run after the message is found.
    const said = screen.getByTestId("billing-track-saved");
    await waitFor(() => expect(said).toHaveFocus());
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the last day passed with no approval", () => {
  it("says since when paid orders are stopped, that nothing was charged, and how to open them", async () => {
    const content = await show(STOPPED);
    expect(screen.getByTestId("billing-stopped")).toHaveTextContent("ההזמנות בתשלום נעצרו ב-01.03.2027");
    expect(screen.getByTestId("billing-stopped")).toHaveTextContent("לא חייבנו אתכם");
    expect(content).toHaveTextContent("ברגע שתאשרו, ההזמנות בתשלום ייפתחו שוב");
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.queryByTestId("billing-no-choice")).toBeNull(); // that day is behind her
  });

  it("after the reduced months never says «לא חייבנו»", async () => {
    await show({ ...STOPPED, reduced_ended: true });
    const words = screen.getByTestId("billing-stopped");
    expect(words).toHaveTextContent("על הזמנות שנספרו עד 28.02.2027 עוד חלה העמלה המופחתת");
    expect(words).toHaveTextContent("על הזמנות מ-01.03.2027 ואילך לא תחויבו");
    expect(words).not.toHaveTextContent("לא חייבנו");
  });

  it("a launch joiner who never approved still gets the reduced rate, and only ticks", async () => {
    const content = await show({ ...STOPPED, offered: ["commission"], reduced_rate: true });
    expect(screen.queryByRole("radio")).toBeNull();
    expect(content).toHaveTextContent("עמלה מופחתת, בלי דמי מנוי");
    expect(content).not.toHaveTextContent("המסלול שלכם מ-");
  });

  it("a late approval says paid orders are open again, beside the track that runs", async () => {
    server.answer = () =>
      Promise.resolve({
        data: { ...LAUNCH, state: "active", approved: false, reduced_rate: false, track: "commission", track_starts_on: "2027-04-10" },
      });
    await show(STOPPED);
    fireEvent.click(screen.getByRole("radio", { name: /^בלי מנוי/ }));
    tick();
    save();
    expect(await screen.findByTestId("billing-reopened")).toHaveTextContent("ההזמנות בתשלום פתוחות שוב");
    const said = screen.getByTestId("billing-reopened");
    await waitFor(() => expect(said).toHaveFocus());
    expect(screen.getByTestId("billing-running")).toHaveTextContent("מ-10.04.2027");
    expect(screen.queryByTestId("billing-stopped")).toBeNull();
  });
});

describe("the order of the page", () => {
  const RUNNING = { ...LAUNCH, state: "active", track: "commission", track_starts_on: "2027-03-01", reduced_rate: false, receipts_open: true };
  const before = (first, second) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("the track first; known receipt details stand after the sums", async () => {
    server.summaries = [SUMMARY];
    await show({ ...RUNNING, receipt_details: { payer_name: "נועה לוי", email: "noa@example.com", consented_on: "2027-01-03" } });
    const summary = await screen.findByTestId("billing-summary");
    expect(before(screen.getByTestId("billing-running"), screen.getByTestId("billing-threshold"))).toBe(true);
    expect(before(summary, screen.getByTestId("billing-receipts"))).toBe(true);
  });

  it("nothing below the summaries shows before they arrive, so nothing jumps", async () => {
    let arrive;
    server.hold = new Promise((resolve) => { arrive = resolve; });
    server.receipts = [{ id: "3f2504e0-4f89-41d3-9a0c-0305e82c3301", kind: "receipt", number: "1041", issued_on: "2027-02-10", amount_agorot: 4900, month: "2027-01", document_url: "https://receipts.example.com/1041" }];
    await show({ ...RUNNING, receipt_details: null });
    expect(await screen.findByTestId("billing-receipts-list")).not.toBeVisible();
    expect(screen.getByTestId("billing-history-loading")).toBeVisible();
    await act(async () => arrive({ data: [] }));
    expect(screen.getByTestId("billing-receipts-list")).toBeVisible();
    expect(screen.queryByTestId("billing-history-loading")).toBeNull();
  });

  it("waits for the bookings of a summary that opens by itself, or for their failure", async () => {
    let fail;
    server.detail = new Promise((_, reject) => { fail = reject; });
    server.summaries = [{ ...SUMMARY, can_report: true }];
    await show({ ...RUNNING, receipt_details: null });
    expect(await screen.findByTestId("billing-summary")).not.toBeVisible();
    await act(async () => fail(new Error("down")));
    expect(screen.getByTestId("billing-bookings-error")).toBeVisible();
    expect(screen.queryByTestId("billing-history-loading")).toBeNull();
  });

  it("missing receipt details are asked for before the sums", async () => {
    server.summaries = [SUMMARY];
    await show({ ...RUNNING, receipt_details: null });
    expect(before(screen.getByTestId("billing-receipts"), await screen.findByTestId("billing-summary"))).toBe(true);
  });
});

describe("after the notice", () => {
  it.each([
    [{ track: "commission", reduced_rate: true }, "עמלה מופחתת, בלי דמי מנוי", "1.5%"],
    [{ track: "commission", reduced_rate: false }, "בלי מנוי", "4.5%"],
  ])("shows the track that runs: %o", async (extra, name, percent) => {
    await show({ ...LAUNCH, state: "active", track_starts_on: "2027-03-01", ...extra });
    const card = screen.getByTestId("billing-running");
    expect(card).toHaveTextContent("מ-01.03.2027");
    expect(card).toHaveTextContent(name);
    expect(card).toHaveTextContent(percent);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByTestId("billing-threshold")).toHaveTextContent(/1,?200/);
  });
});

it("reads the same in English", async () => {
  const content = await show(NOTICE, { locale: "en", messages: en });
  expect(content).toHaveTextContent("a commission of 1.5% on paid bookings");
  expect(screen.getAllByRole("radio")).toHaveLength(3);
});
