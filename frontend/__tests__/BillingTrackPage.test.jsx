// MEH-3180 stage 3: «המסלול שלכם». Rendered with the REAL messages, so what is
// checked is what the owner reads about her money.
// States: error · no notice · must choose · launch joiner · chosen · running.
import { createElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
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
    get: (url) => url.endsWith("/statements") ? Promise.resolve({ data: server.summaries ?? [] }) : (server.account ? Promise.resolve({ data: server.account }) : Promise.reject(new Error("down"))),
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
  offered: [],
  must_choose: false,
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
  must_choose: true,
  reduced_rate: false,
};
const JOINER = { ...NOTICE, offered: [], must_choose: false, reduced_rate: true };

const show = async (account, { locale = "he", messages = he } = {}) => {
  server.account = account;
  render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <BillingPage />
    </NextIntlClientProvider>,
  );
  return screen.findByTestId(account ? "billing-content" : "billing-error");
};
const save = () => fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.billing.save }));

beforeEach(() => {
  vi.unstubAllEnvs();
  server.posts = [];
  server.summaries = [];
});

const SUMMARY = {
  id: "00000000-0000-4000-8000-000000000001", month: "2027-03", status: "due", bookings: 1, value_agorot: 150000,
  threshold_agorot: 100000, commission_agorot: 7500, subscription_fee_agorot: 0, adjustment_agorot: 0, total_agorot: 7500,
  report_until: "2027-04-15", can_report: false, open_reports: 0,
};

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

describe("a notice that asks for a choice", () => {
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

  it("picks nothing for her, and says what happens without a choice", async () => {
    await show(NOTICE);
    for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
    expect(screen.getByTestId("billing-no-choice")).toHaveTextContent("תמשיכו בלי מנוי, עם עמלה של 4.5%");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("צריך לבחור אחת מהאפשרויות");
    expect(server.posts).toEqual([]);
    expect(screen.getAllByRole("radio")[0]).toHaveFocus();
  });

  it("sends the choice with the price list on the screen, and confirms it", async () => {
    server.answer = () => Promise.resolve({ data: { ...NOTICE, track: "yearly", track_starts_on: "2027-03-01" } });
    await show(NOTICE);
    fireEvent.click(screen.getByRole("radio", { name: /^מנוי שנתי/ }));
    save();
    expect(await screen.findByTestId("billing-track-saved")).toHaveTextContent("תתחיל ב-01.03.2027");
    expect(server.posts).toEqual([["/producers/me/billing/track", { track: "yearly", price_list_version: 3 }]]);
    expect(screen.queryByTestId("billing-no-choice")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /^מנוי חודשי/ }));
    expect(screen.queryByTestId("billing-track-saved")).toBeNull(); // «saved» is about the other one
  });

  it("a refusal is shown and nothing reads as saved", async () => {
    server.answer = () => Promise.reject({ response: { data: { detail: "המחירים השתנו" } } });
    await show(NOTICE);
    fireEvent.click(screen.getByRole("radio", { name: /^בלי מנוי/ }));
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("המחירים השתנו");
    expect(screen.queryByTestId("billing-track-saved")).toBeNull();
  });

  it("opens on the track she already chose", async () => {
    await show({ ...NOTICE, track: "monthly", track_starts_on: "2027-03-01" });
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
    expect(screen.getByTestId("billing-no-choice")).toBeInTheDocument();
  });
});

it("nothing can be picked while the choice is being saved", async () => {
  await show(NOTICE);
  server.answer = () => new Promise(() => {});
  fireEvent.click(screen.getAllByRole("radio")[0]);
  fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.billing.save }));
  for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
});

it("a track that already runs is not shown as the choice for after this notice", async () => {
  await show({ ...NOTICE, track: "commission", track_starts_on: "2026-01-01" });
  for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
  expect(screen.getByTestId("billing-no-choice")).toBeInTheDocument();
});

describe("a launch joiner", () => {
  it("is on the reduced rate already and has nothing to do", async () => {
    const content = await show(JOINER);
    expect(screen.getByTestId("billing-running")).toHaveTextContent("מנוי עמלה מופחתת במתנה");
    expect(screen.getByTestId("billing-counted")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("button", { name: he.dashboard.producer.billing.save })).toBeNull();
    expect(content).toHaveTextContent("1.5% על הזמנה בתשלום, בלי דמי מנוי, ב-12 החודשים הראשונים");
    expect(content).toHaveTextContent("אין צורך לעשות דבר");
    expect(content).not.toHaveTextContent("איך ממשיכים?");
    expect(content).not.toHaveTextContent("4.5%");
  });
});

describe("after the notice", () => {
  it.each([
    [{ track: "commission", reduced_rate: true }, "מנוי עמלה מופחתת במתנה", "1.5%"],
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
