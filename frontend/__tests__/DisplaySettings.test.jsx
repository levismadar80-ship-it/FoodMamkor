// Language and appearance: in the settings when signed in, in the phone's
// account sheet for a guest, so nobody is left without them (MEH-4821).
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key, useLocale: () => "he", useMessages: () => ({}) }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ children, href, prefetch: _p, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/use-my-orders-nav-gate", () => ({ useMyOrdersNavGate: () => false }));

import AccountSheet from "@/components/AccountSheet";
import DisplaySettingsCard from "@/components/DisplaySettingsCard";

const both = (n) => {
  expect(screen.queryAllByTestId("language-toggle")).toHaveLength(n);
  expect(screen.queryAllByTestId("theme-picker")).toHaveLength(n);
};

it("the settings have both", () => { render(<DisplaySettingsCard />); both(1); });
it("a guest's sheet has both, a signed-in one has neither", () => {
  const props = { open: true, onClose: () => {}, logout: () => {} };
  const guest = render(<AccountSheet {...props} user={null} />);
  both(1);
  guest.unmount();
  render(<AccountSheet {...props} user={{ name: "דנה", role: "user" }} />);
  both(0);
  expect(screen.getByRole("link", { name: "account.menu.settings" })).toHaveAttribute("href", "/settings");
});
