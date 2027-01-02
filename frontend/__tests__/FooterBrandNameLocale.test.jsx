import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

// MEH-4380: the footer brand column names the site in the page's language —
// «Mehamakor» on /en, «מהמקור» on /he. Same mock set as FooterLoginLink.
let mockLocale = "he";
vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
  useLocale: () => mockLocale,
}));
vi.mock("@/components/LanguageToggle", () => ({ default: () => <span /> }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("next/image", () => ({
  default: (props) => <img alt={props.alt ?? ""} {...props} />,
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));
vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  ...(await importOriginal()),
  InstagramLogo: () => <span />,
  FacebookLogo: () => <span />,
  TiktokLogo: () => <span />,
  YoutubeLogo: () => <span />,
  CaretDown: () => <span />,
  ArrowRight: () => <span />,
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }), useOptionalAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })), post: vi.fn() } }));

import Footer from "@/components/Footer";

function brandTexts(container) {
  const h2 = container.querySelector("footer h2.sr-only, h2.sr-only");
  const span = container.querySelector("a[aria-label='nav.footer.brand_aria'] span");
  return [h2?.textContent, span?.textContent];
}

describe("Footer brand name follows the locale (MEH-4380)", () => {
  beforeEach(() => { mockLocale = "he"; });

  it("en: «Mehamakor» in the column heading and beside the mark", () => {
    mockLocale = "en";
    const { container } = render(<Footer year={2026} />);
    expect(brandTexts(container)).toEqual(["Mehamakor", "Mehamakor"]);
  });

  it("he: «מהמקור» in both places", () => {
    const { container } = render(<Footer year={2026} />);
    expect(brandTexts(container)).toEqual(["מהמקור", "מהמקור"]);
  });
});
