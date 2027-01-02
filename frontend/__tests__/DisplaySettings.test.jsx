// Language and appearance: in the settings when signed in, in the phone's
// account sheet for a guest, so nobody is left without them (MEH-4821).
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key, useLocale: () => "he", useMessages: () => ({}) }));
vi.mock("@/i18n/navigation", async () => ({
  usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: (await import("./helpers/plain-link")).PlainLink,
}));
vi.mock("@/lib/use-my-orders-nav-gate", () => ({ useMyOrdersNavGate: () => false }));

import AccountSheet from "@/components/AccountSheet";
import DisplaySettingsCard from "@/components/DisplaySettingsCard";

/** How many of each are drawn: the language, the appearance. */
const drawn = () => ["language-toggle", "theme-picker"].map((id) => screen.queryAllByTestId(id).length);

it("the settings have both", () => {
  render(<DisplaySettingsCard />);
  expect(drawn()).toEqual([1, 1]);
});
it("a guest's sheet has both, a signed-in one has neither", () => {
  const props = { open: true, onClose: () => {}, logout: () => {} };
  const { unmount } = render(<AccountSheet {...props} user={null} />);
  expect(drawn()).toEqual([1, 1]);
  unmount();
  render(<AccountSheet {...props} user={{ name: "דנה", role: "user" }} />);
  expect(drawn()).toEqual([0, 0]);
  expect(screen.getByRole("link", { name: "account.menu.settings" })).toHaveAttribute("href", "/settings");
});
