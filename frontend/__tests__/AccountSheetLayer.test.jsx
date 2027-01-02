/**
 * 04/12 (Sapir, staging screenshot): the phone account sheet was a dark green
 * panel on a light site, and the chat launcher floated over its last row.
 *
 * Renders the sheet and resolves the z token on the rendered panel and scrim
 * through the one Z_INDEX object (tailwind.config.js), so the comparison is
 * between the numbers that paint. jsdom has no cascade, so the surface check
 * reads the rendered class list — the token is the contract (DESIGN.md).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import tailwindConfig from "../tailwind.config.js";
import AccountSheet from "@/components/AccountSheet";

vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
}));
vi.mock("@/components/WaitingOrdersCount", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  Link: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/LanguageToggle", () => ({ LanguageNames: () => null,
  default: () => <button type="button">lang-toggle</button>,
}));

const Z = tailwindConfig.theme.extend.zIndex;
const zOf = (el) => {
  const name = [...el.classList].find((c) => c.startsWith("z-"))?.slice(2);
  if (!name || !(name in Z)) throw new Error(`no z token on <${el.tagName}>: ${el.className}`);
  return Number(Z[name]);
};

const user = { name: "ספיר שנפ", role: "producer", avatar_url: null };
const renderSheet = () =>
  render(<AccountSheet open onClose={vi.fn()} user={user} logout={vi.fn()} />);

describe("AccountSheet layer and surface", () => {
  it("panel and scrim paint above the header, where the assistant button is", () => {
    renderSheet();
    const panel = screen.getByRole("dialog");
    const scrim = panel.previousElementSibling;
    const header = Number(Z.header);
    expect(header).toBeGreaterThan(0); // control: the header token resolves
    expect(zOf(scrim)).toBeGreaterThan(header);
    expect(zOf(panel)).toBeGreaterThan(zOf(scrim));
  });

  // 23/12: with the cookie question unanswered, the banner covered «התנתקות».
  it("panel and scrim paint above the cookie banner", () => {
    renderSheet();
    const panel = screen.getByRole("dialog");
    const banner = Number(Z["cookie-banner"]);
    expect(banner).toBeGreaterThan(0); // control: the banner token resolves
    expect(Number(Z["account-scrim"])).toBeGreaterThan(banner);
    expect(zOf(panel)).toBeGreaterThan(banner);
    expect(Number(Z["product-sheet"])).toBeGreaterThan(banner); // it covered the order button there
  });

  it("panel is the site's light card, not the dark green surface", () => {
    renderSheet();
    const panel = screen.getByRole("dialog");
    expect(panel.classList.contains("bg-surface-card")).toBe(true);
    expect([...panel.classList].some((c) => c.startsWith("bg-green-9"))).toBe(false);
  });

  it("logout row carries the error ink alone, so text-text cannot override it", () => {
    renderSheet();
    const logout = screen.getByText("account.menu.logout").closest("button");
    expect(logout.classList.contains("text-error")).toBe(true);
    expect(logout.classList.contains("text-text")).toBe(false);
  });
});
