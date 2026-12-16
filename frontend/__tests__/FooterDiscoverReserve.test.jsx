import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-3847: the «גלו» list reserves its height from the first paint, for the
// gates the server did not answer «no» (all seven rows when it had no answer).
// "גלו" (readers) and "לבתי עסק" (producers) — each with a real <h3> heading.
// Return each translation key verbatim so we can assert on the group-heading
// keys and locate links by href.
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

import Footer, { discoverReserve } from "@/components/Footer";
import { NavSupplyProvider } from "@/lib/nav-supply-context";

// MEH-3847: «גלו» gets its data-gated links (חוויות, …) only after a count
// read answers, and each one pushed the footer down at 1280 (CLS on
// /recommend, MEH-3809 load guard). The list now reserves the height of all
// seven rows from the first render. The read above never settles, so this is
// the first-paint state: the gated links are absent and the reserve is what
// keeps the column's height.
describe("Footer «גלו» height reserve (MEH-3847)", () => {
  it("reserves the full column height on «גלו» while the gated links are still unknown", () => {
    const { container } = render(<Footer />);
    const discover = container.querySelector("#footer-group-discover");
    expect(discover).not.toBeNull();
    expect(discover.className).toContain("md:min-h-[13.5rem]");
  });

  it("reserves nothing on the other groups, whose links never arrive late", () => {
    const { container } = render(<Footer />);
    // MEH-3080: the id sits on the element each heading button controls (the
    // group's links, plus the business group's intro line).
    const others = [...container.querySelectorAll("[id^='footer-group-']")].filter(
      (el) => el.id !== "footer-group-discover",
    );
    expect(others.length).toBeGreaterThan(0);
    for (const el of others) expect(el.className).not.toContain("min-h-");
  });
});

// MEH-3847 follow-up (Sapir 13/12, screenshot): with the server's answer in the
// first frame (MEH-4060), a hub the server answered «no» never adds a row, so
// holding its row left an empty band under «גלו» on every page.
describe("Footer «גלו» holds rows only for gates the server did not rule out", () => {
  const renderWith = (supply) =>
    render(
      <NavSupplyProvider supply={supply}>
        <Footer />
      </NavSupplyProvider>,
    );

  it("holds nothing when the server answered «no» for all four hubs", () => {
    const { container } = renderWith({ events: false, experiences: false, groupBuys: false, rescue: false });
    const discover = container.querySelector("#footer-group-discover");
    expect(discover.className).not.toContain("min-h-");
  });

  it("holds exactly the rows it draws when only events are on (Sapir's 13/12 footer)", () => {
    const { container } = renderWith({ events: true, experiences: false, groupBuys: false, rescue: false });
    const discover = container.querySelector("#footer-group-discover");
    // 3 fixed links + events = 4 rows drawn, 4 rows held (7.5rem), not 7.
    expect(discover.querySelectorAll("li")).toHaveLength(4);
    expect(discover.className).toContain("md:min-h-[7.5rem]");
    expect(discover.className).not.toContain("md:min-h-[13.5rem]");
  });

  it("keeps the full hold for hubs the server could not answer", () => {
    expect(discoverReserve({ events: null, experiences: null, groupBuys: null, rescue: null })).toBe("md:min-h-[13.5rem]");
    expect(discoverReserve({ events: true, experiences: null, groupBuys: false, rescue: false })).toBe("md:min-h-[9.5rem]");
  });
});
