/**
 * MEH-4316 — «איך זה נראה ללקוחות» for a workshop and an event: ?preview=1 is
 * a preview only for the owner (or an admin). The rows that matter most are the
 * customer ones: a preview link that was shared must still take a sign-up.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { trackChannelClick } from "@/lib/contact-tracking";
import RegistrationCta from "@/components/RegistrationCta";
import { PreviewModeProvider } from "@/lib/preview-mode";
import EventDetailClient from "@/app/[locale]/events/[id]/EventDetailClient";
import ExperienceDetailClient from "@/app/[locale]/experiences/[id]/ExperienceDetailClient";

let auth = { user: null, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth, useOptionalAuth: () => auth }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/contact-tracking", () => ({ trackChannelClick: vi.fn() }));
vi.mock("@/lib/human-check", async (original) => ({ startHumanCheck: () => {}, ...(await original()), humanCheck: vi.fn(async () => []) }));
vi.mock("next/navigation", async (original) => ({
  ...(await original()),
  useParams: () => ({ id: "x1" }),
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/MiniMapLazy", () => ({ default: () => <span data-testid="pin" /> }));
vi.mock("@/components/SaveButton", () => ({ default: () => null }));
vi.mock("@/components/ReportButton", () => ({ default: () => null }));
vi.mock("@/components/ShareButton", () => ({ default: () => <span data-testid="share" /> }));

const EVENT = { id: "x1", title: "ערב טעימות", event_date: "2099-01-01", event_time: "19:00:00", producer_id: "p1", producer_name: "משק לדוגמה", registration_method: "site_form", is_active: true, price: 0 };
const WORKSHOP = { id: "x1", title: "סדנת לחם", status: "approved", event_date: "2099-01-01", event_time: "18:00:00", registration_method: "site_form", is_active: true, host: { id: "u1", name: "נועה" }, sessions: [] };
const OWNER = { id: "u1", producer_id: "p1", role: "producer" };

const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{node}</NextIntlClientProvider>);
const PAGES = [
  ["event", EventDetailClient, "initialEvent", EVENT],
  ["workshop", ExperienceDetailClient, "initialExperience", WORKSHOP],
];
const show = ([, Page, prop, item], extra = {}) => {
  api.get.mockImplementation(async (url) => ({ data: url === "/events" ? [] : { ...item, ...extra } }));
  return wrap(<Page {...{ [prop]: { ...item, ...extra } }} />);
};
const fillAndSend = () => {
  fireEvent.click(screen.getByTestId("registration-open"));
  for (const [id, value] of [["name", "דנה לוי"], ["phone", "0501234567"], ["email", "d@example.com"]]) {
    fireEvent.change(screen.getByLabelText(new RegExp(`^${he.forms[`${id}_label`] ?? he.registration.signup[id]}`)), { target: { value } });
  }
  fireEvent.submit(screen.getByTestId("registration-form"));
};

// The form asks the human check first and posts after it, so wait past both.
const expectNothingSent = async () => {
  expect(screen.getByTestId("registration-submit")).toBeDisabled();
  await act(() => new Promise((done) => setTimeout(done, 20)));
  expect(api.post).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockResolvedValue({ data: { status: "registered" } });
  auth = { user: null, loading: false };
  window.history.replaceState(null, "", "/?preview=1");
});
afterEach(() => window.history.replaceState(null, "", "/"));

describe.each(PAGES)("%s page with ?preview=1", (...page) => {
  const expectStripAndNoSignUp = async (/** @type {any} */ user) => {
    auth = { user, loading: false };
    show(page);
    expect(await screen.findByTestId("item-preview-banner")).toHaveTextContent(he.registration.preview.banner);
    fillAndSend();
    await expectNothingSent();
  };
  it("the owner sees the strip and cannot sign up", () => expectStripAndNoSignUp(OWNER));
  it("so does an admin", () => expectStripAndNoSignUp({ id: "a", role: "admin" }));

  it.each([["a guest", null], ["another business", { id: "u2", producer_id: "p2", role: "producer" }], ["a signed-in customer", { id: "u3", producer_id: null, role: "consumer" }]])(
    "%s who got the link signs up as usual", async (_who, user) => {
      auth = { user, loading: false };
      show(page);
      expect(screen.queryByTestId("item-preview-banner")).toBeNull();
      fillAndSend();
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    });

  it("while the account loads: no strip yet, and no live form", async () => {
    auth = { user: null, loading: true };
    show(page);
    expect(screen.queryByTestId("item-preview-banner")).toBeNull();
    fillAndSend();
    await expectNothingSent();
  });

  it("control: the owner without the flag gets the ordinary page", async () => {
    window.history.replaceState(null, "", "/");
    auth = { user: OWNER, loading: false };
    show(page);
    expect(screen.queryByTestId("item-preview-banner")).toBeNull();
    fillAndSend();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
  });

  it("cancelled: no sign-up, in preview too", async () => {
    auth = { user: OWNER, loading: false };
    show(page, { is_active: false });
    expect(screen.queryByTestId("registration-open")).toBeNull();
  });
});

describe("a workshop at the host's home", () => {
  const AT_HOME = { location_type: "home", city: "חיפה", address: "הגפן 12", lat: 32.8, lng: 35 };
  it("her preview hides the address and the pin, as for customers", async () => {
    auth = { user: OWNER, loading: false };
    show(PAGES[1], AT_HOME);
    expect(await screen.findByTestId("item-preview-banner")).toBeInTheDocument();
    expect(screen.queryByText(/הגפן 12/)).toBeNull();
    expect(screen.queryByTestId("pin")).toBeNull();
  });
  it("control: without the flag she sees her own", async () => {
    window.history.replaceState(null, "", "/");
    auth = { user: OWNER, loading: false };
    show(PAGES[1], AT_HOME);
    expect(await screen.findByText(/הגפן 12/)).toBeInTheDocument();
    expect(screen.getByTestId("pin")).toBeInTheDocument();
  });
});

describe("a workshop waiting for approval", () => {
  it("shows its owner the sign-up button, without share", async () => {
    auth = { user: OWNER, loading: false };
    show(PAGES[1], { status: "pending" });
    expect(await screen.findByTestId("registration-open")).toBeInTheDocument();
    expect(screen.queryByTestId("share")).toBeNull();
  });
  it("control: not without the flag", async () => {
    window.history.replaceState(null, "", "/");
    auth = { user: OWNER, loading: false };
    show(PAGES[1], { status: "pending" });
    expect(screen.queryByTestId("registration-open")).toBeNull();
  });
});

describe("RegistrationCta in preview: links are visible and dead", () => {
  it.each([
    ["whatsapp", { phone: "050-1234567" }, "registration-whatsapp"],
    ["phone", { phone: "04-6543210" }, "registration-phone"],
    ["external_url", { url: "https://example.com/t" }, "registration-external"],
    ["site_form", { phone: "050-1234567" }, "registration-question"],
  ])("%s", (method, more, testId) => {
    wrap(<PreviewModeProvider><RegistrationCta kind="events" itemId="x1" title="ערב" producerId="p1" method={method} isFull={false} {...more} /></PreviewModeProvider>);
    const link = screen.getByTestId(testId);
    expect(link).not.toHaveAttribute("href");
    expect(link).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(link);
    expect(trackChannelClick).not.toHaveBeenCalled();
  });
});
