import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-4467: from md: up the three link groups are side by side, and «גלו», the
// only group whose links can arrive late, is never the tallest. That is why
// MEH-3847's height hold could go.

// The footer language switch reads next-intl + the i18n router; stubbed here.
vi.mock("@/components/LanguageToggle", () => ({
  default: ({ variant }) => <button type="button" data-testid="language-toggle" data-variant={variant} />,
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

// MEH-1981: the footer newsletter now carries a CollectionNotice whose /privacy
// link is the locale-aware Link from @/i18n/navigation, which needs an intl
// context the key-echo next-intl mock above does not provide. Same stub the
// CategoryRequestModal / EventForm suites use — the link's behaviour is
// CollectionNotice.test.jsx's job; this file is about the nav groups.
vi.mock("@/i18n/navigation", () => ({
  // MEH-3059: Footer prefetches «כל בתי העסק» on intent via router.prefetch.
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@phosphor-icons/react", () => ({
  InstagramLogo: () => <span data-testid="ig" />,
  FacebookLogo: () => <span />, // MEH-2311
  TiktokLogo: () => <span />,
  YoutubeLogo: () => <span />,
  CaretDown: () => <span />,
  ArrowRight: () => <span data-testid="arrow" />,
}));

vi.mock("@/components/ButtonSpinner", () => ({ default: () => <span /> }));
// MEH-1918: the footer now asks GET /experiences/count to decide whether the
// data-gated "חוויות" link appears. A promise that never settles keeps the gate
// in its fail-closed state for this spec, so the link counts below stay about
// the MEH-1177 split and not about experience supply. The gate's own behaviour
// is asserted in ExperiencesNavGate.test.jsx.
// MEH-2554: Footer reads the signed-in user (the guest-only login link).
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({
  default: { post: vi.fn(), get: vi.fn(() => new Promise(() => {})) },
}));
vi.mock("@/lib/errors", () => ({ detailToMessage: (e) => String(e) }));
vi.mock("@/lib/constants", () => ({ BRAND_NAME: "מהמקור" }));

import Footer from "@/components/Footer";
import { NavSupplyProvider } from "@/lib/nav-supply-context";

const renderWith = (supply) =>
  render(
    <NavSupplyProvider supply={supply}>
      <Footer />
    </NavSupplyProvider>,
  );
const ALL_OFF = { events: false, experiences: false, groupBuys: false, rescue: false };
const ALL_ON = { events: true, experiences: true, groupBuys: true, rescue: true };
const linksIn = (container, id) => container.querySelectorAll(`#footer-group-${id} li`).length;

afterEach(() => vi.unstubAllEnvs());

describe("Footer link groups sit side by side on desktop (MEH-4467)", () => {
  it("the nav is a three-column grid from md: up and one stack below it", () => {
    render(<Footer />);
    const nav = screen.getByRole("navigation", { name: "nav.footer.nav_aria" });
    expect(nav.children).toHaveLength(3);
    expect(nav).toHaveClass("flex", "flex-col", "md:grid", "md:grid-cols-3");
  });

  it("the order in the HTML is brand, link groups, newsletter, and no CSS changes it", () => {
    const { container } = render(<Footer />);
    const nav = screen.getByRole("navigation", { name: "nav.footer.nav_aria" });
    const blocks = [...nav.parentElement.children];
    expect(blocks.map((b) => b.id || b.tagName)).toEqual(["DIV", "NAV", "newsletter"]);
    for (const b of [nav.parentElement, ...blocks, ...container.querySelectorAll("[class*='order-']")])
      expect(b.className).not.toMatch(/(^|[\s:])order-/);
  });

  it.each([
    ["0 gated hubs", ALL_OFF, 3],
    ["1 gated hub", { ...ALL_OFF, events: true }, 4],
    ["every hub", ALL_ON, 7],
  ])("«גלו» with %s is shorter than its neighbours, so the row keeps its height", (_, supply, rows) => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true"); // the rescue link is behind a flag too
    const { container } = renderWith(supply);
    expect(linksIn(container, "discover")).toBe(rows);
    expect(Math.max(linksIn(container, "about"), linksIn(container, "business"))).toBeGreaterThan(rows);
  });

  it("no group holds empty height, also while the server has no answer", () => {
    const { container } = render(<Footer />);
    const groups = [...container.querySelectorAll("[id^='footer-group-']")];
    expect(groups).toHaveLength(3);
    for (const group of groups) expect(group.className).not.toContain("min-h-");
  });
});
