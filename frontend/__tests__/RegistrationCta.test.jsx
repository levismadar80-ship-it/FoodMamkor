/**
 * MEH-2768 — the public sign-up CTA, one cell per «איך נרשמים?» method, plus
 * the channel-missing cells (the recipient-less wa.me that started MEH-2762)
 * and the on-site form's submit / 409 / 422 paths.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { registerApiErrorResolver } from "@/lib/errors";
import RegistrationCta from "@/components/RegistrationCta";

const { humanCheck } = vi.hoisted(() => ({ humanCheck: vi.fn(async () => []) }));
vi.mock("@/lib/human-check", async (original) => ({ startHumanCheck: () => {}, ...(await original()), humanCheck }));
const TOKEN = { headers: { "X-Human-Check": "token-1" } };
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));
// MEH-3112: the signed-in account the sign-up form prefills from (null = guest).
let mockAuth = null;
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => mockAuth }));

const C = he.registration.cta;
// Email and phone carry the shared fields' own labels.
const S = { ...he.registration.signup, phone: he.forms.phone_label, email: he.forms.email_label };

function cta(props) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <RegistrationCta kind="experiences" itemId="x1" title="סדנת מחמצת" isFull={false} {...props} />
    </NextIntlClientProvider>,
  );
}
const anyCta = () => document.querySelector('[data-testid^="registration-"]');

beforeEach(() => vi.clearAllMocks());

describe("RegistrationCta — by method", () => {
  it("whatsapp + mobile → «הרשמה בוואטסאפ» to that number", () => {
    cta({ method: "whatsapp", phone: "050-1234567" });
    const a = screen.getByTestId("registration-whatsapp");
    expect(a.textContent).toBe(C.whatsapp);
    expect(a.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/972501234567\?text=/);
  });

  it("whatsapp + landline → a call, never a recipient-less wa.me", () => {
    cta({ method: "whatsapp", phone: "04-6543210" });
    expect(document.querySelector('a[href*="wa.me"]')).toBeNull();
    expect(screen.getByTestId("registration-phone").getAttribute("href")).toBe("tel:046543210");
  });

  it("whatsapp + no phone → nothing", () => {
    cta({ method: "whatsapp", phone: null });
    expect(anyCta()).toBeNull();
  });

  it("phone → «התקשרות להרשמה» (tel:)", () => {
    cta({ method: "phone", phone: "04-6543210" });
    const a = screen.getByTestId("registration-phone");
    expect(a.textContent).toBe(C.phone);
  });

  it("external_url → «להרשמה» with a drawn arrow to the owner's link; none without a link", () => {
    const { unmount } = cta({ method: "external_url", url: "https://example.com/t" });
    const a = screen.getByTestId("registration-external");
    expect(a.textContent.trim()).toBe(C.external);
    expect(within(a).getByTestId("mark-next")).toBeInTheDocument();
    expect(a.getAttribute("href")).toBe("https://example.com/t");
    unmount();
    cta({ method: "external_url", url: null });
    expect(anyCta()).toBeNull();
  });

  it("site_form → the sign-up button + «שאלה» via WhatsApp", () => {
    cta({ method: "site_form", phone: "050-1234567" });
    expect(screen.getByTestId("registration-open").textContent).toBe(C.signup_experience);
    expect(screen.getByTestId("registration-question").textContent).toBe(he.ticket.ask);
    expect(screen.getByTestId("registration-question").getAttribute("href")).toMatch(/wa\.me\/972501234567/);
    expect(screen.queryByTestId("registration-form")).toBeNull();
  });

  it("site_form on an event says «הרשמה לאירוע»; no phone → no question link", () => {
    cta({ kind: "events", method: "site_form", phone: null });
    expect(screen.getByTestId("registration-open").textContent).toBe(C.signup_event);
    expect(screen.queryByTestId("registration-question")).toBeNull();
  });

  it("full, off-site method → the waitlist link when given, else «אין יותר מקומות»", () => {
    const { unmount } = cta({ method: "whatsapp", phone: "050-1234567", isFull: true, waitlistHref: "https://wa.me/972501234567?text=x", waitlistLabel: "ww" });
    expect(screen.getByTestId("registration-waitlist").textContent).toBe("ww");
    expect(screen.getByTestId("registration-full").textContent).toBe(he.events.no_places);
    expect(screen.queryByTestId("registration-open")).toBeNull();
    unmount();
    cta({ method: "phone", phone: "050-1234567", isFull: true });
    expect(screen.getByTestId("registration-full").textContent).toBe(he.events.no_places);
    expect(screen.queryByTestId("registration-open")).toBeNull();
  });
});

describe("MEH-4080 — «בלי הרשמה» on an event", () => {
  it("one approved line, and no button, link or form — even with a phone", () => {
    cta({ kind: "events", method: "none", phone: "050-1234567" });
    expect(screen.getByTestId("registration-none").textContent).toBe(C.none);
    expect(screen.queryByTestId("registration-open")).toBeNull();
    expect(screen.queryByTestId("registration-question")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("a «full» flag never turns it into «אין יותר מקומות»", () => {
    cta({ kind: "events", method: "none", isFull: true });
    expect(screen.getByTestId("registration-none").textContent).toBe(C.none);
    expect(screen.queryByTestId("registration-full")).toBeNull();
  });
});

describe("MEH-3180 — the server takes no sign-up now", () => {
  it.each([false, true])("one line, and no form, waitlist or bar (full: %s)", (isFull) => {
    cta({ method: "site_form", phone: "050-1234567", closed: true, isFull });
    expect(screen.getByTestId("registration-closed").textContent).toBe(C.closed);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("MEH-4821 — what she signs up to, above the form", () => {
  it.each([
    ["a date and a business", { day: "9", month: "ינו׳", when: "יום שבת, 10:00" }, "מאפיית רוח השדה", "יום שבת, 10:00 · מאפיית רוח השדה"],
    ["no date: the business alone", null, "מאפיית רוח השדה", "מאפיית רוח השדה"],
    ["neither: the name alone, no empty line", null, null, null],
  ])("%s", (_case, date, producerName, line) => {
    cta({ method: "site_form", date, producerName });
    fireEvent.click(screen.getByTestId("registration-open"));
    const summary = screen.getByTestId("registration-summary");
    expect([...summary.querySelectorAll("p")].map((p) => p.textContent)).toEqual(["סדנת מחמצת", ...(line ? [line] : [])]);
    expect(summary.textContent.includes("ינו׳")).toBe(Boolean(date));
    // The tile is hidden from a screen reader, so the day is also in words.
    expect(within(summary).queryAllByText(/^\d+ ינו׳$/)).toHaveLength(date ? 1 : 0);
  });
});

describe("MEH-4467 — «הערה לבית העסק, לא חובה»", () => {
  it.each([["  אלרגיה לאגוזים ", "אלרגיה לאגוזים"], ["   ", undefined]])("«%s» is sent as %s", async (typed, sent) => {
    api.post.mockResolvedValue({ data: { status: "registered" } });
    cta({ method: "site_form" });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(screen.getByLabelText(new RegExp(S.name)), { target: { value: "נועה כהן" } });
    fireEvent.change(screen.getByLabelText(new RegExp(S.phone)), { target: { value: "050-1112233" } });
    fireEvent.change(screen.getByLabelText(new RegExp(S.email)), { target: { value: "noa@example.com" } });
    // MEH-4821: one line until she asks for it, then the field, with the focus in it.
    expect(screen.queryByTestId("registration-note")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "הערה לבית העסק, למשל אלרגיה" }));
    expect(screen.getByLabelText(he.common.signup_note)).toHaveFocus();
    fireEvent.change(screen.getByLabelText(he.common.signup_note), { target: { value: typed } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].note).toBe(sent);
  });
});

describe("MEH-3315 — «כמה אנשים»", () => {
  it("the form offers 1–10, defaults to 1, and posts the chosen party", async () => {
    api.post.mockResolvedValue({ data: { status: "registered" } });
    cta({ method: "site_form" });
    fireEvent.click(screen.getByTestId("registration-open"));
    const party = screen.getByLabelText(S.party_size, { exact: false });
    expect(party.value).toBe("1");
    expect([...party.querySelectorAll("option")].map((o) => o.value)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    fireEvent.change(document.getElementById("signup-name"), { target: { value: "נועה כהן" } });
    fireEvent.change(document.getElementById("signup-phone"), { target: { value: "050-1112233" } });
    fireEvent.change(document.getElementById("signup-email"), { target: { value: "noa@example.com" } });
    fireEvent.change(party, { target: { value: "4" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].party_size).toBe(4);
  });

  it.each([
    [8, 8],
    [2, 2],
    [30, 10],
    [null, 10],
  ])("max %s participants → the party list ends at %s", (maxParty, last) => {
    cta({ method: "site_form", maxParty });
    fireEvent.click(screen.getByTestId("registration-open"));
    const party = screen.getByLabelText(S.party_size, { exact: false });
    const values = within(party).getAllByRole("option").map((o) => o.textContent);
    expect(values).toEqual(Array.from({ length: last }, (_, i) => String(i + 1)));
  });

  // MEH-4821 (31/12 sweep): a list with one option is no choice.
  it("a workshop for one person asks for no number, and sends 1", async () => {
    api.post.mockResolvedValue({ data: { status: "registered" } });
    cta({ method: "site_form", maxParty: 1 });
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(screen.queryByTestId("registration-party")).toBeNull();
    fireEvent.change(screen.getAllByLabelText(S.name, { exact: false })[0], { target: { value: "נועה כהן" } });
    fireEvent.change(screen.getByLabelText(S.phone, { exact: false }), { target: { value: "050-1112233" } });
    fireEvent.change(screen.getByLabelText(S.email, { exact: false }), { target: { value: "noa@example.com" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].party_size).toBe(1);
  });

  // Skills sweep 24/12, finding 4: several people, one visible total.
  it.each([
    [220, "4", "סה״כ: 4 × 220\u00A0₪ = 880\u00A0₪"],
    [220, "1", null],
    [null, "4", null],
    [0, "4", null],
  ])("price %s for %s people → total line %s", (pricePerPerson, people, line) => {
    cta({ method: "site_form", pricePerPerson });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(screen.getByLabelText(S.party_size, { exact: false }), { target: { value: people } });
    expect(screen.queryByTestId("registration-total")?.textContent ?? null).toBe(line);
  });

  it("a full workshop (waitlist) shows no total: nothing is being paid for", () => {
    cta({ method: "site_form", pricePerPerson: 220, isFull: true });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(screen.getByLabelText(S.party_size, { exact: false }), { target: { value: "4" } });
    expect(screen.queryByTestId("registration-total")).toBeNull();
  });

  it.each([
    ["a paid sign-up", { paid: true }, true],
    ["a free one", { paid: false }, false],
    ["a paid one that is full (waitlist)", { paid: true, isFull: true }, false],
    ["a paid workshop with no date yet", { paid: true, interest: true }, false],
  ])("%s: the cancel terms beside the button = %s", (_name, props, shown) => {
    cta({ method: "site_form", ...props });
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(screen.getByTestId("registration-submit")).toBeInTheDocument(); // control: the form is open
    expect(Boolean(screen.queryByText(S.cancel_terms))).toBe(shown);
  });

  it("not enough places → the server's «נשארו רק 2 מקומות» in the banner", async () => {
    api.post.mockRejectedValue({ response: { status: 409, data: { detail: { code: "registration_not_enough", message: "נשארו רק 2 מקומות" } } } });
    cta({ method: "site_form" });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(screen.getByLabelText(/שם/), { target: { value: "נועה כהן" } });
    fireEvent.change(screen.getByLabelText(/טלפון/), { target: { value: "050-1112233" } });
    fireEvent.change(document.getElementById("signup-email"), { target: { value: "noa@example.com" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    expect(await screen.findByText("נשארו רק 2 מקומות")).toBeInTheDocument();
    // the same filled form can still join the waitlist
    api.post.mockReset();
    api.post.mockResolvedValue({ data: { status: "waitlisted" } });
    fireEvent.click(screen.getByTestId("registration-join-waitlist"));
    await waitFor(() => expect(screen.getByTestId("registration-success").textContent).toBe(S.waitlist_success_title + S.waitlist_success));
    expect(api.post.mock.calls[0][1].waitlist).toBe(true);
  });

  it("no room to add people to her own sign-up → says how many, and offers no waitlist (MEH-4821)", async () => {
    api.post.mockRejectedValue({ response: { status: 409, data: { detail: { code: "registration_change_no_room", message: "יש מקום רק לעוד אדם אחד. ההרשמה שלכם לא השתנתה." } } } });
    cta({ method: "site_form" });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(screen.getByLabelText(/שם/), { target: { value: "נועה כהן" } });
    fireEvent.change(screen.getByLabelText(/טלפון/), { target: { value: "050-1112233" } });
    fireEvent.change(document.getElementById("signup-email"), { target: { value: "noa@example.com" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    expect(await screen.findByText("יש מקום רק לעוד אדם אחד. ההרשמה שלכם לא השתנתה.")).toBeInTheDocument();
    expect(screen.queryByTestId("registration-join-waitlist")).toBeNull();
  });

  it("too many tries → says so in the banner", async () => {
    api.post.mockRejectedValue({ response: { status: 429, data: { error: "Rate limit exceeded: 5 per 1 minute", detail: { code: "rate_limited_day", message: "עברית מהשרת" } } } });
    registerApiErrorResolver((code) => (code === "rate_limited_day" ? "Try again tomorrow" : null));
    cta({ method: "site_form" });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(screen.getByLabelText(/שם/), { target: { value: "נועה כהן" } });
    fireEvent.change(screen.getByLabelText(/טלפון/), { target: { value: "050-1112233" } });
    fireEvent.change(screen.getByLabelText(/מייל/), { target: { value: "noa@example.com" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    // The page's language, not the Hebrew fallback the server also sends.
    expect(await screen.findByText("Try again tomorrow")).toBeInTheDocument();
    registerApiErrorResolver(undefined);
  });

  it("any other 409 offers no waitlist button", async () => {
    api.post.mockRejectedValue({ response: { status: 409, data: { detail: { code: "registration_closed", message: "ההרשמה נסגרה" } } } });
    cta({ method: "site_form" });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(document.getElementById("signup-name"), { target: { value: "נועה כהן" } });
    fireEvent.change(document.getElementById("signup-phone"), { target: { value: "050-1112233" } });
    fireEvent.change(document.getElementById("signup-email"), { target: { value: "noa@example.com" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    expect(await screen.findByText("ההרשמה נסגרה")).toBeInTheDocument();
    expect(screen.queryByTestId("registration-join-waitlist")).toBeNull();
  });
  it("a full waiting list removes the form: there is nothing left to send", async () => {
    api.post.mockRejectedValue({ response: { status: 409, data: { detail: { code: "waitlist_full", message: "רשימת ההמתנה מלאה" } } } });
    const had = Element.prototype.scrollIntoView;
    const seen = [];
    Element.prototype.scrollIntoView = function record() { seen.push(this.dataset.testid); };
    cta({ method: "site_form" });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(document.getElementById("signup-name"), { target: { value: "נועה כהן" } });
    fireEvent.change(document.getElementById("signup-phone"), { target: { value: "050-1112233" } });
    fireEvent.change(document.getElementById("signup-email"), { target: { value: "noa@example.com" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    expect(await screen.findByText("רשימת ההמתנה מלאה")).toHaveAttribute("role", "status");
    expect(screen.queryByTestId("registration-join-waitlist")).toBeNull();
    expect(screen.queryByTestId("registration-form")).toBeNull();
    // The form was taller: without this the line lands under the sticky header.
    Element.prototype.scrollIntoView = had;
    expect(seen).toContain("registration-list-full");
  });
});

describe("MEH-3314 — a full on-site form is the waitlist", () => {
  const fullForm = (props = {}) => cta({ method: "site_form", isFull: true, ...props });

  it("full site_form → «אין יותר מקומות» and «להצטרף לרשימת ההמתנה», even with a WhatsApp waitlist link", () => {
    fullForm({ waitlistHref: "https://wa.me/972501234567?text=x", waitlistLabel: "ww" });
    expect(screen.getByTestId("registration-full").textContent).toBe(he.events.no_places);
    expect(screen.getByTestId("registration-open").textContent).toBe(C.waitlist_join);
    expect(screen.queryByTestId("registration-waitlist")).toBeNull();
  });

  it("open, the form is headed by the list's name, not by the button's words", () => {
    fullForm({ phone: null });
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(screen.getByRole("heading", { name: new RegExp(`^${C.waitlist_heading}`) })).toBeTruthy();
  });

  it("not full → the plain sign-up, no waitlist wording", () => {
    cta({ method: "site_form" });
    expect(screen.getByTestId("registration-open").textContent).toBe(C.signup_experience);
    expect(screen.queryByTestId("registration-full")).toBeNull();
  });

  it("submit posts waitlist: true and shows the waitlist confirmation", async () => {
    api.post.mockResolvedValue({ data: { status: "waitlisted" } });
    fullForm();
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(screen.getByTestId("registration-submit").textContent).toBe(S.waitlist_submit);
    fireEvent.change(document.getElementById("signup-name"), { target: { value: "נועה כהן" } });
    fireEvent.change(document.getElementById("signup-phone"), { target: { value: "050-1112233" } });
    fireEvent.change(document.getElementById("signup-email"), { target: { value: "noa@example.com" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    await waitFor(() => expect(screen.getByTestId("registration-success").textContent).toBe(S.waitlist_success_title + S.waitlist_success));
    expect(api.post).toHaveBeenCalledWith("/experiences/x1/registrations", {
      name: "נועה כהן",
      phone: "050-1112233",
      email: "noa@example.com",
      party_size: 1,
      waitlist: true,
    });
  });

  it("a place freed before submit → the server registers her, and the page says so", async () => {
    api.post.mockResolvedValue({ data: { status: "registered" } });
    fullForm();
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(document.getElementById("signup-name"), { target: { value: "נועה כהן" } });
    fireEvent.change(document.getElementById("signup-phone"), { target: { value: "050-1112233" } });
    fireEvent.change(document.getElementById("signup-email"), { target: { value: "noa@example.com" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    await waitFor(() => expect(screen.getByTestId("registration-success").textContent).toBe(S.success_title + S.success));
  });
});

describe("RegistrationCta — the on-site form", () => {
  function openForm() {
    cta({ method: "site_form", phone: "050-1234567" });
    fireEvent.click(screen.getByTestId("registration-open"));
  }
  const fill = (name, phone, email) => {
    fireEvent.change(document.getElementById("signup-name"), { target: { value: name } });
    fireEvent.change(document.getElementById("signup-phone"), { target: { value: phone } });
    fireEvent.change(document.getElementById("signup-email"), { target: { value: email } });
  };
  const send = () => fireEvent.click(screen.getByTestId("registration-submit"));

  it("opens with the approved fields and privacy line, focus on the name", () => {
    openForm();
    for (const k of ["name", "phone", "email", "submit", "privacy"]) expect(screen.getAllByText(S[k], { exact: false })[0]).toBeInTheDocument();
    expect(document.activeElement.id).toBe("signup-name");
  });

  // MEH-2777 — the notice-at-collection half. The approved sentence was
  // already here as a bare <p>; what it lacked is the link, which is the
  // thing MEH-1981's component exists to add. The assertion below is what
  // separates the two: the old <p> passed the "privacy line" case above and
  // would fail every line of this one.
  it("the privacy line is the notice-at-collection component, with a /privacy link", () => {
    openForm();
    const notice = screen.getByTestId("registration-collection-notice");
    expect(notice).toHaveTextContent(S.privacy);

    const link = screen.getByTestId("registration-collection-notice-link");
    // No «/he» prefix, for two reasons that both hold: routing.js is
    // localePrefix "as-needed" with he as the default, AND next-intl's Link
    // needs a Next router context jsdom does not provide, so it emits the
    // bare path in either locale here. So this does NOT prove the link is
    // locale-aware — an /en case was written, measured, and deleted because it
    // reads "/privacy" too. Same limit CollectionNoticeApprovedCopy.test.jsx:141
    // records for the eight other notices; the locale prefix is an e2e claim.
    // What this DOES prove, which is the point of the change, is that a link
    // to the policy exists at all — the old bare <p> had none.
    expect(link).toHaveAttribute("href", "/privacy");
    expect(link).toHaveTextContent(he.auth.register.consumer.terms.privacy_link);
    // MEH-1981 a11y: underlined at rest, not on hover — the link sits inside a
    // block of body copy and does not carry 3:1 against it.
    expect(link.className).toContain("text-link");
  });

  it("the notice carries a REAL colour token", () => {
    // MEH-2777 pinned `text-fg-muted` at this call site because
    // CollectionNotice's default tone was `text-muted-foreground`, which is
    // not in tailwind.tokens.json and emits no CSS. MEH-2798 fixed the
    // component, so the class now arrives from its default and the explicit
    // prop is gone — this assertion is unchanged and still passes, which is
    // what makes it the check that the surface never lost its colour.
    openForm();
    const notice = screen.getByTestId("registration-collection-notice");
    expect(notice.className).toContain("text-fg-muted");
  });

  it("the notice says nothing new — the message is the approved string, untouched", () => {
    // Guards against the copy drifting during the swap. rule 22: new
    // user-facing text needs Sapir's approval, and this change deliberately
    // introduced none.
    expect(S.privacy).toBe(
      "הפרטים עוברים למארגנים רק לצורך ההרשמה, ונמחקים 30 יום אחרי המועד. לא חובה למסור אותם, אבל בלעדיהם אי אפשר להירשם.",
    );
  });

  it("empty submit → every field says so, nothing sent", () => {
    openForm();
    send();
    for (const text of [S.required, he.forms.missing.phone, he.forms.missing.email]) expect(screen.getByText(text)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a bad email is caught before sending", () => {
    openForm();
    fill("נועה כהן", "050-1112233", "noa@");
    send();
    expect(screen.getByText(he.forms.missing.email_invalid)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("success → posts trimmed values and shows the approved confirmation", async () => {
    api.post.mockResolvedValue({ data: { status: "registered" } });
    openForm();
    fill("  נועה כהן ", "050-1112233", " noa@example.com ");
    send();
    await waitFor(() => expect(screen.getByTestId("registration-success").textContent).toBe(S.success_title + S.success));
    expect(api.post).toHaveBeenCalledWith("/experiences/x1/registrations", {
      name: "נועה כהן",
      phone: "050-1112233",
      email: "noa@example.com",
      party_size: 1,
    });
  });

  it("a refusal with a code → the page's own language, not the server's Hebrew", async () => {
    registerApiErrorResolver((code) => (code === "event_not_found" ? "Event not found." : null));
    try {
      api.post.mockRejectedValue({ response: { status: 404, data: { detail: { code: "event_not_found", message: "האירוע לא נמצא" } } } });
      openForm();
      fill("נועה כהן", "050-1112233", "noa@example.com");
      send();
      await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Event not found."));
    } finally {
      registerApiErrorResolver(undefined);
    }
  });

  it("409 → the server's own message in the banner", async () => {
    api.post.mockRejectedValue({ response: { status: 409, data: { detail: { code: "registration_full", message: "אין יותר מקומות" } } } });
    openForm();
    fill("נועה כהן", "050-1112233", "noa@example.com");
    send();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("אין יותר מקומות"));
  });

  it("a one-letter name is caught before sending", () => {
    openForm();
    fill("א1", "050-1112233", "noa@example.com");
    send();
    expect(screen.getByText(S.name_short)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("422 → the page's own message on that field, not the server's Hebrew text", async () => {
    api.post.mockRejectedValue({
      response: { status: 422, data: { detail: [{ loc: ["body", "phone"], msg: "Value error, SERVER-TEXT" }] } },
    });
    openForm();
    fill("נועה כהן", "050-1112233", "noa@example.com");
    send();
    expect(await screen.findByText(he.forms.missing.phone)).toBeInTheDocument();
    expect(screen.queryByText(/SERVER-TEXT/)).toBeNull();
  });

  it("422 naming no form field → the generic banner, never silence", async () => {
    api.post.mockRejectedValue({ response: { status: 422, data: { detail: [{ loc: ["body"], msg: "bad body" }] } } });
    openForm();
    fill("נועה כהן", "050-1112233", "noa@example.com");
    send();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(S.generic));
  });
});

/**
 * MEH-3043 — the form could be opened and never closed again (Sapir's
 * screenshot, 13/11). Option ב: × in the card on a desktop width, a
 * full-screen sheet with × on a phone, and a sticky phone bar while the
 * inline action is off screen.
 */
describe("MEH-4821 — the personal link of a waitlist email", () => {
  const LINK = "a".repeat(43);
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    sessionStorage.clear();
  });

  async function signUp() {
    api.post.mockResolvedValueOnce({ data: { status: "registered" } });
    cta({ method: "site_form" });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(document.getElementById("signup-name"), { target: { value: "דנה כהן" } });
    fireEvent.change(document.getElementById("signup-phone"), { target: { value: "0539998877" } });
    fireEvent.change(document.getElementById("signup-email"), { target: { value: "dana@example.com" } });
    fireEvent.submit(screen.getByTestId("registration-form"));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    return api.post.mock.calls[0][1];
  }

  it("goes with the sign-up and leaves the address bar", async () => {
    window.history.replaceState(null, "", `/he/events/e1?from=x#t=${LINK}`);
    const sent = await signUp();
    expect(sent.link_token).toBe(LINK);
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/he/events/e1?from=x");
  });

  it("survives a reload of the page", async () => {
    window.history.replaceState(null, "", `/he/events/e1#t=${LINK}`);
    cta({ method: "site_form" }).unmount();
    expect(window.location.hash).toBe("");
    expect((await signUp()).link_token).toBe(LINK);
  });

  it("without one nothing is sent, and another hash stays", async () => {
    window.history.replaceState(null, "", "/he/events/e1#about");
    expect(await signUp()).not.toHaveProperty("link_token");
    expect(window.location.hash).toBe("#about");
  });
});

describe("MEH-3043 — open and close", () => {
  // The window width the sheet decision reads (matchMedia "(min-width: 1024px)").
  const realMm = window.matchMedia;
  const width = (desktop) => {
    window.matchMedia = (q) => ({ matches: desktop, media: q, addEventListener() {}, removeEventListener() {} });
  };
  const phoneWidth = () => width(false);
  beforeEach(() => width(true));
  afterEach(() => { window.matchMedia = realMm; });

  it("desktop: × closes the form and brings the button back, focused", async () => {
    cta({ method: "site_form", phone: null });
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(screen.getByTestId("registration-form")).toBeInTheDocument();
    expect(screen.queryByTestId("registration-sheet")).toBeNull();
    const close = screen.getByTestId("registration-close");
    expect(close.getAttribute("aria-label")).toBe(he.common.aria.close);
    fireEvent.click(close);
    expect(screen.queryByTestId("registration-form")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("registration-open")));
  });

  it("phone: the form opens in a full-screen dialog; × closes it and unlocks the page", () => {
    phoneWidth();
    cta({ method: "site_form", phone: "050-1234567" });
    fireEvent.click(screen.getByTestId("registration-open"));
    const sheet = screen.getByTestId("registration-sheet");
    expect(sheet.getAttribute("role")).toBe("dialog");
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(sheet.querySelector('[data-testid="registration-form"]')).not.toBeNull();
    expect(within(sheet).getByTestId("registration-sheet-question")).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(screen.getByTestId("registration-sheet-close"));
    expect(screen.queryByTestId("registration-sheet")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("phone: Escape closes the sheet", () => {
    phoneWidth();
    cta({ method: "site_form", phone: null });
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(screen.getByTestId("registration-sheet")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("registration-sheet")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("phone: Tab stays inside the sheet, both ways, and pulls a lost focus back in", () => {
    phoneWidth();
    cta({ method: "site_form", phone: "050-1234567" });
    fireEvent.click(screen.getByTestId("registration-open"));
    const sheet = screen.getByTestId("registration-sheet");
    const close = screen.getByTestId("registration-sheet-close");
    const last = screen.getByTestId("registration-sheet-question");
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
    document.body.focus();
    document.activeElement.blur();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(sheet.contains(document.activeElement)).toBe(true);
  });

  it("phone: a sign-up closes the sheet, and the card carries the confirmation", async () => {
    phoneWidth();
    api.post.mockResolvedValueOnce({ data: {} });
    cta({ method: "site_form", phone: null });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(document.getElementById("signup-name"), { target: { value: "נועה" } });
    fireEvent.change(document.getElementById("signup-phone"), { target: { value: "0521234567" } });
    fireEvent.change(document.getElementById("signup-email"), { target: { value: "a@example.com" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    const ok = await screen.findByTestId("registration-success");
    expect(screen.queryByTestId("registration-sheet")).toBeNull();
    // The focus moves in an effect after the paint, so the text can be there first.
    await waitFor(() => expect(ok).toHaveFocus());
    expect(screen.getAllByTestId("registration-success")).toHaveLength(1);
    expect(screen.queryByTestId("registration-open")).toBeNull();
  });
});

describe("MEH-3043 — sticky phone bar", () => {
  let fire;
  beforeEach(() => {
    window.IntersectionObserver = class {
      constructor(cb) { fire = (isIntersecting) => act(() => cb([{ isIntersecting: !isIntersecting }, { isIntersecting }])); }
      observe() {}
      disconnect() {}
    };
  });
  afterEach(() => { delete window.IntersectionObserver; });

  it("shows only while the inline action is off screen, with the date note", () => {
    cta({ method: "site_form", phone: null, barNote: "ו׳, 21.11 · 10:00" });
    expect(screen.queryByTestId("registration-bar")).toBeNull();
    fire(false);
    const bar = screen.getByTestId("registration-bar");
    expect(bar.textContent).toContain("ו׳, 21.11 · 10:00");
    expect(screen.getByTestId("registration-bar-action").textContent).toBe(C.signup_experience);
    fire(true);
    expect(screen.queryByTestId("registration-bar")).toBeNull();
  });

  it("MEH-4080: «בלי הרשמה» never gets a bar, even off screen", () => {
    cta({ kind: "events", method: "none", phone: "050-1234567", barNote: "ה׳, 3.12" });
    fire(false);
    expect(screen.queryByTestId("registration-bar")).toBeNull();
    expect(screen.getByTestId("registration-none").textContent).toBe(C.none);
  });

  it("site_form: the bar's button opens the sheet", () => {
    cta({ method: "site_form", phone: null });
    fire(false);
    fireEvent.click(screen.getByTestId("registration-bar-action"));
    expect(screen.getByTestId("registration-sheet")).toBeInTheDocument();
    expect(screen.queryByTestId("registration-bar")).toBeNull();
  });

  it("whatsapp: the bar carries the same link as the card", () => {
    cta({ method: "whatsapp", phone: "050-1234567" });
    fire(false);
    expect(screen.getByTestId("registration-bar-action").getAttribute("href")).toBe(
      screen.getByTestId("registration-whatsapp").getAttribute("href"),
    );
  });

  it("MEH-3314 full site_form → the bar offers the waitlist", () => {
    cta({ method: "site_form", phone: null, isFull: true });
    fire(false);
    expect(screen.getByTestId("registration-bar-action").textContent).toBe(C.waitlist_join);
  });

  it("full with no waitlist, or no channel at all → no bar", () => {
    const { unmount } = cta({ method: "phone", phone: "050-1234567", isFull: true });
    fire(false);
    expect(screen.queryByTestId("registration-bar")).toBeNull();
    unmount();
    cta({ method: "whatsapp", phone: null });
    expect(screen.queryByTestId("registration-bar")).toBeNull();
  });
});

describe("MEH-3109 — the bar is a floating pill that steps aside at the footer", () => {
  // One callback per observed node: the inline action and the site footer.
  let observers;
  let footer;
  // A fast scroll queues two entries in one call; only the last is current (MEH-4711).
  const fireFor = (node, isIntersecting) => act(() => observers.get(node)([{ isIntersecting: !isIntersecting }, { isIntersecting }]));
  beforeEach(() => {
    observers = new Map();
    window.IntersectionObserver = class {
      constructor(cb) { this.cb = cb; }
      observe(el) { observers.set(el, this.cb); }
      disconnect() {}
    };
    footer = document.createElement("footer");
    footer.setAttribute("data-site-footer", "");
    document.body.appendChild(footer);
  });
  afterEach(() => {
    delete window.IntersectionObserver;
    footer.remove();
    document.body.style.paddingBottom = "";
  });
  const inline = () => [...observers.keys()].find((n) => n !== footer);

  it("is a rounded pill in a transparent shell, not a full-width white strip", () => {
    cta({ method: "site_form", phone: null, barNote: "ו׳, 21.11 · 10:00" });
    fireFor(inline(), false);
    const bar = screen.getByTestId("registration-bar");
    expect(bar.className).not.toMatch(/\bbg-surface\b/);
    expect(bar.className).not.toMatch(/\bborder-t\b/);
    expect(bar.className).toMatch(/\bpointer-events-none\b/);
    const pill = screen.getByTestId("registration-bar-pill");
    expect(pill.className).toMatch(/\brounded-full\b/);
    expect(pill.className).toMatch(/\bpointer-events-auto\b/);
    // Above the cookie banner while it is up (same offset var as ChatWidget).
    expect(bar.className).toContain("var(--cookie-banner-h,0px)");
  });

  it("hides while the site footer is on screen and comes back after it", () => {
    cta({ method: "site_form", phone: null });
    fireFor(inline(), false);
    expect(screen.getByTestId("registration-bar")).toBeInTheDocument();
    fireFor(footer, true);
    expect(screen.queryByTestId("registration-bar")).toBeNull();
    fireFor(footer, false);
    expect(screen.getByTestId("registration-bar")).toBeInTheDocument();
  });

  it("with a site footer the page end gets no extra room, not even for one commit (that room was the cream band under the footer)", () => {
    // Every write to <body style>, including one undone a commit later.
    const mo = new MutationObserver(() => {});
    mo.observe(document.body, { attributes: true, attributeFilter: ["style"], attributeOldValue: true });
    cta({ method: "site_form", phone: null });
    fireFor(inline(), false);
    const writes = mo.takeRecords().map(() => document.body.getAttribute("style") || "");
    mo.disconnect();
    expect(screen.getByTestId("registration-bar")).toBeInTheDocument();
    expect(writes).toEqual([]);
  });

  it("with no site footer the page end gets room while the bar is up, and loses it when the bar goes", () => {
    footer.remove();
    cta({ method: "site_form", phone: null });
    fireFor(inline(), false);
    expect(document.body.style.paddingBottom).not.toBe("");
    fireFor(inline(), true);
    expect(document.body.style.paddingBottom).toBe("");
  });
});

describe("MEH-3112 — a signed-in visitor finds her details in the sign-up form", () => {
  afterEach(() => { mockAuth = null; });

  it("signed in: name, phone and email are already filled and still editable", () => {
    mockAuth = { user: { id: 3, name: "נועה כהן", phone: "052-1234567", email: "noa@example.com" } };
    cta({ method: "site_form", phone: null });
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(document.getElementById("signup-name").value).toBe("נועה כהן");
    expect(document.getElementById("signup-phone").value).toBe("052-1234567");
    expect(document.getElementById("signup-email").value).toBe("noa@example.com");
    fireEvent.change(document.getElementById("signup-phone"), { target: { value: "0547654321" } });
    expect(document.getElementById("signup-phone").value).toBe("0547654321");
  });

  it("guest: the form opens empty", () => {
    cta({ method: "site_form", phone: null });
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(document.getElementById("signup-name").value).toBe("");
    expect(document.getElementById("signup-email").value).toBe("");
  });
});

// MEH-3570: the on-site sign-up form says who the customer deals with.
describe("RegistrationCta — not a party", () => {
  it("the opened form carries the not-a-party line; the closed CTA does not", () => {
    cta({ method: "site_form" });
    expect(screen.queryByTestId("registration-not-a-party")).toBeNull();
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(screen.getByTestId("registration-not-a-party").textContent).toBe(he.directory.not_a_party.unnamed);
  });

  it("names the business when the page passes it", () => {
    cta({ method: "site_form", producerName: "מאפיית שקד" });
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(screen.getByTestId("registration-not-a-party").textContent).toBe(
      "העסקה היא מול מאפיית שקד, לא מול מהמקור.",
    );
  });

  // MEH-4467: the seller's details stand where a price is paid, and only there.
  it.each([
    ["a paid sign-up", { paid: true, producerId: "p1" }, true],
    ["a free one", { paid: false, producerId: "p1" }, false],
    ["a host with no business", { paid: true, producerId: null }, false],
    ["a waitlist", { paid: true, producerId: "p1", isFull: true }, false],
  ])("%s: «פרטי המוכר» %#", (_name, props, shown) => {
    cta({ method: "site_form", producerName: "מאפיית שקד", ...props });
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(Boolean(screen.queryByTestId("registration-not-a-party-toggle"))).toBe(shown);
  });
});

const field = (name) => within(screen.getByTestId("registration-form")).getAllByRole("textbox").find((box) => box.id === `signup-${name}`);

it("MEH-4467: the form and its waitlist button each ask for their own token, inside the form", async () => {
  api.post.mockReset();
  humanCheck.mockClear();
  humanCheck.mockResolvedValue([TOKEN]);
  api.post.mockRejectedValueOnce({ response: { status: 409, data: { detail: { code: "registration_not_enough", message: "נשארו רק 2 מקומות" } } } });
  api.post.mockResolvedValueOnce({ data: { status: "waitlisted" } });
  cta({ method: "site_form" });
  fireEvent.click(screen.getByTestId("registration-open"));
  fireEvent.change(field("name"), { target: { value: "נועה כהן" } });
  fireEvent.change(field("phone"), { target: { value: "050-1112233" } });
  fireEvent.change(field("email"), { target: { value: "noa@example.com" } });
  const form = screen.getByTestId("registration-form");
  fireEvent.click(screen.getByTestId("registration-submit"));
  fireEvent.click(await screen.findByTestId("registration-join-waitlist"));
  await screen.findByTestId("registration-success");
  expect(api.post.mock.calls.map((c) => c[2])).toEqual([TOKEN, TOKEN]);
  expect(humanCheck.mock.calls).toEqual([["registration", form], ["registration", form]]);
});

it("MEH-4467: a name that is too long is not called too short", async () => {
  registerApiErrorResolver((code, params) => `${code} ${params.max}`);
  try {
    api.post.mockReset();
    api.post.mockRejectedValueOnce({ response: { status: 422, data: { detail: [{ type: "string_too_long", loc: ["body", "name"], msg: "server words", ctx: { max_length: 100 } }] } } });
    cta({ method: "site_form" });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(field("name"), { target: { value: "נ".repeat(101) } });
    fireEvent.change(field("phone"), { target: { value: "050-1112233" } });
    fireEvent.change(field("email"), { target: { value: "noa@example.com" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    expect(await screen.findByText("text_too_long 100")).toBeInTheDocument();
    expect(field("name")).not.toHaveAttribute("aria-invalid", "true");
  } finally {
    registerApiErrorResolver(undefined);
  }
});

it("MEH-4467: a refusal is said in the site's own language, not in the server's fallback", async () => {
  registerApiErrorResolver((code) => (code === "human_check_failed" ? "from the messages file" : null));
  try {
    api.post.mockReset();
    api.post.mockRejectedValueOnce({ response: { status: 403, data: { detail: { code: "human_check_failed", message: "server fallback" } } } });
    cta({ method: "site_form" });
    fireEvent.click(screen.getByTestId("registration-open"));
    fireEvent.change(field("name"), { target: { value: "נועה כהן" } });
    fireEvent.change(field("phone"), { target: { value: "050-1112233" } });
    fireEvent.change(field("email"), { target: { value: "noa@example.com" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    expect(await screen.findByText("from the messages file")).toBeInTheDocument();
  } finally {
    registerApiErrorResolver(undefined);
  }
});
