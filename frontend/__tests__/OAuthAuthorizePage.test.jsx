/**
 * Owner MCP chunk A — the consent page Claude / ChatGPT send a business owner
 * to. Behaviour: what the owner sees in each state, and that every redirect it
 * follows is the one the server returned (the page never builds one).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import OAuthAuthorizeClient from "@/app/[locale]/oauth/authorize/OAuthAuthorizeClient";

const authRef = { current: { user: null, loading: false, logout: vi.fn() } };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authRef.current }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key, values) => (values ? `${key}:${JSON.stringify(values)}` : key),
}));
const QUERY =
  "response_type=code&client_id=mhk.abc.def&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb&state=s1" +
  "&code_challenge=" + "a".repeat(43) + "&code_challenge_method=S256&evil=1";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(QUERY) }));
const apiPost = vi.fn();
vi.mock("@/lib/api", () => ({ default: { post: (...a) => apiPost(...a) } }));
vi.mock("@phosphor-icons/react", () => ({
  ArrowRight: () => null,
  CheckCircle: () => null,
  LinkBreak: () => null,
  PlugsConnected: () => null,
}));
const assertion = vi.fn();
const supported = vi.fn(() => true);
vi.mock("@/lib/webauthn", () => ({
  getPasskeyAssertion: (...a) => assertion(...a),
  passkeysSupported: () => supported(),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

const OK = { ok: true, client_name: "Claude", client_host: "claude.ai", scopes: ["business:read", "business:write"] };
const OWNER = { email: "owner@example.com", producer_id: "p1" };
const assign = vi.fn();
let realLocation;

function answer(byPath) {
  apiPost.mockImplementation((path) => Promise.resolve({ data: byPath[path] }));
}

beforeEach(() => {
  apiPost.mockReset();
  assign.mockReset();
  assertion.mockReset();
  authRef.current = { user: OWNER, loading: false, logout: vi.fn() };
  realLocation = window.location;
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { assign, pathname: "/oauth/authorize", search: "?" + QUERY },
  });
});
afterEach(() => {
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
});

describe("OAuth consent page", () => {
  it("sends only the OAuth parameters to the check", async () => {
    answer({ "/oauth/authorize/check": OK });
    render(<OAuthAuthorizeClient />);
    await screen.findByTestId("oauth-consent");
    const [path, body] = apiPost.mock.calls[0];
    expect(path).toBe("/oauth/authorize/check");
    expect(body.client_id).toBe("mhk.abc.def");
    expect(body).not.toHaveProperty("evil");
  });

  it("shows the app, both permissions and the return host to the owner", async () => {
    answer({ "/oauth/authorize/check": OK });
    render(<OAuthAuthorizeClient />);
    expect(await screen.findByText('title:{"app":"Claude"}')).toBeTruthy();
    expect(screen.getByText("scope_read")).toBeTruthy();
    expect(screen.getByText("scope_write")).toBeTruthy();
    expect(screen.getByText('return_note:{"host":"claude.ai"}')).toBeTruthy();
  });

  it("approve follows the redirect the server returned", async () => {
    answer({
      "/oauth/authorize/check": OK,
      "/oauth/authorize/approve": { redirect_to: "https://claude.ai/cb?code=c1&state=s1" },
    });
    render(<OAuthAuthorizeClient />);
    fireEvent.click(await screen.findByTestId("oauth-approve"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/cb?code=c1&state=s1"));
  });

  it("customer details start unticked, and go with the approval only when ticked", async () => {
    answer({ "/oauth/authorize/check": OK, "/oauth/authorize/approve": { redirect_to: "https://claude.ai/cb?code=c1" } });
    const sent = () => apiPost.mock.calls.filter(([path]) => path === "/oauth/authorize/approve").map(([, body]) => body);
    const { unmount } = render(<OAuthAuthorizeClient />);
    expect(await screen.findByTestId("oauth-customer-details")).not.toBeChecked();
    fireEvent.click(screen.getByTestId("oauth-approve"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).not.toHaveProperty("customer_details");
    unmount();
    render(<OAuthAuthorizeClient />);
    fireEvent.click(await screen.findByTestId("oauth-customer-details"));
    fireEvent.click(screen.getByTestId("oauth-approve"));
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1].customer_details).toBe(true);
  });

  it.each(["customer", "admin"])("a %s connection has no customer-details line", async (audience) => {
    answer({ "/oauth/authorize/check": { ...OK, audience } });
    render(<OAuthAuthorizeClient />);
    await screen.findByTestId("oauth-consent");
    expect(screen.queryByTestId("oauth-customer-details")).toBeNull();
  });

  it("cancel follows the server's access_denied redirect", async () => {
    answer({
      "/oauth/authorize/check": OK,
      "/oauth/authorize/deny": { redirect_to: "https://claude.ai/cb?error=access_denied" },
    });
    render(<OAuthAuthorizeClient />);
    fireEvent.click(await screen.findByTestId("oauth-deny"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/cb?error=access_denied"));
  });

  it("an invalid request is shown, never redirected", async () => {
    answer({ "/oauth/authorize/check": { ok: false, scopes: [] } });
    render(<OAuthAuthorizeClient />);
    expect(await screen.findByTestId("oauth-invalid")).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });

  it("a request the server sends back goes back to the app", async () => {
    answer({ "/oauth/authorize/check": { ok: false, scopes: [], redirect_to: "https://claude.ai/cb?error=invalid_scope" } });
    render(<OAuthAuthorizeClient />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/cb?error=invalid_scope"));
  });

  it("a signed-out visitor is asked to sign in and comes back here", async () => {
    authRef.current = { user: null, loading: false, logout: vi.fn() };
    answer({ "/oauth/authorize/check": OK });
    render(<OAuthAuthorizeClient />);
    expect(await screen.findByTestId("oauth-login")).toBeTruthy();
    fireEvent.click(screen.getByText("login_cta"));
    expect(assign).toHaveBeenCalledWith(`/login?redirect=${encodeURIComponent("/oauth/authorize?" + QUERY)}`);
  });

  it("an account with no business cannot approve", async () => {
    authRef.current = { user: { email: "c@example.com", producer_id: null }, loading: false, logout: vi.fn() };
    answer({ "/oauth/authorize/check": OK });
    render(<OAuthAuthorizeClient />);
    expect(await screen.findByTestId("oauth-not-owner")).toBeTruthy();
    expect(screen.queryByTestId("oauth-approve")).toBeNull();
  });

  it("a refused approve shows an error and stays", async () => {
    apiPost.mockImplementation((path) =>
      path === "/oauth/authorize/check" ? Promise.resolve({ data: OK }) : Promise.reject(new Error("x")),
    );
    render(<OAuthAuthorizeClient />);
    fireEvent.click(await screen.findByTestId("oauth-approve"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });
  // MEH-2109 step 4: a customer connects an app to her own orders.
  const CUSTOMER_OK = { ...OK, scopes: ["orders:read", "orders:write"], audience: "customer" };

  it("a customer with no business sees the orders consent and can approve", async () => {
    authRef.current = { user: { email: "c@example.com", producer_id: null }, loading: false, logout: vi.fn() };
    answer({
      "/oauth/authorize/check": CUSTOMER_OK,
      "/oauth/authorize/approve": { redirect_to: "https://claude.ai/cb?code=c2&state=s1" },
    });
    render(<OAuthAuthorizeClient />);
    expect(await screen.findByText('customer_title:{"app":"Claude"}')).toBeTruthy();
    expect(screen.getByText("customer_scope_read")).toBeTruthy();
    expect(screen.getByText("customer_scope_write")).toBeTruthy();
    expect(screen.getByText("customer_business_note")).toBeTruthy();
    expect(screen.queryByTestId("oauth-not-owner")).toBeNull();
    expect(screen.queryByText("scope_write")).toBeNull();
    fireEvent.click(screen.getByTestId("oauth-approve"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/cb?code=c2&state=s1"));
  });

  it("a business owner connecting as a customer sees the orders wording, not the business one", async () => {
    answer({ "/oauth/authorize/check": CUSTOMER_OK });
    render(<OAuthAuthorizeClient />);
    expect(await screen.findByText('customer_title:{"app":"Claude"}')).toBeTruthy();
    expect(screen.queryByText('title:{"app":"Claude"}')).toBeNull();
    expect(screen.queryByText("scope_read")).toBeNull();
  });

  it("a signed-out customer is asked to sign in to her own account", async () => {
    authRef.current = { user: null, loading: false, logout: vi.fn() };
    answer({ "/oauth/authorize/check": CUSTOMER_OK });
    render(<OAuthAuthorizeClient />);
    expect(await screen.findByTestId("oauth-login")).toBeTruthy();
    expect(screen.getByText("customer_login_body")).toBeTruthy();
    expect(screen.getByText("login_link")).toBeTruthy();
    expect(screen.queryByText("login_body")).toBeNull();
  });

  it("taking a place for her has its own line on the consent", async () => {
    answer({ "/oauth/authorize/check": { ...CUSTOMER_OK, scopes: [...CUSTOMER_OK.scopes, "signups:write"] } });
    render(<OAuthAuthorizeClient />);
    await screen.findByTestId("oauth-consent");
    expect(screen.getByText("customer_scope_signups")).toBeTruthy();
  });

  it("a permission the page has no words for is shown with the broadest wording", async () => {
    answer({ "/oauth/authorize/check": { ...CUSTOMER_OK, scopes: ["orders:read", "orders:other"] } });
    render(<OAuthAuthorizeClient />);
    await screen.findByTestId("oauth-consent");
    expect(screen.getByText("customer_scope_write")).toBeTruthy();
  });

  // Admin MCP (10/12/2026): the admin connects an app to the admin account.
  const ADMIN_OK = { ...OK, scopes: ["admin:read"], audience: "admin" };

  it("an admin with no business sees the admin consent, not the not-owner screen", async () => {
    authRef.current = { user: { email: "a@example.com", producer_id: null }, loading: false, logout: vi.fn() };
    answer({ "/oauth/authorize/check": ADMIN_OK });
    render(<OAuthAuthorizeClient />);
    expect(await screen.findByText('admin_title:{"app":"Claude"}')).toBeTruthy();
    expect(screen.getByText("admin_scope_read")).toBeTruthy();
    expect(screen.queryByText("admin_scope_write")).toBeNull();
    expect(screen.queryByTestId("oauth-not-owner")).toBeNull();
    expect(screen.queryByText("scope_write")).toBeNull();
  });

  it("an admin asked for admin:write sees the write wording too", async () => {
    authRef.current = { user: { email: "a@example.com", producer_id: null }, loading: false, logout: vi.fn() };
    answer({ "/oauth/authorize/check": { ...ADMIN_OK, scopes: ["admin:read", "admin:write"] } });
    render(<OAuthAuthorizeClient />);
    await screen.findByText('admin_title:{"app":"Claude"}');
    expect(screen.getByText("admin_scope_read")).toBeTruthy();
    expect(screen.getByText("admin_scope_write")).toBeTruthy();
  });

  it("an admin approves with a fresh passkey assertion sent with the approval", async () => {
    authRef.current = { user: { email: "a@example.com", producer_id: null }, loading: false, logout: vi.fn() };
    answer({
      "/oauth/authorize/check": ADMIN_OK,
      "/oauth/authorize/passkey-options": { ticket: "tk1", options: { challenge: "c1" } },
      "/oauth/authorize/approve": { redirect_to: "https://claude.ai/cb?code=a1&state=s1" },
    });
    assertion.mockResolvedValue({ id: "cred1" });
    render(<OAuthAuthorizeClient />);
    await screen.findByTestId("oauth-consent");
    fireEvent.click(screen.getByTestId("oauth-approve"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/cb?code=a1&state=s1"));
    expect(assertion).toHaveBeenCalledWith({ challenge: "c1" });
    const approve = apiPost.mock.calls.find(([path]) => path === "/oauth/authorize/approve");
    expect(approve[1].passkey).toEqual({ ticket: "tk1", credential: { id: "cred1" } });
    expect(approve[1].client_id).toBe("mhk.abc.def");
  });

  it("an admin with no passkey on this device gets the way to add one, and back", async () => {
    authRef.current = { user: { email: "a@example.com", producer_id: null }, loading: false, logout: vi.fn() };
    answer({ "/oauth/authorize/check": ADMIN_OK, "/oauth/authorize/passkey-options": { ticket: "t", options: {} } });
    assertion.mockRejectedValue(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    render(<OAuthAuthorizeClient />);
    await screen.findByTestId("oauth-consent");
    expect(screen.queryByTestId("oauth-add-passkey")).toBeNull();
    fireEvent.click(screen.getByTestId("oauth-approve"));
    const link = await screen.findByTestId("oauth-add-passkey");
    expect(screen.getByText("passkey_elsewhere")).toBeTruthy();
    const href = new URL(link.getAttribute("href"), "https://x.test");
    expect(href.pathname + href.hash).toBe("/admin/settings#passkeys");
    expect(href.searchParams.get("return")).toBe("/oauth/authorize?" + QUERY);
    expect(apiPost.mock.calls.some(([path]) => path === "/oauth/authorize/approve")).toBe(false);
  });

  it("a browser with no passkeys at all says so, and sends nothing", async () => {
    supported.mockReturnValueOnce(false);
    authRef.current = { user: { email: "a@example.com", producer_id: null }, loading: false, logout: vi.fn() };
    answer({ "/oauth/authorize/check": ADMIN_OK });
    render(<OAuthAuthorizeClient />);
    await screen.findByTestId("oauth-consent");
    fireEvent.click(screen.getByTestId("oauth-approve"));
    expect(await screen.findByText("passkey_unsupported")).toBeTruthy();
    expect(apiPost.mock.calls.every(([path]) => path === "/oauth/authorize/check")).toBe(true);
  });

  it("an owner approves without a passkey step", async () => {
    answer({
      "/oauth/authorize/check": OK,
      "/oauth/authorize/approve": { redirect_to: "https://claude.ai/cb?code=o1&state=s1" },
    });
    render(<OAuthAuthorizeClient />);
    await screen.findByTestId("oauth-consent");
    fireEvent.click(screen.getByTestId("oauth-approve"));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(assertion).not.toHaveBeenCalled();
    const approve = apiPost.mock.calls.find(([path]) => path === "/oauth/authorize/approve");
    expect(approve[1].passkey).toBeUndefined();
  });

  it("a signed-out admin is asked to sign in, not to the business account", async () => {
    authRef.current = { user: null, loading: false, logout: vi.fn() };
    answer({ "/oauth/authorize/check": ADMIN_OK });
    render(<OAuthAuthorizeClient />);
    expect(await screen.findByTestId("oauth-login")).toBeTruthy();
    expect(screen.getByText("admin_login_body")).toBeTruthy();
    expect(screen.getByText("login_link")).toBeTruthy();
    expect(screen.queryByText("login_cta")).toBeNull();
  });
});
