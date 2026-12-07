import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

// MEH-4380: the disclaimer's brand word follows the locale; the locked legal
// sentence (directory.disclaimer.body) is untouched.
let mockLocale = "he";
vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
  useLocale: () => mockLocale,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import DirectoryDisclaimer from "@/components/DirectoryDisclaimer";

describe("DirectoryDisclaimer brand word (MEH-4380)", () => {
  it("en: «Mehamakor», then the legal sentence", () => {
    mockLocale = "en";
    const { container } = render(<DirectoryDisclaimer />);
    expect(container.querySelector(".font-semibold")?.textContent).toBe("Mehamakor");
    expect(container.textContent).toContain("body");
  });

  it("he: «מהמקור»", () => {
    mockLocale = "he";
    const { container } = render(<DirectoryDisclaimer />);
    expect(container.querySelector(".font-semibold")?.textContent).toBe("מהמקור");
  });
});
