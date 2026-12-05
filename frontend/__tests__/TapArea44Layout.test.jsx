/**
 * MEH-3827 — the footer utility row, the admin phone nav and the admin
 * desktop sidebar (the controls of this card that are not `.tap-area` hosts;
 * those are in TapArea44.test.jsx).
 *
 * jsdom has no layout, so the reach cases check the rendered elements carry
 * the 44px tokens. The contrast case computes the WCAG ratio of every
 * text colour rendered in the sidebar against its light panel and hover fill
 * (MEH-4318; was translucent text on `primary-dark`), from the repo's own
 * colour tokens, so a new faint class fails by number.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import tokens from "../tailwind.tokens.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn(() => new Promise(() => {})), post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
const authState = vi.hoisted(() => ({ user: null }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: authState.user, loading: false, logout: vi.fn() }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>,
  usePathname: () => "/admin/reviews",
  useRouter: () => ({ prefetch: () => {}, push: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...p }) => <a href={typeof href === "string" ? href : "#"} {...p}>{children}</a>,
}));
vi.mock("next/image", () => ({ default: (props) => <img alt={props.alt ?? ""} {...props} /> }));
vi.mock("next-intl", () => ({
  useTranslations: (scope) => (key) => (scope ? `${scope}.${key}` : key),
  useLocale: () => "he",
}));
vi.mock("@/lib/errors", () => ({ detailToMessage: (e) => String(e) }));

import Footer from "@/components/Footer";
import AdminLayout from "@/app/[locale]/admin/AdminLayoutClient";

const COLORS = tokens.theme.extend.colors;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (c) => {
  const a = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
};
const ratio = (fg, alpha, bg) => {
  const mixed = fg.map((v, i) => v * alpha + bg[i] * (1 - alpha));
  const [x, y] = [lum(mixed), lum(bg)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const AA = 4.5;

describe("footer utility links reach 44×44", () => {
  it("every link and the cookie button in the utility row carries min-h-touch and min-w-touch", () => {
    render(<Footer />);
    const row = screen.getByTestId("footer-utility-links");
    const controls = [...row.querySelectorAll("a[href], button")];
    expect(controls.length).toBeGreaterThanOrEqual(4);
    for (const el of controls) {
      expect(el.classList.contains("min-h-touch"), el.textContent).toBe(true);
      expect(el.classList.contains("min-w-touch"), el.textContent).toBe(true);
    }
  });
});

describe("admin layout", () => {
  const renderAdmin = () => {
    authState.user = { id: "a1", role: "admin", name: "ספיר" };
    return render(<AdminLayout><div /></AdminLayout>);
  };

  it("every phone-strip nav link is at least 44px tall (was 28px)", async () => {
    // MEH-3818: the strip shows its tabs once the counts have answered, so
    // this case lets /admin/dashboard answer instead of holding it open.
    apiMock.get.mockImplementationOnce(() => Promise.resolve({ data: { stats: {} } }));
    const { container } = renderAdmin();
    const strip = container.querySelector("div.md\\:hidden.sticky nav");
    await waitFor(() => expect(strip.querySelectorAll("a[href]").length).toBeGreaterThan(0));
    const links = [...strip.querySelectorAll("a[href]")];
    expect(links.length).toBeGreaterThan(3);
    for (const a of links) expect(a.classList.contains("min-h-touch"), a.textContent).toBe(true);
  });

  // MEH-4318: the phone strip is light, the same as the owner dashboard's nav.
  it("the phone strip is light: bg-background with a bottom border, no white text off the active tab", async () => {
    apiMock.get.mockImplementationOnce(() => Promise.resolve({ data: { stats: {} } }));
    const { container } = renderAdmin();
    const strip = container.querySelector("div.md\\:hidden.sticky nav");
    await waitFor(() => expect(strip.querySelectorAll("a[href]").length).toBeGreaterThan(3));
    expect(strip.parentElement.className).toMatch(/(^|\s)bg-background(\s|$)/);
    expect(strip.parentElement.className).toMatch(/(^|\s)border-b(\s|$)/);
    for (const a of strip.querySelectorAll("a[href]:not([aria-current])")) {
      expect(a.className, a.textContent).toMatch(/(^|\s)text-fg-muted(\s|$)/);
      expect(a.className, a.textContent).not.toMatch(/text-(white|green-50)/);
    }
  });

  // MEH-4318: the sidebar is light now (bg-surface-card, was primary-dark).
  // Every text colour on it is measured against both the panel and the hover
  // fill (bg-background), from the repo's own tokens; the active row keeps
  // white on bg-primary.
  it("the desktop sidebar is light and every text colour on it is at least 4.5:1", () => {
    const { container } = renderAdmin();
    const aside = container.querySelector("aside");
    expect(aside.className).toMatch(/(^|\s)bg-surface-card(\s|$)/);
    expect(aside.className).not.toMatch(/bg-primary-dark/);
    const found = [];
    for (const el of [aside, ...aside.querySelectorAll("*")]) {
      const cls = typeof el.className === "string" ? el.className : "";
      if (/(^|\s)bg-primary(\s|$)/.test(cls)) continue; // active row: white on primary
      expect(cls, "white or green-50 text left on the light sidebar").not.toMatch(/(^|\s)([a-z-]+:)?text-(white|green-50)(\/|\s|$)/);
      for (const m of cls.matchAll(/(?:^|\s)(?:hover:)?text-(text|fg-muted|primary)(?=\s|$)/g)) {
        for (const bgName of ["surface-card", "background"]) {
          found.push([`${m[0].trim()} on ${bgName}`, ratio(hex(COLORS[m[1]]), 1, hex(COLORS[bgName]))]);
        }
      }
    }
    expect(found.length, "no text colour found in the sidebar").toBeGreaterThan(4);
    for (const [cls, r] of found) expect(r, `${cls} = ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(AA);
  });
});
