/**
 * Refs MEH-4259 — the owner's «our emails bounce» banner on the dashboard.
 * States: fine (0 DOM), request failed (0 DOM), bounced + can change (link to
 * the email field), bounced + Google/Apple account (support button).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { useUserApi } from "@/lib/use-api";
import EmailBouncedBanner from "@/components/producer/EmailBouncedBanner";

vi.mock("@phosphor-icons/react", () => ({ EnvelopeSimple: () => <span /> }));
vi.mock("@/lib/use-api", () => ({ useUserApi: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

const T = he.dashboard.producer.email_bounced;
const CONTACT = he.errors.boundary.contact_link;

const wrap = (onSupport = () => {}) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <EmailBouncedBanner onSupport={onSupport} />
    </NextIntlClientProvider>,
  );

const answer = (data) => useUserApi.mockReturnValue({ data });

describe("EmailBouncedBanner", () => {
  beforeEach(() => { useUserApi.mockReset(); });

  it("renders nothing while the address is fine", () => {
    answer({ undeliverable: false, email: "a@example.com", can_change: true });
    const { container } = wrap();
    expect(useUserApi).toHaveBeenCalledWith("/users/me/email-status");
    expect(container.querySelector("[data-testid=email-bounced-banner]")).toBeNull();
  });

  it("renders nothing while loading or when the status cannot be read", () => {
    useUserApi.mockReturnValue({ data: undefined, error: new Error("down") });
    const { container } = wrap();
    expect(container.querySelector("[data-testid=email-bounced-banner]")).toBeNull();
  });

  it("names the address and links to the email field when it can change", async () => {
    answer({ undeliverable: true, email: "golan@example.com", can_change: true });
    wrap();
    const banner = await screen.findByTestId("email-bounced-banner");
    expect(banner.textContent).toContain(T.title);
    expect(banner.textContent).toContain("golan@example.com");
    const link = screen.getByRole("link", { name: T.cta_change });
    expect(link.getAttribute("href")).toBe("/settings#email-change");
    expect(screen.queryByRole("button", { name: CONTACT })).toBeNull();
  });

  it("offers support instead of a link for a Google or Apple account", async () => {
    const onSupport = vi.fn();
    answer({ undeliverable: true, email: "golan@example.com", can_change: false });
    wrap(onSupport);
    await screen.findByTestId("email-bounced-banner");
    expect(screen.queryByRole("link", { name: T.cta_change })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: CONTACT }));
    expect(onSupport).toHaveBeenCalledTimes(1);
  });

  // Refs MEH-4259 PR 3: on /settings (every account) the banner sits above the
  // field itself — no «update» link, and /contact instead of the support sheet.
  const onSettings = () =>
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <EmailBouncedBanner onSettings />
      </NextIntlClientProvider>,
    );

  it("on settings drops the update link (the form is right below)", async () => {
    answer({ undeliverable: true, email: "buyer@example.com", can_change: true });
    onSettings();
    const banner = await screen.findByTestId("email-bounced-banner");
    expect(banner.textContent).toContain("buyer@example.com");
    expect(screen.queryByRole("link", { name: T.cta_change })).toBeNull();
  });

  it("on settings sends a Google or Apple account to the contact page", async () => {
    answer({ undeliverable: true, email: "buyer@example.com", can_change: false });
    onSettings();
    await screen.findByTestId("email-bounced-banner");
    expect(screen.getByRole("link", { name: CONTACT }).getAttribute("href")).toBe("/contact");
  });
});
