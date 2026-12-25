import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-4815: a business accepts the business terms when it joins, so the
// sign-up consent must link to them, next to the terms of use.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
  useRouter: () => ({ push: () => {}, prefetch: () => {} }),
  usePathname: () => "/register/producer",
}));
vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
  useLocale: () => "he",
}));

import ConsentSubmit from "@/app/[locale]/register/producer/steps/ConsentSubmit";

describe("sign-up consent links the business terms (MEH-4815)", () => {
  it("the terms consent links /terms and /terms/business", () => {
    const t = Object.assign((key) => key, { rich: (key) => key });
    render(
      <ConsentSubmit
        t={t}
        agreedToTerms={false}
        declarationConfirmed={false}
        farmerConfirmed={false}
        farmerDeclarationRequired={false}
        loading={false}
        setAgreedToTerms={() => {}}
        setDeclarationConfirmed={() => {}}
        setFarmerConfirmed={() => {}}
        setError={() => {}}
        setStep={() => {}}
        handleSubmit={() => {}}
        onBack={() => {}}
        runRequiredGate={() => true}
      />,
    );
    const link = screen.getByText("auth.register.producer.terms.btos_link").closest("a");
    expect(link.getAttribute("href")).toBe("/terms/business");
    const tos = screen.getByText("auth.register.producer.terms.tos_link").closest("a");
    expect(tos.getAttribute("href")).toBe("/terms");
  });
});
