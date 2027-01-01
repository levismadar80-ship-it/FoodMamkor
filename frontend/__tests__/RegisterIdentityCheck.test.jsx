/**
 * MEH-3884 — «this business already has a page» under the phone field of the
 * sign-up form (Farmerim, 26/11).
 *
 * States: no valid phone and not signed in (no request) / 0 matches (nothing)
 * / 1 match with an account (masked email + login + contact) / 1 match with no
 * account (no email, no login) / signed in with no phone (asks on her account)
 * / a failed or malformed answer (nothing). Many matches are reduced to one by
 * the server, so the component has no "many" state. Never blocks the form.
 */
import { useRef } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import IdentityCard, { useIdentityMatch } from "@/components/RegisterIdentityCheck";

const apiPost = vi.fn();
vi.mock("@/lib/api", () => ({ default: { post: (...a) => apiPost(...a) } }));
vi.mock("next-intl", () => ({
  useTranslations: (ns) => {
    const t = (key) => `${ns}.${key}`;
    // t.rich: render the key and hand the email to the <addr> tag, as next-intl does.
    t.rich = (key, vals) => (
      <>
        {`${ns}.${key} `}
        {vals.addr ? vals.addr(vals.email) : vals.email}
      </>
    );
    return t;
  },
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

// As the details step does it: one lookup, handed to the card.
function RegisterIdentityCheck({ phone, signedIn = false, requester }) {
  const hostRef = useRef(null);
  return <IdentityCard hostRef={hostRef} match={useIdentityMatch(phone, signedIn, hostRef)} phone={phone} requester={requester} />;
}

const ROOT = "auth.register";
const PAST_DEBOUNCE_MS = 700;
const PHONE = "052-555-1234";

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE_MS);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  apiPost.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("RegisterIdentityCheck (MEH-3884)", () => {
  it("no valid phone and signed out: never asks", async () => {
    render(<RegisterIdentityCheck phone="052" />);
    await settle();
    expect(apiPost).not.toHaveBeenCalled();
    expect(screen.queryByTestId("register-identity-check")).toBeNull();
  });

  it("0 matches: asks once with the phone only, renders nothing", async () => {
    apiPost.mockResolvedValue({ data: { match: null } });
    render(<RegisterIdentityCheck phone={` ${PHONE} `} />);
    expect(apiPost).not.toHaveBeenCalled();
    await settle();
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiPost).toHaveBeenCalledWith("/producer-identity-check", { phone: PHONE });
    expect(screen.queryByTestId("register-identity-check")).toBeNull();
  });

  it("a page with an account: masked email, login and contact links", async () => {
    apiPost.mockResolvedValue({ data: { match: { owner_email: "o***@farmerim.com" } } });
    render(<RegisterIdentityCheck phone={PHONE} />);
    await settle();
    expect(screen.getByTestId("register-identity-check")).toHaveTextContent(/identity_check\.title(?!_unowned)/);
    expect(screen.getByTestId("register-identity-check-body")).toHaveTextContent("o***@farmerim.com");
    expect(screen.getByTestId("register-identity-check-login")).toHaveAttribute("href", "/login");
    expect(screen.getByTestId("register-identity-check-contact")).toHaveAttribute("href", "/contact");
  });

  it("a page with no account: no email, no login, contact only", async () => {
    apiPost.mockResolvedValue({ data: { match: { owner_email: null } } });
    render(<RegisterIdentityCheck phone={PHONE} />);
    await settle();
    expect(screen.getByText(`${ROOT}.producer.identity_check.title_unowned`)).toBeInTheDocument();
    expect(screen.getByTestId("register-identity-check-body")).toHaveTextContent(`${ROOT}.producer.identity_check.body_unowned`);
    expect(screen.queryByTestId("register-identity-check-login")).toBeNull();
    expect(screen.getByTestId("register-identity-check-contact")).toBeInTheDocument();
  });

  it("signed in with no phone yet: asks on her own account", async () => {
    apiPost.mockResolvedValue({ data: { match: { owner_email: null } } });
    render(<RegisterIdentityCheck phone="" signedIn />);
    await settle();
    expect(apiPost).toHaveBeenCalledWith("/producer-identity-check", { phone: null });
    expect(screen.getByTestId("register-identity-check")).toBeInTheDocument();
  });

  it("a failed or malformed answer renders nothing", async () => {
    apiPost.mockRejectedValueOnce(new Error("429"));
    const { rerender } = render(<RegisterIdentityCheck phone={PHONE} />);
    await settle();
    expect(screen.queryByTestId("register-identity-check")).toBeNull();
    apiPost.mockResolvedValue({ data: { match: { owner_email: 7 } } });
    rerender(<RegisterIdentityCheck phone="052-555-9999" />);
    await settle();
    expect(screen.queryByTestId("register-identity-check")).toBeNull();
  });

  it("an answer for an older phone is not shown beside a newer one", async () => {
    apiPost.mockResolvedValue({ data: { match: { owner_email: "o***@farmerim.com" } } });
    const { rerender } = render(<RegisterIdentityCheck phone={PHONE} />);
    await settle();
    expect(screen.getByTestId("register-identity-check")).toBeInTheDocument();
    apiPost.mockResolvedValue({ data: { match: null } });
    rerender(<RegisterIdentityCheck phone="052-555-9999" />);
    expect(screen.queryByTestId("register-identity-check")).toBeNull();
  });
});

/**
 * MEH-4096 — «בקשת גישה». States: a page with an account and a requester
 * (button) / no account (the button asks us for the shop, MEH-4590) / no name or address to give the owner
 * (no button) / idle → sent (the button goes, a line says so) / idle → failed
 * (a line says so, the button stays for another try) / a new phone starts idle.
 */
describe("RegisterIdentityCheck — request access (MEH-4096)", () => {
  const ME = { name: "תמר כהן", email: "tamar@example.com" };
  const owned = { data: { match: { owner_email: "o***@farmerim.com" } } };

  function answer(identity, access) {
    apiPost.mockImplementation((url) =>
      url === "/producer-identity-check" ? Promise.resolve(identity) : access()
    );
  }

  async function click() {
    await act(async () => {
      fireEvent.click(screen.getByTestId("register-identity-check-request"));
    });
  }

  it("a page with an account: the button sends the phone, name and address, then says it was sent", async () => {
    answer(owned, () => Promise.resolve({ data: { sent: true } }));
    render(<RegisterIdentityCheck phone={` ${PHONE} `} requester={ME} />);
    await settle();
    await click();
    expect(apiPost).toHaveBeenCalledWith("/producer-access-request", {
      phone: PHONE,
      name: ME.name,
      email: ME.email,
    });
    expect(screen.getByTestId("register-identity-check-request-sent")).toHaveTextContent(
      `${ROOT}.producer.identity_check.request_sent`
    );
    expect(screen.queryByTestId("register-identity-check-request")).toBeNull();
    // The focused button is gone: focus is on the line that replaced it.
    expect(document.activeElement).toBe(screen.getByTestId("register-identity-check-request-sent"));
  });

  it("signed in with a phone that is not a valid number: both calls send null", async () => {
    answer(owned, () => Promise.resolve({ data: { sent: true } }));
    render(<RegisterIdentityCheck phone="052" signedIn requester={ME} />);
    await settle();
    await click();
    expect(apiPost).toHaveBeenCalledWith("/producer-identity-check", { phone: null });
    expect(apiPost).toHaveBeenCalledWith("/producer-access-request", {
      phone: null,
      name: ME.name,
      email: ME.email,
    });
  });

  it("a page with no account: she asks us for the shop, and the staff line is not shown (MEH-4590)", async () => {
    answer({ data: { match: { owner_email: null } } }, () => Promise.resolve({ data: { sent: true } }));
    render(<RegisterIdentityCheck phone={PHONE} requester={ME} />);
    await settle();
    expect(screen.getByTestId("register-identity-check-body")).toHaveTextContent(`${ROOT}.producer.identity_check.body_unowned_request`);
    expect(screen.queryByText(`${ROOT}.producer.identity_check.staff_hint`)).toBeNull();
    expect(screen.getByTestId("register-identity-check-request")).toHaveTextContent(`${ROOT}.producer.identity_check.request_shop`);
    await click();
    expect(apiPost).toHaveBeenCalledWith("/producer-access-request", { phone: PHONE, name: ME.name, email: ME.email });
    expect(screen.getByTestId("register-identity-check-request-sent")).toHaveTextContent(
      `${ROOT}.producer.identity_check.request_shop_sent`
    );
    expect(screen.queryByTestId("register-identity-check-body")).toBeNull(); // «you can ask» is over
    expect(screen.queryByTestId("register-identity-check-request")).toBeNull();
  });

  it("a page with no account and no name yet: no button, write to us", async () => {
    answer({ data: { match: { owner_email: null } } }, () => Promise.reject(new Error("never")));
    render(<RegisterIdentityCheck phone={PHONE} requester={{ name: "", email: ME.email }} />);
    await settle();
    expect(screen.getByTestId("register-identity-check-body")).toHaveTextContent(/body_unowned$/);
    expect(screen.queryByTestId("register-identity-check-request")).toBeNull();
    expect(screen.getByTestId("register-identity-check-contact")).toBeInTheDocument();
  });

  it("no name or address to give the owner: no button", async () => {
    answer(owned, () => Promise.reject(new Error("never")));
    render(<RegisterIdentityCheck phone={PHONE} requester={{ name: " ", email: ME.email }} />);
    await settle();
    expect(screen.getByTestId("register-identity-check")).toBeInTheDocument();
    expect(screen.queryByTestId("register-identity-check-request")).toBeNull();
  });

  it("a refused or failed request says so and keeps the button for another try", async () => {
    answer(owned, () => Promise.resolve({ data: { sent: false } }));
    const { rerender } = render(<RegisterIdentityCheck phone={PHONE} requester={ME} />);
    await settle();
    await click();
    expect(screen.getByTestId("register-identity-check-request-failed")).toHaveTextContent(
      `${ROOT}.producer.identity_check.request_failed`
    );
    expect(screen.getByTestId("register-identity-check-request")).toBeInTheDocument();
    // A new phone is another page: it starts from idle.
    rerender(<RegisterIdentityCheck phone="052-555-9999" requester={ME} />);
    await settle();
    expect(screen.queryByTestId("register-identity-check-request-failed")).toBeNull();
  });

  it("a network error is a failed request", async () => {
    answer(owned, () => Promise.reject(new Error("429")));
    render(<RegisterIdentityCheck phone={PHONE} requester={ME} />);
    await settle();
    await click();
    expect(screen.getByTestId("register-identity-check-request-failed")).toBeInTheDocument();
  });

  const OTHER = { name: ME.name, email: "other@example.com" };
  const receipt = () => screen.queryByTestId("register-identity-check-request-sent");

  it("another requester with the same phone does not see the first one's receipt (MEH-4590)", async () => {
    answer({ data: { match: { owner_email: null } } }, () => Promise.resolve({ data: { sent: true } }));
    const { rerender } = render(<RegisterIdentityCheck phone={PHONE} requester={ME} />);
    await settle();
    await click();
    expect(receipt()).toBeInTheDocument();
    rerender(<RegisterIdentityCheck phone={PHONE} requester={OTHER} />);
    expect(receipt()).toBeNull();
    expect(screen.getByTestId("register-identity-check-request")).toBeInTheDocument();
  });

  it("the page got an account after the request: the receipt for the prepared shop is gone (MEH-4590)", () => {
    const hostRef = { current: null };
    const card = (owner_email) => <IdentityCard hostRef={hostRef} match={{ owner_email }} phone={PHONE} requester={ME} />;
    apiPost.mockResolvedValue({ data: { sent: true } });
    const { rerender } = render(card(null));
    return click().then(() => {
      expect(receipt()).toBeInTheDocument();
      rerender(card("d***@example.com"));
      expect(receipt()).toBeNull();
    });
  });

  it.each([
    ["success", (d) => d.resolve({ data: { sent: true } })],
    ["failure", (d) => d.reject(new Error("late"))],
  ])("A, B, then A again: the first A's late %s does not replace the newer answer (MEH-4590)", async (_n, finish) => {
    const calls = [];
    answer(owned, () => new Promise((resolve, reject) => calls.push({ resolve, reject })));
    const { rerender } = render(<RegisterIdentityCheck phone={PHONE} requester={ME} />);
    await settle();
    await click();
    rerender(<RegisterIdentityCheck phone={PHONE} requester={OTHER} />);
    await click();
    rerender(<RegisterIdentityCheck phone={PHONE} requester={ME} />);
    await click();
    expect(calls).toHaveLength(3);
    await act(async () => finish(calls[0]));
    // Still waiting for the third one: neither a receipt nor an error.
    expect(receipt()).toBeNull();
    expect(screen.queryByTestId("register-identity-check-request-failed")).toBeNull();
    await act(async () => calls[2].resolve({ data: { sent: true } }));
    expect(receipt()).toBeInTheDocument();
  });

  it("the receipt takes the focus after the press, and not from a field she types in (MEH-4590)", async () => {
    answer(owned, () => Promise.resolve({ data: { sent: true } }));
    const view = (requester) => (
      <>
        <input data-testid="field" />
        <RegisterIdentityCheck phone={PHONE} requester={requester} />
      </>
    );
    const { rerender } = render(view(ME));
    await settle();
    screen.getByTestId("register-identity-check-request").focus();
    await click();
    expect(receipt()).toHaveFocus();
    rerender(view(OTHER));
    screen.getByTestId("field").focus();
    rerender(view(ME));
    expect(receipt()).toBeInTheDocument();
    expect(screen.getByTestId("field")).toHaveFocus();
  });
});
