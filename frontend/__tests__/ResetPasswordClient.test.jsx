import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import ResetPasswordClient from "@/app/[locale]/reset-password/ResetPasswordClient";

/**
 * MEH-2279 — state-machine coverage for /reset-password (was 0/50 statements
 * in the MEH-1980 gap report).
 *
 * Screens, from app/[locale]/reset-password/ResetPasswordClient.jsx:
 *   - no `?token=`            → invalid-link card + "request a new link" (:42-53)
 *   - form                    → submit gated on both fields (:169); client-side
 *                               too-short / mismatch checks before any request (:59-66)
 *   - loading                 → "updating…" label, button disabled (:169-172)
 *   - done                    → success card, router.push after 2 s (:70-71, :99-111)
 *   - error branches          → 404 / 410 set `isLinkError` and show the
 *                               request-new-link affordance inside the alert;
 *                               422 {failures} maps through firstFailureMessage;
 *                               anything else → generic (:73-93)
 *   - confirm eye toggle      → closed/open reveal (:136-154)
 *
 * `lib/api` is mocked at the module boundary. `PasswordInput` is replaced by a
 * plain input (it owns its own network calls and is covered elsewhere) — the
 * same seam RegisterOAuthRedirect.test.jsx uses. `lib/password-messages` and
 * `lib/validators` are the REAL pure modules, so the 422 case drives the actual
 * failure→key mapping. Translator is a scoped bare-key one; messages are
 * asserted by i18n key, not Hebrew copy.
 *
 * Discrimination (MEH-1619): the PR's CI-side failing-by-construction run
 * mutated ProducerOAuthButtons (one component per the card); the equivalent
 * construction here is swapping the 404 branch's `setIsLinkError(true)` for
 * `false` — the 404 test then finds no link inside the alert while every other
 * case is unchanged. Not run in CI; stated so nobody reads it as evidence.
 */

const mockPush = vi.fn();
const paramsRef = { current: new URLSearchParams("") };
vi.mock("next/navigation", () => ({
  useSearchParams: () => paramsRef.current,
}));

vi.mock("next-intl", () => ({
  useTranslations: (scope) => (key) => (scope ? `${scope}.${key}` : key),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn() }),
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next/image", () => ({ default: () => null }));

vi.mock("@phosphor-icons/react", () => ({
  LinkBreak: () => null,
  Eye: () => null,
  EyeSlash: () => null,
  Leaf: () => null,
  LinkBreak: () => null,
}));

const apiMock = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));

vi.mock("@/components/PasswordInput", async () => {
  const React = await import("react");
  return {
    default: ({ ariaLabel, value, onChange }) =>
      React.createElement("input", {
        "aria-label": ariaLabel,
        value: value || "",
        onChange,
        "data-testid": "pw",
      }),
  };
});

const R = (k) => `auth.passwordRecovery.reset.${k}`;
const LINK_NAME = R("request_new_link");
// PASSWORD_MIN_LENGTH is 12 (lib/validators.js:25) — 16 chars clears it.
const VALID = "correct-horse-ok";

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

// The page asks /check on arrival; these act on the form's own POST.
const CHECK = "/auth/reset-password/check";
const submits = () => apiMock.post.mock.calls.filter(([url]) => url !== CHECK);
const onSubmit = (impl) =>
  apiMock.post.mockImplementation((url) => (url === CHECK ? Promise.resolve({ data: {} }) : impl()));

function mountWithToken(token = "tok-123") {
  paramsRef.current = new URLSearchParams(token ? { token } : {});
  return render(<ResetPasswordClient />);
}

const pw = () => screen.getByTestId("pw");
const confirm = () => screen.getByPlaceholderText(R("confirm_placeholder"));
const submit = () => screen.getByRole("button", { name: R("submit") });

function fill(password, confirmation = password) {
  fireEvent.change(pw(), { target: { value: password } });
  fireEvent.change(confirm(), { target: { value: confirmation } });
}

const submitForm = () =>
  act(async () => {
    fireEvent.click(submit());
  });

beforeEach(() => {
  mockPush.mockClear();
  apiMock.post.mockReset();
  apiMock.post.mockResolvedValue({ data: {} });
  paramsRef.current = new URLSearchParams("");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ResetPasswordClient — missing token (:42-53)", () => {
  it("renders the invalid-link card with a link to /forgot-password and no form", () => {
    mountWithToken("");
    expect(screen.getByText(R("invalid_link"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: LINK_NAME })).toHaveAttribute("href", "/forgot-password");
    expect(screen.queryByTestId("pw")).toBeNull();
    expect(screen.queryByRole("button", { name: R("submit") })).toBeNull();
  });
});

describe("ResetPasswordClient — form gating and client-side checks (:59-66, :169)", () => {
  it("an empty form and a missing repeat each say what to fix, and send nothing", () => {
    mountWithToken();
    fireEvent.click(submit());
    expect(screen.getByRole("alert")).toHaveTextContent(R("errors.too_short"));
    fireEvent.change(pw(), { target: { value: VALID } });
    fireEvent.click(submit());
    expect(screen.getByRole("alert")).toHaveTextContent(R("errors.mismatch"));
    expect(submits()).toEqual([]);
  });

  it("too short → errors.too_short alert, no request", async () => {
    mountWithToken();
    fill("short");
    await submitForm();
    expect(screen.getByRole("alert")).toHaveTextContent(R("errors.too_short"));
    expect(submits()).toEqual([]);
  });

  it("mismatch → errors.mismatch alert, no request", async () => {
    mountWithToken();
    fill(VALID, `${VALID}x`);
    await submitForm();
    expect(screen.getByRole("alert")).toHaveTextContent(R("errors.mismatch"));
    expect(submits()).toEqual([]);
  });

  it("client-side errors never carry the request-new-link affordance", async () => {
    mountWithToken();
    fill("short");
    await submitForm();
    expect(screen.queryByRole("link", { name: LINK_NAME })).toBeNull();
  });
});

describe("ResetPasswordClient — success + loading (:67-71, :99-111)", () => {
  it("POSTs token + new_password, swaps to the success card, then redirects after 2 s", async () => {
    vi.useFakeTimers();
    mountWithToken("tok-123");
    fill(VALID);
    await submitForm();

    expect(submits()).toHaveLength(1);
    expect(apiMock.post).toHaveBeenCalledWith("/auth/reset-password", {
      token: "tok-123",
      new_password: VALID,
    });
    expect(screen.getByText(R("success_title"))).toBeInTheDocument();
    expect(screen.getByText(R("success_subtitle"))).toBeInTheDocument();
    expect(screen.queryByTestId("pw")).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1999);
    });
    expect(mockPush).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(mockPush).toHaveBeenCalledWith("/login?reset=1");
  });

  it("while the request is in flight the button reads submit_updating and is disabled", async () => {
    const d = deferred();
    onSubmit(() => d.promise);
    mountWithToken();
    fill(VALID);
    await submitForm();

    const updating = screen.getByRole("button", { name: R("submit_updating") });
    expect(updating).toBeDisabled();
    expect(screen.queryByRole("button", { name: R("submit") })).toBeNull();

    await act(async () => {
      d.resolve({ data: {} });
      await d.promise;
    });
    expect(screen.getByText(R("success_title"))).toBeInTheDocument();
  });
});

describe("ResetPasswordClient — server error branches (:72-93)", () => {
  it("404 → errors.invalid_token + request-new-link inside the alert; form stays", async () => {
    onSubmit(reject(404, "not found"));
    mountWithToken();
    fill(VALID);
    await submitForm();

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(R("errors.invalid_token"));
    expect(screen.getByRole("link", { name: LINK_NAME })).toHaveAttribute("href", "/forgot-password");
    expect(alert).toContainElement(screen.getByRole("link", { name: LINK_NAME }));
    expect(screen.getByTestId("pw")).toBeInTheDocument();
    expect(submit()).not.toBeDisabled();
  });

  it("410 → errors.expired_token + request-new-link", async () => {
    onSubmit(reject(410, "gone"));
    mountWithToken();
    fill(VALID);
    await submitForm();

    expect(screen.getByRole("alert")).toHaveTextContent(R("errors.expired_token"));
    expect(screen.getByRole("link", { name: LINK_NAME })).toBeInTheDocument();
  });

  it("422 {failures:[same_as_current]} → the policy message via the auth.passwordValidation scope, no link", async () => {
    onSubmit(reject(422, { failures: ["same_as_current"] }));
    mountWithToken();
    fill(VALID);
    await submitForm();

    expect(screen.getByRole("alert")).toHaveTextContent("auth.passwordValidation.same_as_current");
    expect(screen.queryByRole("link", { name: LINK_NAME })).toBeNull();
  });

  it("422 with an unknown failure key falls back to auth.passwordValidation.fallback", async () => {
    onSubmit(reject(422, { failures: ["something_new"] }));
    mountWithToken();
    fill(VALID);
    await submitForm();
    expect(screen.getByRole("alert")).toHaveTextContent("auth.passwordValidation.fallback");
  });

  it("422 WITHOUT a failures array is not a policy error → errors.generic", async () => {
    onSubmit(reject(422, "Unprocessable"));
    mountWithToken();
    fill(VALID);
    await submitForm();
    expect(screen.getByRole("alert")).toHaveTextContent(R("errors.generic"));
    expect(screen.queryByRole("link", { name: LINK_NAME })).toBeNull();
  });

  it("500 → errors.generic, no link; a network error (no response) too", async () => {
    onSubmit(reject(500, "boom"));
    const first = mountWithToken();
    fill(VALID);
    await submitForm();
    expect(screen.getByRole("alert")).toHaveTextContent(R("errors.generic"));
    expect(screen.queryByRole("link", { name: LINK_NAME })).toBeNull();
    first.unmount();

    apiMock.post.mockImplementationOnce(() => Promise.reject(new Error("Network Error")));
    mountWithToken();
    fill(VALID);
    await submitForm();
    expect(screen.getByRole("alert")).toHaveTextContent(R("errors.generic"));
  });

  it("a second submit clears the previous link-error before the new result lands", async () => {
    onSubmit(reject(404, "not found"));
    mountWithToken();
    fill(VALID);
    await submitForm();
    expect(screen.getByRole("link", { name: LINK_NAME })).toBeInTheDocument();

    // Next attempt fails client-side (mismatch) — the stale 404 link must go.
    fireEvent.change(confirm(), { target: { value: `${VALID}x` } });
    await submitForm();
    expect(screen.getByRole("alert")).toHaveTextContent(R("errors.mismatch"));
    expect(screen.queryByRole("link", { name: LINK_NAME })).toBeNull();
  });
});

describe("ResetPasswordClient — confirm-field eye toggle (:136-154)", () => {
  it("closed by default (type=password, label toggle_show); open after click; closed again after a second click", () => {
    mountWithToken();
    const input = confirm();
    expect(input).toHaveAttribute("type", "password");

    const show = screen.getByRole("button", { name: R("toggle_show") });
    fireEvent.click(show);
    expect(input).toHaveAttribute("type", "text");
    expect(screen.queryByRole("button", { name: R("toggle_show") })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: R("toggle_hide") }));
    expect(input).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: R("toggle_show") })).toBeInTheDocument();
  });
});

describe("ResetPasswordClient — a dead link says so on arrival", () => {
  it.each([
    [404, "invalid_link"],
    [410, "expired_link"],
  ])("%s from the check → the message and a new-link link, no form", async (status, key) => {
    apiMock.post.mockImplementation(reject(status, "dead"));
    await act(async () => {
      mountWithToken();
    });
    expect(screen.getByRole("alert")).toHaveTextContent(R(key));
    expect(screen.getByRole("link", { name: LINK_NAME })).toHaveAttribute("href", "/forgot-password");
    expect(screen.queryByTestId("pw")).toBeNull();
    expect(apiMock.post).toHaveBeenCalledWith(CHECK, { token: "tok-123" });
  });

  it("a backend without the check route (404 Not Found) leaves the form", async () => {
    apiMock.post.mockImplementation(reject(404, "Not Found"));
    await act(async () => {
      mountWithToken();
    });
    expect(screen.getByTestId("pw")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: LINK_NAME })).toBeNull();
  });

  it.each([429, 500])("%s from the check leaves the form", async (status) => {
    apiMock.post.mockImplementation(reject(status, "x"));
    await act(async () => {
      mountWithToken();
    });
    expect(screen.getByTestId("pw")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
