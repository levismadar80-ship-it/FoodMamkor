import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-4467: from md: up the three link groups are side by side, and «גלו», the
// only group whose links can arrive late, is never taller than both others. That is why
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
// MEH-1918: the footer now asks GET /experiences/count to decide whether the
// data-gated "חוויות" link appears. A promise that never settles keeps the gate
// in its fail-closed state for this spec, so the link counts below stay about
// the MEH-1177 split and not about experience supply. The gate's own behaviour
// is asserted in ExperiencesNavGate.test.jsx.
// MEH-2554: Footer reads the signed-in user (the guest-only login link).
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }), useOptionalAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({
  default: { post: vi.fn(), get: vi.fn(() => new Promise(() => {})) },
}));
vi.mock("@/lib/errors", () => ({ detailToMessage: (e) => String(e) }));
vi.mock("@/lib/constants", () => ({ brandNameFor: () => "מהמקור" }));

import Footer from "@/components/Footer";
import { NavSupplyProvider } from "@/lib/nav-supply-context";
import { NAV_SUPPLY_UNKNOWN } from "@/lib/nav-supply-rules";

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
  it("the nav is a three-column grid from md: up, three of the five tracks from xl:, and one stack below md:", () => {
    render(<Footer />);
    const nav = screen.getByRole("navigation", { name: "nav.footer.nav_aria" });
    expect(nav.children).toHaveLength(3);
    expect(nav).toHaveClass("flex", "flex-col", "md:grid", "md:grid-cols-3", "xl:col-span-3");
    expect(nav.parentElement).toHaveClass("grid-cols-1", "xl:grid-cols-[1.3fr_1fr_1fr_1fr_1.3fr]");
  });

  // Sapir 26/12: the social links sit under the sentence, as up to v1.5.50,
  // not beside the logo.
  it("the brand block reads logo, sentence, social links, and is a wrapping row on a phone", () => {
    render(<Footer />);
    const logo = screen.getByRole("link", { name: "nav.footer.brand_aria" });
    const instagram = screen.getByRole("link", { name: "nav.footer.instagram_aria" });
    const sentence = screen.getByTestId("footer-brand-line");
    expect(logo.compareDocumentPosition(sentence)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(sentence.compareDocumentPosition(instagram)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(sentence.parentElement).toHaveClass("flex", "flex-wrap", "gap-y-2", "xl:block");
  });

  // VisualOrderGuard bans CSS reordering, so the HTML order is the visual order.
  it("the order is brand, link groups, newsletter", () => {
    render(<Footer />);
    expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
      "מהמקור",
      "nav.footer.group_discover_heading",
      "nav.footer.group_about_heading",
      "nav.footer.group_business_heading",
      "nav.footer.newsletter_heading",
    ]);
  });

  it.each([
    ["0 gated hubs", ALL_OFF, 5],
    ["1 gated hub", { ...ALL_OFF, events: true }, 6],
    ["every hub", ALL_ON, 9],
  ])("«גלו» with %s is not taller than its neighbours, so the row keeps its height", (_, supply, rows) => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true"); // the rescue link is behind a flag too
    const { container } = renderWith(supply);
    expect(linksIn(container, "discover")).toBe(rows);
    expect(Math.max(linksIn(container, "about"), linksIn(container, "business"))).toBeGreaterThanOrEqual(rows);
  });

  // MEH-3847's hold was an arbitrary height on a group; the links' own tap
  // height (min-h-touch, md:min-h-8) is not one.
  it.each([
    ["the server has no answer", NAV_SUPPLY_UNKNOWN],
    ["every hub is empty", ALL_OFF],
  ])("nothing in the nav holds empty height when %s", (_, supply) => {
    renderWith(supply);
    const nav = screen.getByRole("navigation", { name: "nav.footer.nav_aria" });
    expect(nav.outerHTML).toContain("md:min-h-8");
    expect(nav.outerHTML).not.toMatch(/min-h-\[/);
  });
});
