import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-2998: the © year in both footers is the ISRAEL calendar year.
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
import Footer from "@/components/Footer";
import DashboardFooter from "@/components/DashboardFooter";

// 31.12.2026 22:30 UTC = 1.1.2027 00:30 in Israel (UTC+2 in winter).
// The server renders in UTC, so `new Date().getFullYear()` there says 2026
// while every Israeli reader is already in 2027 — this instant is the window
// where the old code and the Israel year disagree, which is what makes the
// case discriminate.
const NEW_YEAR_NIGHT_ISRAEL = new Date("2026-12-31T22:30:00Z");

// Footer + DashboardFooter both print «© <year> footer.copyright».
function copyrightYears() {
  return screen
    .getAllByText(/©/)
    .map((el) => el.textContent.match(/©\s*(\d{4})/)?.[1])
    .filter(Boolean);
}

describe("© year follows the Israel calendar (MEH-2998)", () => {
  beforeEach(() => {
    mockPathname = "/";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NEW_YEAR_NIGHT_ISRAEL);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // The old code read the RUNNER's zone. CI runs in UTC, where this instant is
  // still 2026, so there the cases below fail on the old code (shown in the PR).
  // On a machine set to Israel time no instant can tell the old code apart, so
  // there the cases below are only a sanity check.
  // The precondition runs on every machine (it used to skip on an Israel-zone
  // runner): the
  // instant must sit in the window where the UTC year (what a server renders
  // with) and the Israel year disagree, whatever zone this runner is in.
  it("precondition — at this instant UTC still says 2026 and Israel says 2027", () => {
    expect(NEW_YEAR_NIGHT_ISRAEL.getUTCFullYear()).toBe(2026);
    const israelYear = new Intl.DateTimeFormat("en", {
      timeZone: "Asia/Jerusalem",
      year: "numeric",
    }).format(NEW_YEAR_NIGHT_ISRAEL);
    expect(israelYear).toBe("2027");
  });

  it("consumer Footer shows 2027 at 00:30 on 1 Jan in Israel (22:30 UTC on 31 Dec)", () => {
    render(<Footer />);
    expect(copyrightYears()).toEqual(["2027"]);
  });

  it("DashboardFooter shows 2027 at the same instant", () => {
    mockPathname = "/producer/dashboard";
    render(<DashboardFooter />);
    expect(copyrightYears()).toEqual(["2027"]);
  });

  // Sanity only — the old code passes this one too.
  it("an ordinary mid-year day still shows that year", () => {
    vi.setSystemTime(new Date("2027-06-15T09:00:00Z"));
    render(<Footer />);
    expect(copyrightYears()).toEqual(["2027"]);
  });
});
