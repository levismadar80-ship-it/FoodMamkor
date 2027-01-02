import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import LoginClient from "@/app/[locale]/login/LoginClient";

/**
 * MEH-2481 — after a password login, a business owner (a user carrying
 * `producer_id`) lands in `/producer/dashboard`, not on "/". Measured on
 * staging 28/10: a fresh owner was dropped on the homepage with no path to
 * the three required items.
 *
 * Discrimination: against the pre-change code (always `redirectTo`, i.e. "/")
 * the owner case fails. The consumer case and the explicit ?redirect= case
 * pass in both worlds and are the controls — the second is also MEH-1428's
 * contract, which this change must not loosen.
 */

const paramsRef = { current: new URLSearchParams("") };
const push = vi.fn();
const replace = vi.fn();
const loginMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => paramsRef.current,
}));
vi.mock("next-intl", () => ({ useTranslations: () => Object.assign((key) => key, { rich: (key) => key }) }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: null, loading: false, login: loginMock }),
}));
vi.mock("@/lib/env", () => ({
  env: { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "g", NEXT_PUBLIC_APPLE_CLIENT_ID: "a" },
}));
// MEH-4467: which address the page is open on; the host check itself is held in
// AdminHostBrowser.test.js.
const adminHost = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/admin-host", () => ({ onAdminHost: () => adminHost.on }));
vi.mock("next/image", () => ({ default: () => null }));
// The /login terms notice (MEH-2080) links through the locale-aware Link.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@phosphor-icons/react", () => ({
  ArrowsClockwise: () => null,
  CalendarPlus: () => null,
  Copy: () => null,
  DownloadSimple: () => null,
  PencilSimple: () => null,
  Plus: () => null,
  Printer: () => null,
  ShareNetwork: () => null,
  Trash: () => null,
  ArrowLeft: () => <span />,
  Check: () => <span />,
  CaretDown: () => <span />,
  ArrowRight: () => null,
  EnvelopeSimple: () => null,
  Eye: () => null,
  EyeSlash: () => null,
  Lock: () => null,
}));
// The real buttons call onSuccess(credential, me) once the server signed her in.
const oauthMe = vi.hoisted(() => ({ current: /** @type {any} */ (null) }));
const oauthStub = vi.hoisted(() => (/** @type {string} */ id) => {
  const Stub = (/** @type {any} */ { onSuccess }) =>
    createElement("button", { type: "button", "data-testid": id, onClick: () => onSuccess("credential", oauthMe.current) });
  return Stub;
});
vi.mock("@/components/GoogleAuthButton", () => ({ default: oauthStub("google-stub") }));
vi.mock("@/components/AppleAuthButton", () => ({ default: oauthStub("apple-stub") }));
vi.mock("@/components/ui/ButtonSpinner", () => ({ default: () => null }));

async function submitAs(me) {
  loginMock.mockResolvedValue(me);
  render(<LoginClient />);
  fireEvent.change(screen.getByTestId("login-email"), { target: { value: "owner@example.com" } });
  fireEvent.change(screen.getByTestId("login-password"), { target: { value: "Zx7Yp9Mq2Lr4" } });
  fireEvent.submit(screen.getByTestId("login-password").closest("form"));
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  return push.mock.calls[0][0];
}

beforeEach(() => {
  adminHost.on = false;
  paramsRef.current = new URLSearchParams("");
  push.mockClear();
  replace.mockClear();
  loginMock.mockReset();
});

describe("/login landing after a password login (MEH-2481)", () => {
  it("a business owner lands in the dashboard", async () => {
    expect(await submitAs({ id: "u1", role: "producer", producer_id: "p1" })).toBe(
      "/producer/dashboard",
    );
  });

  it("control: a consumer keeps the MEH-810 default", async () => {
    expect(await submitAs({ id: "u2", role: "consumer", producer_id: null })).toBe("/");
  });

  it("control: an explicit ?redirect= wins for an owner too (MEH-1428)", async () => {
    paramsRef.current = new URLSearchParams({ redirect: "/meshek?rt=tok#reviews" });
    expect(await submitAs({ id: "u1", role: "producer", producer_id: "p1" })).toBe(
      "/meshek?rt=tok#reviews",
    );
  });

  it("on the admin address the landing is /admin, for an admin who also owns a business too (MEH-4467)", async () => {
    adminHost.on = true;
    expect(await submitAs({ id: "u3", role: "admin", producer_id: "p1" })).toBe("/admin");
  });

  it("on the admin address ?redirect= still wins (MEH-4467)", async () => {
    adminHost.on = true;
    paramsRef.current = new URLSearchParams({ redirect: "/admin/producers" });
    expect(await submitAs({ id: "u3", role: "admin", producer_id: null })).toBe("/admin/producers");
  });
});

// MEH-4467: «המשך עם Google» sent an owner to "/", where the password form sent
// her to the dashboard; and /en/login sent an English reader to a Hebrew page.
describe("/login landing: the same place whichever way she signs in", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it.each(["google-stub", "apple-stub"])("%s: an owner lands in the dashboard, a customer on the home page", async (id) => {
    render(<LoginClient />);
    oauthMe.current = { id: "u1", role: "producer", producer_id: "p1" };
    fireEvent.click(await screen.findByTestId(id));
    expect(push).toHaveBeenLastCalledWith("/producer/dashboard");
    oauthMe.current = { id: "u2", role: "consumer", producer_id: null };
    fireEvent.click(screen.getByTestId(id));
    expect(push).toHaveBeenLastCalledWith("/");
  });

  it("order staff land on their one screen's side too", async () => {
    expect(await submitAs({ id: "u1", role: "user", staff_of: { id: "p1" } })).toBe("/producer/dashboard");
  });

  it("from /en/login she stays in English", async () => {
    window.history.replaceState(null, "", "/en/login");
    expect(await submitAs({ id: "u1", role: "producer", producer_id: "p1" })).toBe("/en/producer/dashboard");
  });
});
