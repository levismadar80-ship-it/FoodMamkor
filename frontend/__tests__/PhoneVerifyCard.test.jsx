import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import PhoneVerifyCard from "@/components/PhoneVerifyCard";

/**
 * MEH-2279 — state-machine coverage for PhoneVerifyCard (was 0/43 statements
 * in the MEH-1980 gap report).
 *
 * The card is a two-step OTP flow (components/PhoneVerifyCard.jsx):
 *   send    — POST /producers/me/verify-phone (:42-58). Success reveals the
 *             code row and arms a 60 s resend cooldown (:48-49) that ticks
 *             down one second at a time (:36-40). 400 → inline error, 429 →
 *             toast only, anything else → generic inline error (:51-54).
 *   confirm — POST /producers/me/verify-phone/confirm {code} (:60-76), gated on
 *             exactly OTP_LENGTH digits (:61, :123); the input strips
 *             non-digits and caps at 6 (:116). Success → toast + onVerified.
 *
 * The 5-state matrix for the reveal: code row hidden before send (0), shown
 * after a successful send (1 — it is a single row, there is no "many"), and
 * NOT shown after a failed send. Cooldown: 60 → 59 (ticking) → 0 (released).
 *
 * `lib/api` is mocked at the module boundary; the translator is a scoped
 * bare-key one that also renders ICU values as `key|k=v`, so the countdown
 * label is asserted on the actual `seconds` it was given.
 *
 * Discrimination (MEH-1619): the PR's CI-side failing-by-construction run
 * mutated ProducerOAuthButtons (one component per the card); the equivalent
 * construction here is `if (sc === 400)` → `401` in handleSend, which sends
 * the 400 case to the generic branch and reds exactly "400 → error_no_phone"
 * while the 429/500 and confirm cases stay green. Not run in CI; stated so
 * nobody reads it as evidence.
 */

const apiMock = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));

const authMock = vi.hoisted(() => ({ user: /** @type {any} */ (null) }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => authMock }));

vi.mock("@/lib/errors", () => ({
  detailToMessage: (detail) => (typeof detail === "string" && detail ? detail : null),
}));

vi.mock("@phosphor-icons/react", () => ({ WhatsappLogo: () => null }));

// MEH-3868: the card links to the contact card; a plain anchor stands in for
// the locale-aware Link.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

vi.mock("next-intl", () => ({
  useTranslations: (scope) => (key, values) => {
    const full = scope ? `${scope}.${key}` : key;
    if (!values || Object.keys(values).length === 0) return full;
    return `${full}|${Object.entries(values)
      .map(([k, v]) => `${k}=${v}`)
      .join(",")}`;
  },
}));

const T = (k) => `phone_verify.${k}`;
const SEND_URL = "/producers/me/verify-phone";
const CONFIRM_URL = "/producers/me/verify-phone/confirm";

// Factory form (as AdminContentCategoryRenameError.test.jsx): the rejected
// promise is created only when the component calls api.post, so a handler is
// attached in the same tick and nothing can surface as an unhandled rejection.
const reject = (status, detail) => () =>
  Promise.reject(Object.assign(new Error(String(status)), { response: { status, data: { detail } } }));

const deferred = () => {
  let resolve, rejectFn;
  const promise = new Promise((res, rej) => {
    resolve = res;
    rejectFn = rej;
  });
  return { promise, resolve, reject: rejectFn };
};

const sendBtn = () => screen.getByRole("button", { name: new RegExp(`^${T("send_cta")}$`) });
const resendBtn = () => screen.getByRole("button", { name: new RegExp(`^${T("resend_cta")}$`) });
const sendBtnAny = () => screen.getByTestId("phone-verify-send");
/** While the resend waits, the slot holds a plain line: nothing to press, and nothing read out every second. */
const expectWaiting = (seconds) => {
  const line = sendBtnAny();
  expect(line.tagName).toBe("P");
  expect(line.closest("[aria-live], [role=status], [role=alert]")).toBeNull();
  expect(line).toHaveTextContent(`${T("resend_in")}|seconds=${seconds}`);
};
const codeInput = () => screen.getByLabelText(T("code_label"));
const confirmBtn = () => screen.getByRole("button", { name: T("confirm_cta") });

// MEH-3126: the 6th digit verifies on its own, so "type the code" is the
// confirm action; await it so the POST settles inside act().
const typeCode = (value) =>
  act(async () => {
    fireEvent.change(codeInput(), { target: { value } });
  });

const click = (el) =>
  act(async () => {
    fireEvent.click(el);
  });

async function sendOk(onVerified) {
  const utils = render(<PhoneVerifyCard onVerified={onVerified} />);
  await click(sendBtn());
  return utils;
}

beforeEach(() => {
  apiMock.post.mockReset();
  apiMock.post.mockResolvedValue({ data: {} });
  toastMock.success.mockClear();
  toastMock.error.mockClear();
  // MEH-2481: the card remembers a sent code in sessionStorage; every spec
  // starts with a clean tab.
  window.sessionStorage.clear();
  authMock.user = null;
});

afterEach(() => {
  vi.useRealTimers();
});

const SENT_AT_KEY = "mehamakor.otp_sent_at";
const storedSend = () => window.sessionStorage.getItem(SENT_AT_KEY);

describe("PhoneVerifyCard — a sent code survives a reload (MEH-2481)", () => {
  it("a successful send records the moment in sessionStorage", async () => {
    await sendOk();
    const ts = Number(storedSend());
    expect(Number.isFinite(ts) && ts > 0).toBe(true);
  });

  it("a fresh mount within 10 min opens on the code box with the remaining cooldown", () => {
    // Sent 45 s ago → 15 s of the 60 s cooldown are left; no new send happens.
    window.sessionStorage.setItem(SENT_AT_KEY, String(Date.now() - 45_000));
    render(<PhoneVerifyCard />);
    expect(codeInput()).toBeInTheDocument();
    expect(apiMock.post).not.toHaveBeenCalled();
    expectWaiting(15);
  });

  it("a fresh mount after 10 min ignores the stale record (the server code is dead too)", () => {
    window.sessionStorage.setItem(SENT_AT_KEY, String(Date.now() - 11 * 60_000));
    render(<PhoneVerifyCard />);
    expect(screen.queryByLabelText(T("code_label"))).toBeNull();
    expect(sendBtn()).not.toBeDisabled();
  });

  it("a successful confirm forgets the record", async () => {
    await sendOk();
    await typeCode("123456");
    expect(apiMock.post).toHaveBeenLastCalledWith(CONFIRM_URL, { code: "123456" });
    expect(storedSend()).toBeNull();
  });
});

describe("PhoneVerifyCard — initial state (code row hidden)", () => {
  it("renders title + description, an enabled send button, no code input, no alert", () => {
    render(<PhoneVerifyCard />);
    expect(screen.getByText(T("title"))).toBeInTheDocument();
    expect(screen.getByText(T("description"))).toBeInTheDocument();
    expect(sendBtn()).not.toBeDisabled();
    expect(screen.queryByLabelText(T("code_label"))).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(apiMock.post).not.toHaveBeenCalled();
  });
});

// MEH-3659: inside the draft checklist row the step is already named.
describe("PhoneVerifyCard variant=inline", () => {
  it("renders no title, no explainer and no box — only the send button", () => {
    const { container } = render(<PhoneVerifyCard variant="inline" />);
    expect(screen.queryByText(T("title"))).toBeNull();
    expect(screen.queryByText(T("description"))).toBeNull();
    expect(container.firstChild.className).toBe("");
    expect(screen.getByRole("button", { name: T("send_cta") })).toBeEnabled();
  });
});

describe("PhoneVerifyCard — send (:42-58)", () => {
  it("success: POSTs the send endpoint with no body, reveals the code row, arms the 60 s cooldown", async () => {
    await sendOk();

    expect(apiMock.post).toHaveBeenCalledTimes(1);
    expect(apiMock.post).toHaveBeenCalledWith(SEND_URL);
    expect(codeInput()).toBeInTheDocument();
    expect(confirmBtn()).toBeEnabled();
    expectWaiting(60);
  });

  it("while sending: button disabled and labelled `sending`; released on completion", async () => {
    const d = deferred();
    apiMock.post.mockReturnValueOnce(d.promise);
    render(<PhoneVerifyCard />);
    await click(sendBtn());

    const btn = sendBtnAny();
    expect(btn).toBeDisabled();
    expect(btn).toHaveTextContent(T("sending"));
    expect(screen.queryByLabelText(T("code_label"))).toBeNull();

    await act(async () => {
      d.resolve({ data: {} });
      await d.promise;
    });
    expect(codeInput()).toBeInTheDocument();
    expectWaiting(60);
  });

  it("the cooldown ticks down once per second and releases the button at zero", async () => {
    vi.useFakeTimers();
    await sendOk();
    expectWaiting(60);

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expectWaiting(59);

    // One setTimeout per tick (the effect re-arms on every decrement), so the
    // clock has to be advanced tick by tick — a single 59 s jump fires only one.
    for (let i = 0; i < 58; i += 1) {
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
    }
    expectWaiting(1);
    expect(codeInput()).toHaveFocus();

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    // The line became a button; her place in the code box is kept.
    expect(codeInput()).toHaveFocus();
    const btn = sendBtnAny();
    // MEH-3567: after a code went out, the idle label says «send again», not
    // the first-send «שלחו קוד אימות».
    expect(btn).toHaveTextContent(T("resend_cta"));
    expect(btn).not.toHaveTextContent(T("send_cta"));
    expect(btn).not.toBeDisabled();
    // The code row survives the cooldown expiring — resend, not reset.
    expect(codeInput()).toBeInTheDocument();
  });

  it("a click during cooldown sends nothing", async () => {
    await sendOk();
    await click(sendBtnAny());
    expect(apiMock.post).toHaveBeenCalledTimes(1);
  });

  it("400 → error_no_phone alert, code row stays hidden, no toast", async () => {
    apiMock.post.mockImplementationOnce(reject(400, "no phone"));
    render(<PhoneVerifyCard />);
    await click(sendBtn());

    expect(screen.getByRole("alert")).toHaveTextContent(T("error_no_phone"));
    expect(screen.queryByLabelText(T("code_label"))).toBeNull();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(sendBtn()).not.toBeDisabled();
  });

  it("429 with a backend detail → toast carries the detail; no inline alert", async () => {
    apiMock.post.mockImplementationOnce(reject(429, "יותר מדי ניסיונות, נסו שוב בעוד דקה"));
    render(<PhoneVerifyCard />);
    await click(sendBtn());

    expect(toastMock.error).toHaveBeenCalledWith("יותר מדי ניסיונות, נסו שוב בעוד דקה");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByLabelText(T("code_label"))).toBeNull();
  });

  it("429 without a detail → toast falls back to error_rate_limited", async () => {
    apiMock.post.mockImplementationOnce(reject(429, undefined));
    render(<PhoneVerifyCard />);
    await click(sendBtn());
    expect(toastMock.error).toHaveBeenCalledWith(T("error_rate_limited"));
  });

  it("500 → error_generic alert; a network error (no response) too", async () => {
    apiMock.post.mockImplementationOnce(reject(500, "boom"));
    const view = render(<PhoneVerifyCard />);
    await click(sendBtn());
    expect(screen.getByRole("alert")).toHaveTextContent(T("error_generic"));
    view.unmount();

    apiMock.post.mockImplementationOnce(() => Promise.reject(new Error("Network Error")));
    render(<PhoneVerifyCard />);
    await click(sendBtn());
    expect(screen.getByRole("alert")).toHaveTextContent(T("error_generic"));
  });

  // MEH-2122 B: the server says the WhatsApp send failed (503). The owner is
  // told the code did not go out, no code field opens, and no cooldown starts,
  // so trying again is one tap.
  it("send 503 → error_send_failed alert, no code field, button stays usable", async () => {
    apiMock.post.mockImplementationOnce(reject(503, "לא הצלחנו לשלוח"));
    render(<PhoneVerifyCard />);
    await click(sendBtn());
    expect(screen.getByRole("alert")).toHaveTextContent(T("error_send_failed"));
    expect(screen.queryByLabelText(T("code_label"))).toBeNull();
    expect(sendBtn()).not.toBeDisabled();
  });

  it("a retry after an error clears the previous alert", async () => {
    apiMock.post.mockImplementationOnce(reject(400, "no phone"));
    render(<PhoneVerifyCard />);
    await click(sendBtn());
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await click(sendBtn());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(codeInput()).toBeInTheDocument();
  });
});

describe("PhoneVerifyCard — code input + confirm (:60-76, :108-127)", () => {
  it("input keeps digits only and caps at 6; confirm says so under 6 and sends only at 6", async () => {
    await sendOk();
    const input = codeInput();

    fireEvent.change(input, { target: { value: "12ab34" } });
    expect(input).toHaveValue("1234");
    await click(confirmBtn());
    expect(screen.getByRole("alert")).toHaveTextContent(T("code_missing"));
    expect(apiMock.post).toHaveBeenCalledTimes(1); // only the send

    await typeCode("1234567"); // MEH-3126: 6 digits also auto-confirm
    expect(input).toHaveValue("123456");
    expect(apiMock.post).toHaveBeenLastCalledWith(CONFIRM_URL, { code: "123456" });
  });

  it("confirm success: POSTs {code}, toasts success, calls onVerified", async () => {
    const onVerified = vi.fn();
    await sendOk(onVerified);
    await typeCode("123456");

    expect(apiMock.post).toHaveBeenLastCalledWith(CONFIRM_URL, { code: "123456" });
    expect(toastMock.success).toHaveBeenCalledWith(T("success"));
    expect(onVerified).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("confirm success without an onVerified prop does not throw", async () => {
    await sendOk(undefined);
    await typeCode("123456");
    expect(toastMock.success).toHaveBeenCalledTimes(1);
  });

  it("while confirming: button disabled and labelled `confirming`", async () => {
    await sendOk();
    const d = deferred();
    apiMock.post.mockReturnValueOnce(d.promise);
    await typeCode("123456");

    const busy = screen.getByRole("button", { name: T("confirming") });
    expect(busy).toBeDisabled();

    await act(async () => {
      d.resolve({ data: {} });
      await d.promise;
    });
    expect(screen.getByRole("button", { name: T("confirm_cta") })).toBeInTheDocument();
  });

  it("confirm 400 → error_invalid alert, onVerified NOT called, code row stays", async () => {
    const onVerified = vi.fn();
    await sendOk(onVerified);
    apiMock.post.mockImplementationOnce(reject(400, "wrong code"));
    await typeCode("000000");

    expect(screen.getByRole("alert")).toHaveTextContent(T("error_invalid"));
    expect(onVerified).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(codeInput()).toBeInTheDocument();
  });

  it("confirm 429 → toast (detail or fallback), no inline alert", async () => {
    await sendOk();
    apiMock.post.mockImplementationOnce(reject(429, undefined));
    await typeCode("000000");

    expect(toastMock.error).toHaveBeenCalledWith(T("error_rate_limited"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("confirm 500 → error_generic alert", async () => {
    await sendOk();
    apiMock.post.mockImplementationOnce(reject(500, "boom"));
    await typeCode("000000");
    expect(screen.getByRole("alert")).toHaveTextContent(T("error_generic"));
  });
});

describe("PhoneVerifyCard — the 6th digit verifies on its own (MEH-3126)", () => {
  const confirmCalls = () => apiMock.post.mock.calls.filter(([url]) => url === CONFIRM_URL);

  it("5 digits send nothing; the 6th sends exactly one confirm with that code", async () => {
    const onVerified = vi.fn();
    await sendOk(onVerified);
    await typeCode("12345");
    expect(confirmCalls()).toHaveLength(0);
    await typeCode("123456");
    expect(confirmCalls()).toEqual([[CONFIRM_URL, { code: "123456" }]]);
    expect(onVerified).toHaveBeenCalledTimes(1);
  });

  it("a pasted «123 456» keeps all six digits and verifies", async () => {
    await sendOk();
    await typeCode("123 456");
    expect(codeInput()).toHaveValue("123456");
    expect(confirmCalls()).toEqual([[CONFIRM_URL, { code: "123456" }]]);
  });

  it("a pasted «123-456» keeps all six digits and verifies", async () => {
    await sendOk();
    await typeCode("123-456");
    expect(confirmCalls()).toEqual([[CONFIRM_URL, { code: "123456" }]]);
  });

  it("after a server error the same code may auto-send again (it said nothing about the code)", async () => {
    await sendOk();
    apiMock.post.mockImplementationOnce(reject(500, "boom"));
    await typeCode("123456");
    await typeCode("12345");
    await typeCode("123456");
    expect(confirmCalls()).toHaveLength(2);
  });

  it("a new code request lets a previously-wrong code auto-send again", async () => {
    // Code sent 2 min ago: the box is open and the resend cooldown is over.
    window.sessionStorage.setItem(SENT_AT_KEY, String(Date.now() - 120_000));
    render(<PhoneVerifyCard />);
    apiMock.post.mockImplementationOnce(reject(400, "wrong code"));
    await typeCode("000000");
    await typeCode("");
    await click(resendBtn());
    await typeCode("000000");
    expect(confirmCalls()).toHaveLength(2);
  });

  it("the input has no maxLength that would cut a spaced paste", async () => {
    await sendOk();
    expect(codeInput()).not.toHaveAttribute("maxlength");
  });

  it("a wrong code is not re-sent until it changes; a new code is sent; the button still re-sends on purpose", async () => {
    await sendOk();
    apiMock.post.mockImplementationOnce(reject(400, "wrong code"));
    await typeCode("000000");
    expect(screen.getByRole("alert")).toHaveTextContent(T("error_invalid"));
    // Same value again (e.g. the field re-fires change) → no second request.
    await typeCode("00000");
    await typeCode("000000");
    expect(confirmCalls()).toHaveLength(1);
    await typeCode("111111");
    expect(confirmCalls()).toHaveLength(2);
    await click(confirmBtn());
    expect(confirmCalls()).toHaveLength(3);
  });

  it("while a confirm is in flight, typing does not send a second one", async () => {
    await sendOk();
    const d = deferred();
    apiMock.post.mockReturnValueOnce(d.promise);
    await typeCode("123456");
    await typeCode("654321");
    expect(confirmCalls()).toHaveLength(1);
    await act(async () => {
      d.resolve({ data: {} });
      await d.promise;
    });
  });
});

// MEH-2926: the card said «נשלח קוד» before any tap. Now the «sent» line
// appears only after the send answered, and the he copy before it says what
// the tap will do.
describe("PhoneVerifyCard — «sent» only after a send (MEH-2926)", () => {
  it("before the tap: no «sent» line", () => {
    render(<PhoneVerifyCard />);
    expect(screen.queryByTestId("phone-verify-code-sent")).toBeNull();
  });

  it("after a successful send: the «sent» line, announced", async () => {
    await sendOk();
    const line = screen.getByTestId("phone-verify-code-sent");
    expect(line).toHaveTextContent(T("code_sent"));
    expect(line).toHaveAttribute("role", "status");
    // The «a tap will send» line gives way to «we sent», not both at once.
    expect(screen.queryByText(T("description"))).toBeNull();
  });

  it("after a failed send: still no «sent» line", async () => {
    apiMock.post.mockRejectedValueOnce({ response: { status: 503 } });
    render(<PhoneVerifyCard />);
    await click(sendBtn());
    expect(screen.queryByTestId("phone-verify-code-sent")).toBeNull();
  });

  it("the he description is conditional on the tap, not a past-tense «נשלח קוד»", async () => {
    const he = (await import("../messages/he.json")).default.phone_verify;
    expect(he.description.startsWith("נשלח קוד")).toBe(false);
    expect(he.description).toContain("בלחיצה על \"שלחו קוד אימות\"");
    expect(he.code_sent).toBe("שלחנו קוד לוואטסאפ של מספר העסק.");
  });
});

describe("PhoneVerifyCard — names the number the code goes to (MEH-3868)", () => {
  it("a business card with a phone shows that number and a link to change it", () => {
    render(<PhoneVerifyCard phone="055-9937900" />);
    expect(screen.getByTestId("phone-verify-number").textContent).toContain(T("sends_to"));
    expect(screen.getByTestId("phone-verify-number").textContent).toContain("055-993-7900");
    const change = screen.getByTestId("phone-verify-change");
    expect(change.getAttribute("href")).toBe("/producer/dashboard/edit#contact-channels");
    expect(change.textContent).toBe("choice_disclosure.change");
    expect(change.getAttribute("aria-label")).toBe(T("change_number"));
  });

  it("the number stays on the card after the code is sent", async () => {
    render(<PhoneVerifyCard phone="055-9937900" />);
    await click(sendBtn());
    expect(screen.getByTestId("phone-verify-number").textContent).toContain("055-993-7900");
    // One announced line says that a code went out and to which number.
    const line = screen.getByRole("status");
    expect(line).toHaveTextContent(`${T("code_sent_to")} 055-993-7900`);
    expect(screen.queryByText(T("code_sent"))).toBeNull();
    expect(screen.queryByText(T("sends_to"), { exact: false })).toBeNull();
  });

  it("after a reload the line still names the number the code went to", async () => {
    const view = render(<PhoneVerifyCard phone="055-9937900" />);
    await click(sendBtn());
    view.unmount();
    render(<PhoneVerifyCard phone="0559937900" />);
    expect(screen.getByRole("status")).toHaveTextContent(`${T("code_sent_to")} 055-993-7900`);
    // Only the end of the number is kept in the browser.
    // The part after the colon: the time before it can hold any digits.
    expect(storedSend().split(":")).toEqual([expect.any(String), "7900"]);
  });

  it("a number changed since the send starts over, with no claim about the new number", async () => {
    const view = render(<PhoneVerifyCard phone="055-9937900" />);
    await click(sendBtn());
    view.unmount();
    render(<PhoneVerifyCard phone="052-1234567" />);
    expect(screen.queryByTestId("phone-verify-code-sent")).toBeNull();
    expect(screen.queryByLabelText(T("code_label"))).toBeNull();
    expect(screen.getByTestId("phone-verify-number")).toHaveTextContent(`${T("sends_to")} 052-123-4567`);
    expect(sendBtn()).not.toBeDisabled();
  });

  it("a code sent from a card that did not know the number opens the box and names no number", () => {
    window.sessionStorage.setItem(SENT_AT_KEY, String(Date.now() - 45_000));
    render(<PhoneVerifyCard phone="055-9937900" />);
    expect(codeInput()).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(T("code_sent"));
    expect(screen.getByTestId("phone-verify-number")).not.toHaveTextContent("7900");
  });

  it.each(["reverify", "inline"])("the %s variant shows the number too", (variant) => {
    render(<PhoneVerifyCard variant={variant} phone="055-9937900" />);
    expect(screen.getByTestId("phone-verify-number").textContent).toContain("055-993-7900");
  });

  it("no phone → no number line", () => {
    render(<PhoneVerifyCard />);
    expect(screen.queryByTestId("phone-verify-number")).toBeNull();
  });

  it("the shopper's own-phone flow never shows the business number line", () => {
    render(<PhoneVerifyCard variant="user" phone="055-9937900" title="t" description="d" />);
    expect(screen.queryByTestId("phone-verify-number")).toBeNull();
  });
});

describe("PhoneVerifyCard — after a send (MEH-4467)", () => {
  it("the focus moves to the code box", async () => {
    render(<PhoneVerifyCard />);
    await click(sendBtn());
    expect(codeInput()).toHaveFocus();
  });
});

describe("PhoneVerifyCard — a number her account already proved (MEH-4467)", () => {
  it("is verified by the tap itself: no code box, the success line, and the caller is told", async () => {
    const onVerified = vi.fn();
    apiMock.post.mockResolvedValue({ data: { detail: "הטלפון אומת בהצלחה", verified: true } });
    await sendOk(onVerified);
    expect(onVerified).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledWith(T("success"));
    expect(screen.queryByLabelText(T("code_label"))).toBeNull();
    expect(storedSend()).toBeNull();
    expect(apiMock.post).toHaveBeenCalledTimes(1);
  });

  const PHONE = "055-9937900";
  const card = () => screen.queryByTestId("phone-verify-send");
  const mount = async (props) => act(async () => void render(<PhoneVerifyCard phone={PHONE} {...props} />));

  it("asks for nothing when this page knows it: no card that promises a code, no tap", async () => {
    authMock.user = { phone: "0559937900", phone_verified: true };
    const answer = deferred();
    apiMock.post.mockReturnValue(answer.promise);
    const onVerified = vi.fn();
    await mount({ onVerified });
    expect(card()).toBeNull();
    await act(async () => answer.resolve({ data: { verified: true } }));
    expect(apiMock.post.mock.calls).toEqual([[SEND_URL]]);
    expect(onVerified).toHaveBeenCalledTimes(1);
    expect(card()).toBeNull();
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it("a failed check shows the usual card, with no error for a tap she never made", async () => {
    authMock.user = { phone: PHONE, phone_verified: true };
    apiMock.post.mockImplementation(reject(500));
    await mount();
    expect(sendBtn()).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(apiMock.post).toHaveBeenCalledTimes(1);
  });

  it("the server disagrees and sent a code: the card opens on the code box", async () => {
    authMock.user = { phone: PHONE, phone_verified: true };
    const onVerified = vi.fn();
    await mount({ onVerified });
    expect(codeInput()).toBeInTheDocument();
    expect(storedSend()).not.toBeNull();
    expect(onVerified).not.toHaveBeenCalled();
  });

  it.each([
    ["another number", { phone: "052-1234567", phone_verified: true }, {}],
    ["her number, not proved yet", { phone: PHONE, phone_verified: false }, {}],
    ["the shopper's own card", { phone: PHONE, phone_verified: true }, { variant: "user" }],
  ])("%s: nothing is sent before the tap", async (_name, user, props) => {
    authMock.user = user;
    await mount(props);
    expect(sendBtn()).toBeEnabled();
    expect(apiMock.post).not.toHaveBeenCalled();
  });
});
