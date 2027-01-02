import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-1954: FooterSlot routes three ways — null on /map, DashboardFooter on
// producer-dashboard routes, the consumer Footer everywhere else. The mock
// pathname is mutable so each case re-renders the same component under a
// different route, which is the exact thing the slot discriminates on.
let mockPathname = "/";
// The footer language switch reads next-intl + the i18n router; stubbed here.
vi.mock("@/components/LanguageToggle", () => ({
  default: ({ variant }) => <button type="button" data-testid="language-toggle" data-variant={variant} />,
}));
vi.mock("@/i18n/navigation", () => ({
  // MEH-3059: Footer prefetches «כל בתי העסק» on intent via router.prefetch.
  useRouter: () => ({ prefetch: () => {} }),
  usePathname: () => mockPathname,
  // MEH-1981: the consumer Footer now carries a CollectionNotice whose
  // /privacy link is this module's locale-aware Link; without the stub the
  // consumer-footer cases throw "No Link export is defined on the mock".
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
  useLocale: () => "he", // MEH-4380: the footer brand name follows the locale
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock("next/image", () => ({
  default: (props) => <img alt={props.alt ?? ""} {...props} />,
}));
vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  ...(await importOriginal()),
  InstagramLogo: () => <span data-testid="ig" />,
  FacebookLogo: () => <span />, // MEH-2311
  TiktokLogo: () => <span />,
  YoutubeLogo: () => <span />,
  CaretDown: () => <span />,
  ArrowRight: () => <span data-testid="arrow" />,
}));
vi.mock("@/components/ui/ButtonSpinner", () => ({ default: () => <span /> }));
// Fail-closed experiences gate (see FooterNavGroups.test.jsx) — keeps the
// consumer-footer render independent of experience supply.
// MEH-2554: Footer reads the signed-in user (the guest-only login link).
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }), useOptionalAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({
  default: { post: vi.fn(), get: vi.fn(() => new Promise(() => {})) },
}));
vi.mock("@/lib/errors", () => ({ detailToMessage: (e) => String(e) }));
vi.mock("@/lib/constants", () => ({ brandNameFor: () => "מהמקור" }));

import FooterSlot from "@/components/FooterSlot";

beforeEach(() => {
  mockPathname = "/";
});

describe("FooterSlot routing (MEH-1954)", () => {
  it("renders the full consumer footer on a public route", () => {
    mockPathname = "/producers";
    render(<FooterSlot />);
    // The newsletter heading exists only in the consumer footer.
    expect(screen.getByText("nav.footer.newsletter_heading")).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-footer")).not.toBeInTheDocument();
  });

  it("renders the slim dashboard footer on producer-dashboard routes", () => {
    mockPathname = "/producer/dashboard/events";
    render(<FooterSlot />);
    expect(screen.getByTestId("dashboard-footer")).toBeInTheDocument();
    // Consumer-only surfaces must be absent: newsletter + discover nav.
    expect(screen.queryByText("nav.footer.newsletter_heading")).not.toBeInTheDocument();
    // MEH-2858: «גלו עסקים» (nav_discover) left the consumer footer, so the
    // marker is the «גלו» group heading — absent from the slim footer.
    expect(screen.queryByText("nav.footer.group_discover_heading")).not.toBeInTheDocument();
  });

  it("keeps the slim footer on the dashboard root path", () => {
    mockPathname = "/producer/dashboard";
    render(<FooterSlot />);
    expect(screen.getByTestId("dashboard-footer")).toBeInTheDocument();
  });

  it("does NOT slim the public producer detail page — only /producer/dashboard", () => {
    // /producer/[id] is a consumer surface; a prefix match on "/producer"
    // alone would wrongly slim it. This is the case that discriminates the
    // exact-prefix guard from a looser startsWith("/producer").
    mockPathname = "/producer/42";
    render(<FooterSlot />);
    expect(screen.getByText("nav.footer.newsletter_heading")).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-footer")).not.toBeInTheDocument();
  });

  it("renders nothing on /map (MEH-30 behaviour preserved)", () => {
    mockPathname = "/map";
    const { container } = render(<FooterSlot />);
    expect(container).toBeEmptyDOMElement();
  });

  it("slim footer carries the IS-5568 accessibility link (MEH-867 must not regress)", () => {
    mockPathname = "/producer/dashboard";
    render(<FooterSlot />);
    const links = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).toContain("/accessibility");
    expect(links).toContain("/terms");
    // MEH-4815: a business's own terms sit one tap from the dashboard.
    expect(links).toContain("/terms/business");
    expect(links).toContain("/privacy");
    expect(links).toContain("/contact");
    expect(links).not.toContain("/about#contact");
  });
});

describe("FooterSlot on one-task pages (MEH-4467)", () => {
  it("renders the slim footer with the language switch and the site-footer reserve", () => {
    mockPathname = "/login";
    render(<FooterSlot />);
    const footer = screen.getByTestId("dashboard-footer");
    expect(footer).toHaveAttribute("data-site-footer");
    expect(screen.getByTestId("language-toggle")).toBeInTheDocument();
  });

  it.each([
    "/c/a-token",
    "/claim",
    "/claim/a-token",
    "/delivery-waitlist/unsubscribe",
    "/freshness/confirm",
    "/holiday-hours/confirm",
    "/order-destinations/verify",
    "/owner-invite/a-token",
    "/staff-invite/a-token",
  ])("a page opened from a personal link has no newsletter under it: %s", (path) => {
    mockPathname = path;
    render(<FooterSlot />);
    expect(screen.getByTestId("dashboard-footer")).toHaveAttribute("data-site-footer");
    expect(screen.queryByText("nav.footer.newsletter_heading")).not.toBeInTheDocument();
  });

  it.each(["/categories", "/claims-example", "/favorites", "/v/a-token"])(
    "keeps the full footer on a page people browse: %s",
    (path) => {
      mockPathname = path;
      render(<FooterSlot />);
      expect(screen.getByText("nav.footer.newsletter_heading")).toBeInTheDocument();
    },
  );

  it("keeps the dashboard footer without either", () => {
    mockPathname = "/producer/dashboard";
    render(<FooterSlot />);
    expect(screen.getByTestId("dashboard-footer")).not.toHaveAttribute("data-site-footer");
    expect(screen.queryByTestId("language-toggle")).not.toBeInTheDocument();
  });
});
