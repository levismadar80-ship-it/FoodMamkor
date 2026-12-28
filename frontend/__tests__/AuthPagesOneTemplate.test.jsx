import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import ForgotPasswordClient from "@/app/[locale]/forgot-password/ForgotPasswordClient";
import ResetPasswordClient from "@/app/[locale]/reset-password/ResetPasswordClient";

/**
 * MEH-2568, MEH-4467: the short account forms share one plain page.
 *
 * /forgot-password and /reset-password were first a white card with a leaf
 * badge (MEH-2568), then a copy of /login with the same crate photo, which made
 * five pages with one photo (24/12/2026). Pinned here: the form stands in
 * AuthFormLayout's column with the h1 in it, no photo pane, and no `bg-surface`
 * card around the form; a dead reset link is the site's StatusPage, with the
 * way to a new link.
 */

const paramsRef = { current: new URLSearchParams("token=abc") };
vi.mock("next/navigation", () => ({
  useSearchParams: () => paramsRef.current,
}));
vi.mock("next-intl", () => ({
  useTranslations: (scope) => (key) => (scope ? `${scope}.${key}` : key),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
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
  expect(screen.queryByTestId("auth-hero-pane"), "no photo on a short account form").toBeNull();
  const cards = [...container.querySelectorAll(".bg-surface")].filter((el) => el.contains(pane) || pane.contains(el) && el.querySelector("form"));
  expect(cards, "no white card around the form").toHaveLength(0);
}

describe("the short account forms share one plain page (MEH-2568, MEH-4467)", () => {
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
