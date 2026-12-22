import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

/** MEH-4467 — an owner who already has a page can sign in from the /join hero. */
const auth = vi.hoisted(() => ({ value: { user: null, loading: false } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth.value }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

import OwnerLoginLink from "@/components/join/OwnerLoginLink";

const show = (locale = "he") =>
  render(
    <NextIntlClientProvider locale={locale} messages={{}}>
      <OwnerLoginLink>כבר רשומים? התחברו</OwnerLoginLink>
    </NextIntlClientProvider>,
  );

describe("OwnerLoginLink", () => {
  beforeEach(() => { auth.value = { user: null, loading: false }; });

  it("signed out: a link to sign in that returns to the dashboard", () => {
    show();
    expect(screen.getByRole("link", { name: "כבר רשומים? התחברו" }))
      .toHaveAttribute("href", "/login?redirect=%2Fproducer%2Fdashboard");
  });

  it("English: returns to the English dashboard", () => {
    show("en");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/login?redirect=%2Fen%2Fproducer%2Fdashboard");
  });

  it("while the session is read: already there, as in the server's HTML", () => {
    auth.value = { user: null, loading: true };
    show();
    expect(screen.getByRole("link")).toBeInTheDocument();
  });

  it.each(["producer", "consumer", "admin"])("signed in as %s: no link, the box stays", (role) => {
    auth.value = { user: { role }, loading: false };
    const { container } = show();
    expect(screen.queryByRole("link")).toBeNull();
    expect(container.firstChild).toHaveClass("invisible", "min-h-touch");
  });
});
