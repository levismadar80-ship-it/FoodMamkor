import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import LanguageToggle, { LanguageNames } from "@/components/LanguageToggle";

// LanguageToggle reads next-intl (useLocale/useTranslations) + the next-intl
// -aware router/pathname from "@/i18n/navigation". Mock both — this suite
// exercises the RENDER contract (MEH-1279 variant="bare"), not the locale
// flip (onToggle is unchanged and covered by e2e/flows/14-language-toggle).
let mockLocale = "he";
vi.mock("next-intl", () => ({
  useLocale: () => mockLocale,
  useTranslations: () => (key) => key,
}));

vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>, 
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/",
}));

// Render the Globe as an inspectable stub so we can assert the size prop
// (20 in both variants since MEH-3089 — 19 was off the icon scale) without reaching into Phosphor's SVG internals.
vi.mock("@phosphor-icons/react", () => ({
  Globe: ({ size }) => <span data-testid="globe" data-size={size} />,
}));

describe("LanguageToggle", () => {
  it("default variant: 36px circle chip, Globe size 20, no children", () => {
    render(<LanguageToggle />);
    const btn = screen.getByTestId("language-toggle");
    expect(btn.className).toContain("w-9");
    expect(btn.className).toContain("h-9");
    expect(btn.className).toContain("rounded-full");
    expect(screen.getByTestId("globe")).toHaveAttribute("data-size", "20");
    expect(btn).toHaveAttribute("aria-label");
  });

  it('MEH-1279 variant="bare": no circle chip, Globe size 20 (MEH-3089 scale)', () => {
    render(<LanguageToggle variant="bare" />);
    const btn = screen.getByTestId("language-toggle");
    expect(btn.className).not.toContain("w-9");
    expect(btn.className).not.toContain("h-9");
    expect(btn.className).not.toContain("rounded-full");
    expect(screen.getByTestId("globe")).toHaveAttribute("data-size", "20");
  });

  it('variant="bare": caller className is applied and children render after the Globe', () => {
    render(
      <LanguageToggle variant="bare" className="row-layout-cls">
        <span data-testid="label">עב / EN</span>
      </LanguageToggle>,
    );
    const btn = screen.getByTestId("language-toggle");
    expect(btn.className).toContain("row-layout-cls");
    const globe = screen.getByTestId("globe");
    const label = screen.getByTestId("label");
    expect(btn).toContainElement(label);
    // Globe leads, the affordance label follows.
    expect(globe.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a menu row is named by the words it shows (WCAG 2.5.3)", () => {
    render(<LanguageToggle variant="bare"><LanguageNames /></LanguageToggle>);
    expect(screen.getByRole("button", { name: "עברית / English" })).toBe(screen.getByTestId("language-toggle"));
  });

  it('variant="text" on /he: the word English, in English, and no Globe', () => {
    mockLocale = "he";
    render(<LanguageToggle variant="text" />);
    const btn = screen.getByTestId("language-toggle");
    expect(btn).toHaveTextContent("English");
    expect(screen.getByText("English")).toHaveAttribute("lang", "en");
    expect(screen.queryByTestId("globe")).toBeNull();
    expect(btn.className).not.toContain("rounded-full");
    // WCAG 2.5.3: the visible word IS the accessible name.
    expect(btn).not.toHaveAttribute("aria-label");
    expect(screen.getByRole("button", { name: "English" })).toBe(btn);
  });

  it('variant="text" on /en: the word עברית, in Hebrew', () => {
    mockLocale = "en";
    render(<LanguageToggle variant="text" />);
    expect(screen.getByTestId("language-toggle")).toHaveTextContent("עברית");
    expect(screen.getByText("עברית")).toHaveAttribute("lang", "he");
    expect(screen.queryByTestId("globe")).toBeNull();
    mockLocale = "he";
  });
});

describe("the phone sheet's small button (MEH-4821)", () => {
  it("shows the globe over the name of the language it leads to, and is named by it", () => {
    render(<LanguageToggle variant="tile" className="tile" />);
    const btn = screen.getByRole("button", { name: "English" });
    expect(screen.getByTestId("globe")).toBeInTheDocument();
    expect(btn.className).toBe("tile");
  });
});
