import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import ForgotPasswordClient from "@/app/[locale]/forgot-password/ForgotPasswordClient";
import ResetPasswordClient from "@/app/[locale]/reset-password/ResetPasswordClient";

/**
 * MEH-2568 — the account pages share the /login template.
 *
 * Before: /forgot-password and /reset-password were a centred white card with
 * a leaf badge, /register put a 30vh photo band above the form on phones, and
 * /login (MEH-2397) had neither. Three looks for one family of pages.
 *
 * Pinned here:
 *   - forgot + reset (form and done states) render inside AuthSplitLayout's
 *     form pane, with the photo pane hidden below lg, and no `bg-surface` card
 *     wrapped around the form;
 *   - /register's photo pane is `hidden lg:block` like /login's: since
 *     MEH-4417 rendered in SeedMarkBesideText.test.jsx.
 *
 * Shown failing (MEH-1619): with the old ForgotPasswordClient /
 * ResetPasswordClient restored from origin/staging, the four render cases fail
 * on the missing `auth-form-pane`; with the old RegisterClient, the source case
 * fails on the `h-[30vh]` band class.
 */

const paramsRef = { current: new URLSearchParams("token=abc") };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => paramsRef.current,
}));
vi.mock("next-intl", () => ({
  useTranslations: (scope) => (key) => (scope ? `${scope}.${key}` : key),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@phosphor-icons/react", () => ({ LinkBreak: () => null, Eye: () => null, EyeSlash: () => null, Leaf: () => null, ArrowRight: () => null }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));
vi.mock("@/components/PasswordInput", () => ({
  default: (props) => <input aria-label="password" {...props} />,
}));
vi.mock("@/components/CollectionNotice", () => ({ default: () => null }));

function expectTemplate(container) {
  const pane = screen.getByTestId("auth-form-pane");
  expect(pane.querySelector("h1"), "the page title is the template's h1").not.toBeNull();
  const hero = screen.getByTestId("auth-hero-pane");
  expect(hero.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "lg:block"]));
  // MEH-4417: the photo pane follows the form pane in the DOM. When it came
  // first (moved behind the form with `lg:order-*`), a frame painted while
  // the HTML was still arriving drew it in the form's column and it jumped
  // 720 px when the form was parsed (CLS 0.400 on /forgot-password).
  const formColumn = pane.parentElement;
  expect(formColumn.parentElement, "form column and photo pane are siblings in the grid").toBe(hero.parentElement);
  expect(
    formColumn.compareDocumentPosition(hero) & Node.DOCUMENT_POSITION_FOLLOWING,
    "the photo pane comes after the form column in the DOM",
  ).toBeTruthy();
  const cards = [...container.querySelectorAll(".bg-surface")].filter((el) => el.contains(pane) || pane.contains(el) && el.querySelector("form"));
  expect(cards, "no white card around the form").toHaveLength(0);
}

describe("account pages share the /login template (MEH-2568)", () => {
  it("/forgot-password", () => {
    const { container } = render(<ForgotPasswordClient />);
    expectTemplate(container);
  });

  it("/reset-password with a token (form)", () => {
    paramsRef.current = new URLSearchParams("token=abc");
    const { container } = render(<ResetPasswordClient />);
    expectTemplate(container);
    expect(screen.getByTestId("auth-form-pane").querySelector("form")).not.toBeNull();
  });

  // MEH-4467: a dead link from an email is a page of its own, like every other
  // dead link on the site (StatusPage), not a box inside the sign-in template.
  it("/reset-password without a token is the shared dead-link page", () => {
    paramsRef.current = new URLSearchParams("");
    render(<ResetPasswordClient />);
    const page = screen.getByTestId("reset-password-page");
    expect(within(page).getByTestId("status-page")).toBeInTheDocument();
    expect(within(page).getByRole("alert")).toBeInTheDocument();
    expect(within(page).getByRole("link")).toHaveAttribute("href", "/forgot-password");
  });

  // MEH-4417: /register (and /login) now draw the photo pane through
  // AuthHeroPane; the rendered check of both pages, phone class and DOM order
  // included, is in SeedMarkBesideText.test.jsx ("puts the photo pane after
  // the form"). This case replaced a source-text read of RegisterClient.
});
