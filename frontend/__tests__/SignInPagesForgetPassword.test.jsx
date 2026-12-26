/**
 * Pages are kept alive after the visitor leaves them (cacheComponents, React
 * Activity). On a shared device, whoever opened /login after a sign-out found
 * the last person's email and password still filled in (measured on production,
 * 23/12). A sign-out drops every kept page, whichever page she signed in from;
 * a half-filled form keeps its text while nobody signs out. The auth provider
 * is the real one: the sign-out below is its own `logout`.
 */
import { Activity } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import LoginClient from "@/app/[locale]/login/LoginClient";
import RegisterClient from "@/app/[locale]/register/RegisterClient";
import Pressable from "@/components/ui/Pressable";
import ForgetOnSignOut from "@/components/ForgetOnSignOut";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { addFreeLine, useFreeLines } from "@/lib/manual-free-lines";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/",
}));
vi.mock("next-intl", () => {
  const translate = (key) => key;
  translate.rich = translate;
  return { useTranslations: () => translate };
});
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => <span>{children}</span>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(() => Promise.reject(new Error("offline"))),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/AppleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/PasswordInput", () => ({
  default: ({ value, onChange }) => (
    <input data-testid="register-password" value={value} onChange={onChange} />
  ),
}));

/** The site's header: outside the kept pages, as in the layout. */
function SignOut() {
  const { logout } = useAuth();
  return <Pressable onClick={logout}>sign out</Pressable>;
}

function FreeLineNames() {
  return <p data-testid="lines">{useFreeLines().map((line) => line.name).join(" ")}</p>;
}

const PAGES = [
  {
    name: "/login",
    Page: LoginClient,
    fields: () => [screen.getByTestId("login-email"), screen.getByTestId("login-password")],
  },
  {
    name: "/register",
    Page: RegisterClient,
    fields: () => [screen.getByTestId("register-email"), screen.getByTestId("register-password")],
  },
];
const TYPED = ["dana@example.com", "SecretPass1!"];

/** Fills the page, leaves it, and returns a way to open it again. */
const fillAndLeave = async ({ Page, fields }) => {
  const site = (mode) => (
    <AuthProvider>
      <SignOut />
      <ForgetOnSignOut>
        <Activity mode={mode}><Page /></Activity>
      </ForgetOnSignOut>
    </AuthProvider>
  );
  const view = render(site("visible"));
  await waitFor(() => expect(fields()[0]).toBeVisible());
  for (const [index, field] of fields().entries()) {
    fireEvent.change(field, { target: { value: TYPED[index] } });
  }
  view.rerender(site("hidden"));
  return () => view.rerender(site("visible"));
};

describe("signing out forgets what was typed in a page left before", () => {
  beforeEach(() => localStorage.clear());

  it.each(PAGES)("$name: signed out, opened again: empty", async (entry) => {
    const openAgain = await fillAndLeave(entry);
    fireEvent.click(screen.getByText("sign out"));
    openAgain();
    await waitFor(() => expect(entry.fields()[0]).toBeVisible());
    expect(entry.fields().map((field) => field.value)).toEqual(["", ""]);
  });

  it.each(PAGES)("$name: nobody signed out, what was typed is still there", async (entry) => {
    const openAgain = await fillAndLeave(entry);
    openAgain();
    await waitFor(() => expect(entry.fields()[0]).toBeVisible());
    expect(entry.fields().map((field) => field.value)).toEqual(TYPED);
  });

  it("lines an owner had not sent yet go too", () => {
    render(<AuthProvider><SignOut /><FreeLineNames /></AuthProvider>);
    act(() => addFreeLine({ name: "עוגת גזר", qty: 1, priceAgorot: 9000 }));
    expect(screen.getByTestId("lines")).toHaveTextContent("עוגת גזר");
    fireEvent.click(screen.getByText("sign out"));
    expect(screen.getByTestId("lines")).toBeEmptyDOMElement();
  });
});
