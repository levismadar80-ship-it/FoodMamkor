/**
 * MEH-4406 item 4: the /join funnel events. Each test renders the real
 * component and asserts what reached trackEvent.
 * DISCRIMINATION: before this change none of the three events existed, so
 * every positive case below fails against the old code; the controls stop
 * "always fires".
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const trackEvent = vi.fn();
vi.mock("@/lib/analytics", () => ({ trackEvent: (...a) => trackEvent(...a) }));
let authState = { user: null, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authState }));
vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));

import BusinessCtaLink from "@/components/BusinessCtaLink";
import JoinViewBeacon from "@/components/join/JoinViewBeacon";

beforeEach(() => {
  trackEvent.mockClear();
  authState = { user: null, loading: false };
});

describe("join_cta_clicked", () => {
  it("a guest click sends the placement", () => {
    render(<BusinessCtaLink href="/register/producer" trackPlacement="join-hero" data-testid="cta">go</BusinessCtaLink>);
    fireEvent.click(screen.getByTestId("cta"));
    expect(trackEvent).toHaveBeenCalledWith("join_cta_clicked", { placement: "join-hero" });
  });
  it("control: no trackPlacement → no event", () => {
    render(<BusinessCtaLink href="/register/producer" data-testid="cta">go</BusinessCtaLink>);
    fireEvent.click(screen.getByTestId("cta"));
    expect(trackEvent).not.toHaveBeenCalled();
  });
  it.each(["producer", "admin"])("a %s does not see the optional signup-only link", (role) => {
    authState = { user: { role }, loading: false };
    render(<BusinessCtaLink href="/recommend?mine=1" hideForProducer data-testid="draft">draft</BusinessCtaLink>);
    expect(screen.queryByRole("link")).toBeNull();
    // Kept as an invisible box so nothing under it moves when auth resolves.
    expect(screen.getByTestId("draft")).toHaveClass("invisible");
  });

  it("a shopper can use the optional assisted draft link without a registration event", () => {
    authState = { user: { role: "consumer" }, loading: false };
    render(<BusinessCtaLink href="/recommend?mine=1" hideForProducer>draft</BusinessCtaLink>);
    const link = screen.getByRole("link", { name: "draft" });
    expect(link.getAttribute("href")).toBe("/recommend?mine=1");
    fireEvent.click(link);
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it("control: a producer's dashboard link sends nothing", () => {
    authState = { user: { role: "producer" }, loading: false };
    render(<BusinessCtaLink href="/register/producer" trackPlacement="join-hero">go</BusinessCtaLink>);
    fireEvent.click(screen.getByText("dashboard"));
    expect(trackEvent).not.toHaveBeenCalled();
  });
});

describe("join_viewed", () => {
  it("fires once on mount with a coarse from tag and entry", () => {
    window.history.replaceState({}, "", "/join?from=home");
    render(<JoinViewBeacon />);
    expect(trackEvent).toHaveBeenCalledTimes(1);
    const [name, props] = trackEvent.mock.calls[0];
    expect(name).toBe("join_viewed");
    expect(props.from).toBe("home");
    expect(["internal", "external", "none"]).toContain(props.entry);
  });
  it("a hand-crafted ?from= is reduced to other", () => {
    window.history.replaceState({}, "", "/join?from=Some%20Free%20Text");
    render(<JoinViewBeacon />);
    expect(trackEvent.mock.calls[0][1].from).toBe("other");
  });
});

describe("wired call sites", () => {
  it("the closing band forwards its placement", async () => {
    const { default: ClosingCtaBand } = await import("@/components/ClosingCtaBand");
    render(<ClosingCtaBand title="t" body="b" ctaHref="/register/producer" ctaLabel="go" ctaTestId="closing-cta" ctaPlacement="join-closing" />);
    fireEvent.click(screen.getByTestId("closing-cta"));
    expect(trackEvent).toHaveBeenCalledWith("join_cta_clicked", { placement: "join-closing" });
  });
  it("a caller's own onClick still runs next to the tracking", () => {
    const own = vi.fn();
    render(<BusinessCtaLink href="/x" trackPlacement="join-hero" onClick={own} data-testid="cta">go</BusinessCtaLink>);
    fireEvent.click(screen.getByTestId("cta"));
    expect(own).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith("join_cta_clicked", { placement: "join-hero" });
  });
});
