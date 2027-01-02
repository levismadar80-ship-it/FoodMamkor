/**
 * Business sign-up: everything missing in a step is marked by ONE click, next to
 * the field it is about (Sapir 23/12/2026, mockup «signup-missing-fields»).
 *
 * States: 0 missing (no mark, the step advances) / 1 / 2 / many, untouched
 * (no mark before the click) and after the click; a mark leaves when its field
 * is fixed. Copy is real Hebrew here, so the ICU count forms run too.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import RegisterProducerClient from "@/app/[locale]/register/producer/RegisterProducerClient";
import { FreshSwr } from "./helpers/fresh-swr";
import { registerPosts } from "./helpers/register-post";
import { FARMER_DECLARATION_CATEGORIES } from "@/lib/farmer-declaration";
import he from "@/messages/he.json";
import api from "@/lib/api";
import Pressable from "@/components/ui/Pressable";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("way=form"), // past the list of ways (openerStart.js)
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => <span>{children}</span>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/register/producer",
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: null, loading: false, refreshUser: vi.fn() }),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/components/CitySearch", () => ({
  default: ({ value, onChange, id, "aria-invalid": ariaInvalid }) => (
    <input data-testid={id === "producer-city" ? "city" : id} id={id} aria-invalid={ariaInvalid} value={value || ""} onChange={(e) => onChange(e.target.value, { known: e.target.value !== "עירשלאקיימת" })} />
  ),
}));
vi.mock("@/components/ProducerOAuthButtons", () => ({
  default: ({ onError }) => <Pressable type="button" data-testid="oauth-fail" onClick={() => onError("oauth failed")}>oauth</Pressable>,
}));
vi.mock("@/components/CategorySelector", () => ({
  default: ({ onChange, categories }) => (
    <>
      {categories.map((c) => (
        <Pressable key={c.id} type="button" data-testid={`pick-${c.id}`} onClick={() => onChange(c.id)}>{c.name}</Pressable>
      ))}
    </>
  ),
}));

const V = he.auth.register.producer.validation;
const GROWER = FARMER_DECLARATION_CATEGORIES[0];
const ONE = "פרט אחד חסר או לא תקין";
const TWO = "שני פרטים חסרים או לא תקינים";
const many = (n) => `${n} פרטים חסרים או לא תקינים`;
const MATCH = { data: { match: { owner_email: "o***@example.com" } } };

const byId = (id) => screen.getByTestId(id);
const frame = (name) => within(byId(`register-frame-${name}`));
const type = (id, value) => fireEvent.change(byId(id), { target: { value } });
const click = (id) => fireEvent.click(byId(id));

async function open(kind) {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <RegisterProducerClient kind={kind} />
    </NextIntlClientProvider>,
    { wrapper: FreshSwr },
  );
  await screen.findByTestId("register-frame-account");
}
function passAccount() {
  type("register-account-name", "טסט");
  type("register-account-email", "t@example.com");
  type("register-account-password", "Abcdefgh1234");
  click("register-account-next");
}
function fillDetails() {
  type("register-details-name", "העסק שלי");
  type("register-details-phone", "0501234567");
  type("city", "תל אביב");
}
function passDetails() {
  fillDetails();
  click("register-fulfilment-onsite");
  click("register-details-next");
}

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn();
  api.post.mockReset().mockResolvedValue({ data: {} });
  api.get.mockReset().mockImplementation((url) =>
    Promise.resolve({ data: String(url).includes("categories") ? [{ id: 1, name: "לחם" }, { id: 2, name: GROWER }] : [] }),
  );
});
afterEach(() => vi.useRealTimers());

describe("step 1, account", () => {
  it("marks nothing before the click, and all three empty fields after it", async () => {
    await open();
    for (const id of ["name", "email", "password"]) expect(byId(`register-account-${id}`)).not.toHaveAttribute("aria-invalid");
    expect(frame("account").queryByRole("alert")).toBeNull();

    click("register-account-next");
    expect(byId("register-account-name")).toHaveAccessibleDescription(V.name_required);
    expect(byId("register-account-email")).toHaveAccessibleDescription(he.forms.missing.email);
    expect(byId("register-account-password")).toHaveAccessibleDescription(V.password_required);
    for (const id of ["name", "email", "password"]) expect(byId(`register-account-${id}`)).toHaveAttribute("aria-invalid", "true");
    expect(frame("account").getAllByRole("alert")).toHaveLength(1);
    expect(frame("account").getByRole("alert")).toHaveTextContent(many(3));
    expect(byId("register-account-name")).toHaveFocus();
  });

  it("a mark leaves when its field is fixed: 3, 2, 1, then none and the step advances", async () => {
    await open();
    click("register-account-next");
    type("register-account-name", "טסט");
    expect(byId("register-account-name")).not.toHaveAttribute("aria-invalid");
    expect(frame("account").getByRole("alert")).toHaveTextContent(TWO);
    type("register-account-email", "t@example.com");
    expect(frame("account").getByRole("alert")).toHaveTextContent(ONE);
    type("register-account-password", "short");
    expect(byId("register-account-password")).toHaveAccessibleDescription(V.password_complexity);
    type("register-account-password", "Abcdefgh1234");
    expect(frame("account").queryByRole("alert")).toBeNull();
    click("register-account-next");
    expect(byId("register-frame-details")).toBeInTheDocument();
  });

  it("checks the email on leaving the field, only when something was typed", async () => {
    await open();
    const email = byId("register-account-email");
    fireEvent.blur(email);
    expect(email).not.toHaveAttribute("aria-invalid");
    type("register-account-email", "not-an-email");
    expect(email).not.toHaveAttribute("aria-invalid");
    fireEvent.blur(email);
    expect(email).toHaveAccessibleDescription(he.forms.missing.email_invalid);
    // The count line would push «הבא» away from the finger that presses it.
    expect(frame("account").queryByRole("alert")).toBeNull();
    type("register-account-email", "t@example.com");
    expect(email).not.toHaveAttribute("aria-invalid");
  });

  it("focuses the first bad field, not the first field", async () => {
    await open();
    type("register-account-name", "טסט");
    type("register-account-email", "t@example.com");
    click("register-account-next");
    expect(byId("register-account-password")).toHaveFocus();
    expect(frame("account").getByRole("alert")).toHaveTextContent(ONE);
  });
});

describe("step 1, a failed Google sign-in after the click", () => {
  it("shows one alert, the sign-in's, and the count is back on the next click", async () => {
    await open();
    click("register-account-next");
    click("oauth-fail");
    expect(frame("account").getAllByRole("alert")).toHaveLength(1);
    expect(frame("account").getByRole("alert")).toHaveTextContent("oauth failed");
    click("register-account-next");
    expect(frame("account").getByRole("alert")).toHaveTextContent(many(3));
  });
});

describe("step 2, marks follow the form", () => {
  const UNKNOWN = "עירשלאקיימת";
  const label = (row) => `register-market-stand-label-${row}`;
  const town = (row) => `register-market-stand-city-${row}`;
  /** Name, phone and town filled; the market box ticked. */
  async function toStands() {
    await open();
    passAccount();
    fillDetails();
    click("register-fulfilment-market");
  }

  it("a field filled and emptied again is marked and counted again", async () => {
    await open();
    passAccount();
    click("register-details-next");
    type("register-details-name", "העסק שלי");
    type("city", UNKNOWN);
    expect(byId("city")).toHaveAttribute("aria-invalid", "true");
    expect(frame("details").getByText(V.city_pick_from_list)).toBeInTheDocument();
    expect(frame("details").getByRole("alert")).toHaveTextContent(many(3));
    type("register-details-name", "");
    expect(frame("details").getByRole("alert")).toHaveTextContent(many(4));
    click("register-fulfilment-delivery");
    expect(frame("details").getByRole("alert")).toHaveTextContent(many(3));
    click("register-fulfilment-delivery");
    expect(byId("register-fulfilment-error")).toBeInTheDocument();
    expect(frame("details").getByRole("alert")).toHaveTextContent(many(4));
  });

  it("going back a step and returning keeps the marks and the count together", async () => {
    await open();
    passAccount();
    click("register-details-next");
    click("register-details-back");
    click("register-account-next");
    expect(byId("register-details-name")).toHaveAttribute("aria-invalid", "true");
    expect(byId("register-fulfilment-error")).toBeInTheDocument();
    expect(frame("details").getByRole("alert")).toHaveTextContent(many(4));
  });

  it("market rows: every short field of every row is marked, counted, and the first is focused", async () => {
    await toStands();
    type(label(0), "שוק האיכרים");
    type(town(0), UNKNOWN);
    click("register-market-stand-add");
    type(label(1), "שוק הנמל");
    click("register-details-next");
    expect(byId(town(0))).toHaveAttribute("aria-invalid", "true");
    expect(byId(town(1))).toHaveAttribute("aria-invalid", "true");
    expect(byId(label(0))).not.toHaveAttribute("aria-invalid");
    expect(byId(label(1))).not.toHaveAttribute("aria-invalid");
    expect(byId("register-fulfilment-error")).toHaveTextContent(V.city_pick_from_list);
    expect(byId("register-fulfilment-error")).toHaveTextContent(he.market_stands.required_row);
    expect(frame("details").getByRole("alert")).toHaveTextContent(TWO);
    expect(byId(town(0))).toHaveFocus();
    type(town(0), "חיפה");
    expect(frame("details").getByRole("alert")).toHaveTextContent(ONE);
    type(town(1), "תל אביב");
    expect(frame("details").queryByRole("alert")).toBeNull();
    click("register-details-next");
    expect(byId("register-frame-category")).toBeInTheDocument();
  });
});

describe("a market with a town and no name", () => {
  it("the name is red, tied to its message, and alone in the count", async () => {
    await open();
    passAccount();
    fillDetails();
    click("register-fulfilment-market");
    type("register-market-stand-city-0", "חיפה");
    click("register-details-next");
    const name = byId("register-market-stand-label-0");
    expect(name).toHaveClass("border-error");
    expect(name).toHaveAccessibleDescription(he.market_stands.required_row);
    expect(name).toHaveFocus();
    expect(frame("details").getByRole("alert")).toHaveTextContent(ONE);
  });
});

describe("step 2, business", () => {
  it("marks the delivery question in the same click as the fields", async () => {
    await open();
    passAccount();
    expect(frame("details").queryByRole("alert")).toBeNull();
    click("register-details-next");
    expect(byId("register-details-name")).toHaveAttribute("aria-invalid", "true");
    expect(byId("register-details-phone")).toHaveAttribute("aria-invalid", "true");
    expect(byId("city")).toHaveAttribute("aria-invalid", "true");
    expect(byId("register-fulfilment")).toHaveAccessibleDescription(he.auth.register.producer.fields.fulfilment.required);
    expect(frame("details").getByRole("alert")).toHaveTextContent(many(4));
    expect(byId("register-details-name")).toHaveFocus();
  });

  it("only the delivery question missing: it gets the focus, and a pick clears it", async () => {
    await open();
    passAccount();
    fillDetails();
    click("register-details-next");
    expect(frame("details").getByRole("alert")).toHaveTextContent(ONE);
    expect(byId("register-fulfilment")).toHaveFocus();
    click("register-fulfilment-delivery");
    expect(frame("details").queryByRole("alert")).toBeNull();
    click("register-details-next");
    expect(byId("register-frame-category")).toBeInTheDocument();
  });
});

describe("step 3, category and consent", () => {
  it("marks the category and both consents together, and submits once all are done", async () => {
    await open();
    passAccount();
    passDetails();
    expect(frame("category").queryByRole("alert")).toBeNull();
    click("register-category-submit");
    expect(byId("register-category-error")).toHaveTextContent(V.category_required);
    expect(byId("register-consent-terms")).toHaveAccessibleDescription(V.terms_required);
    expect(byId("register-consent-declaration")).toHaveAccessibleDescription(V.declaration_required);
    expect(frame("category").getByRole("alert")).toHaveTextContent(many(3));
    expect(registerPosts(api.post)).toHaveLength(0);

    fireEvent.click(await screen.findByTestId("pick-1"));
    expect(frame("category").getByRole("alert")).toHaveTextContent(TWO);
    click("register-consent-terms");
    expect(byId("register-consent-terms")).not.toHaveAttribute("aria-invalid");
    click("register-consent-declaration");
    expect(frame("category").queryByRole("alert")).toBeNull();
    click("register-category-submit");
    await waitFor(() => expect(registerPosts(api.post)).toHaveLength(1));
  });

  it("category picked, boxes empty: the first empty box gets the focus", async () => {
    await open();
    passAccount();
    passDetails();
    fireEvent.click(await screen.findByTestId("pick-1"));
    click("register-consent-terms");
    click("register-category-submit");
    expect(byId("register-consent-declaration")).toHaveFocus();
    expect(frame("category").getByRole("alert")).toHaveTextContent(ONE);
  });

  it("a grower's third box is marked with the other two", async () => {
    await open();
    passAccount();
    passDetails();
    fireEvent.click(await screen.findByTestId("pick-2"));
    click("register-category-submit");
    expect(byId("register-consent-farmer")).toHaveAccessibleDescription(V.farmer_required);
    expect(frame("category").getByRole("alert")).toHaveTextContent(many(3));
  });
});

describe("the line by the phone", () => {
  const settle = () => act(async () => { await new Promise((r) => { setTimeout(r, 700); }); });

  it("no page found: the WhatsApp hint stays", async () => {
    await open();
    passAccount();
    type("register-details-phone", "0501234567");
    await settle();
    expect(screen.getByText(he.auth.register.producer.fields.phone_hint)).toBeInTheDocument();
    expect(screen.queryByTestId("register-phone-existing")).toBeNull();
  });

  it("a page found: the line replaces the hint, and its link goes to the card", async () => {
    api.post.mockImplementation((url) => Promise.resolve(url === "/producer-identity-check" ? MATCH : { data: {} }));
    await open();
    passAccount();
    type("register-details-phone", "0501234567");
    await settle();
    expect(byId("register-phone-existing")).toHaveTextContent("נראה שכבר יש חנות לעסק הזה. מה עושים?");
    // Still there for its height, hidden from everyone: the fields do not move.
    expect(screen.getByText(he.auth.register.producer.fields.phone_hint)).toHaveAttribute("aria-hidden", "true");
    fireEvent.click(byId("register-phone-existing-link"));
    expect(byId("register-identity-check")).toHaveFocus();
    // One lookup serves the line and the card.
    expect(api.post.mock.calls.filter(([url]) => url === "/producer-identity-check")).toHaveLength(1);
    // Another phone: the hint is back at once.
    type("register-details-phone", "050");
    expect(screen.queryByTestId("register-phone-existing")).toBeNull();
  });
});

describe("organizer", () => {
  it("no delivery question and no category: only what she is asked for is counted", async () => {
    await open("organizer");
    passAccount();
    click("register-details-next");
    expect(frame("details").getByRole("alert")).toHaveTextContent(many(3));
    fillDetails();
    click("register-details-next");
    click("register-story-submit");
    expect(frame("story").getByRole("alert")).toHaveTextContent(TWO);
    expect(byId("register-consent-terms")).toHaveFocus();
  });
});

describe("a saved draft brought back mid-way", () => {
  const seed = (form) => localStorage.setItem("producer_registration_draft", JSON.stringify(form));

  it("fills the marked fields: their marks leave and the count follows", async () => {
    seed({ city: "חיפה" });
    await open();
    passAccount();
    click("register-details-next");
    expect(frame("details").getByRole("alert")).toHaveTextContent(many(4));
    seed({ producer_name: "העסק שלי", city: "חיפה", city_known: true });
    click("register-draft-continue");
    expect(byId("register-details-name")).not.toHaveAttribute("aria-invalid");
    expect(byId("city")).not.toHaveAttribute("aria-invalid");
    expect(frame("details").getByRole("alert")).toHaveTextContent(TWO);
  });

  it("sent back from the last step: one alert, the one that says why she moved", async () => {
    seed({ city: "חיפה" });
    await open();
    passAccount();
    passDetails();
    seed({ producer_name: "", city: "חיפה" });
    click("register-draft-continue");
    click("pick-1");
    screen.getAllByRole("checkbox").forEach((box) => fireEvent.click(box));
    fireEvent.click(screen.getByText(he.auth.register.producer.actions.submit));
    await screen.findByTestId("register-frame-details");
    expect(byId("register-details-name")).toHaveFocus();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(byId("register-submit-gate-notice")).toBeInTheDocument();
    expect(registerPosts(api.post)).toHaveLength(0);
  });
});
