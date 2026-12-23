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

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={typeof href === "string" ? href : "#"} {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/register/producer",
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: null, loading: false, refreshUser: vi.fn() }),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/components/CitySearch", () => ({
  default: ({ value, onChange, id, "aria-invalid": ariaInvalid }) => (
    <input data-testid="city" id={id} aria-invalid={ariaInvalid} value={value || ""} onChange={(e) => onChange(e.target.value, { known: true })} />
  ),
}));
vi.mock("@/components/CategorySelector", () => ({
  default: ({ onChange, categories }) => (
    <>
      {categories.map((c) => (
        <button key={c.id} type="button" data-testid={`pick-${c.id}`} onClick={() => onChange(c.id)}>{c.name}</button>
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
    expect(byId("register-account-email")).toHaveAccessibleDescription(V.email_required);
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
    expect(email).toHaveAccessibleDescription(V.email_invalid);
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
    expect(byId("register-phone-existing")).toHaveTextContent("נראה שכבר יש עמוד לעסק הזה. מה עושים?");
    expect(screen.queryByText(he.auth.register.producer.fields.phone_hint)).toBeNull();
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
