import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-2554: «כניסה לחשבון» in the footer utility row is a guest link — a
// signed-in reader was shown it too. Same mock set as FooterNavGroups.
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
let mockUser = null;
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: mockUser }), useOptionalAuth: () => ({ user: mockUser }) }));
vi.mock("@/lib/api", () => ({
  default: { post: vi.fn(), get: vi.fn(() => new Promise(() => {})) },
}));
vi.mock("@/lib/errors", () => ({ detailToMessage: (e) => String(e) }));
vi.mock("@/lib/constants", () => ({ brandNameFor: () => "מהמקור" }));

import Footer from "@/components/Footer";

const utilityHrefs = () =>
  Array.from(screen.getByTestId("footer-utility-links").querySelectorAll("a[href]")).map((a) =>
    a.getAttribute("href"),
  );

afterEach(() => {
  mockUser = null;
});

// MEH-4821: every other public form fills in the signed-in visitor's address.
describe("Footer newsletter — the address of who is signed in", () => {
  const field = () => screen.getByRole("textbox");

  it("a guest gets an empty field", () => {
    render(<Footer />);
    expect(field()).toHaveValue("");
  });

  it("a signed-in reader finds her address there, and it leaves with her", () => {
    mockUser = { id: "u1", email: "noa@example.com" };
    const { rerender } = render(<Footer />);
    expect(field()).toHaveValue("noa@example.com");
    mockUser = null;
    rerender(<Footer />);
    expect(field()).toHaveValue("");
  });
});

describe("Footer utility row — login link is guest-only (MEH-2554)", () => {
  it("shows /login to a guest", () => {
    render(<Footer />);
    expect(utilityHrefs()).toContain("/login");
  });

  it("hides /login from a signed-in reader and keeps the other utility links", () => {
    mockUser = { id: 1, role: "consumer" };
    render(<Footer />);
    const hrefs = utilityHrefs();
    expect(hrefs).not.toContain("/login");
    // /recommend left this row for the «עלינו» column (Sapir 13/11); /contact
    // is the one contact form since MEH-2832. Kept as an exact
    // toEqual rather than relaxed to toContain: this assertion's job is to
    // notice a changed utility row, and a subset check would stop doing it.
    expect(hrefs).toEqual([
      "/terms",
      "/help/cancel",
      "/privacy",
      "/accessibility",
      "/help",
      "/contact",
    ]);
  });
});

describe("Footer utility row — language switch for every visitor (Sapir 04/12)", () => {
  for (const who of ["guest", "signed-in"]) {
    it(`${who}: exactly one text-variant language switch in the utility row`, () => {
      mockUser = who === "guest" ? null : { id: 1, name: "ס" };
      render(<Footer />);
      const row = screen.getByTestId("footer-utility-links");
      const toggles = row.querySelectorAll('[data-testid="language-toggle"]');
      expect(toggles).toHaveLength(1);
      expect(toggles[0]).toHaveAttribute("data-variant", "text");
    });
  }
});
