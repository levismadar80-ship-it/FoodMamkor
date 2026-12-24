/**
 * MEH-2233 — the cookie banner and the /login form are in the server HTML, so
 * they paint with the page instead of after hydration (they were the LCP at
 * 6.4s on /map and 5.5s on /login, staging 20/11, Pixel 5 slow 4G + CPU x4).
 * A visitor who already answered the banner, or who holds a stored session,
 * must still not see them before React decides: an inline script flags <html>
 * from localStorage and app/globals.css hides the pre-mount copies.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";
import { render, screen, cleanup } from "@testing-library/react";
import { PREHYDRATION_FLAGS_SCRIPT } from "@/lib/prehydration-flags-inline";
import { THEME_KEY, THEME_CHOICES, THEME_ATTRIBUTE_VALUES } from "@/lib/theme-choice";
import { NEAR_ME_KEY, NEAR_ME_MAX_AGE_MS } from "@/lib/home-near-me";
import CookieBanner from "@/components/CookieBanner";
import LoginClient from "@/app/[locale]/login/LoginClient";

const auth = { user: null, loading: true };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("email=a%40b.co"),
}));
vi.mock("next-intl", () => {
  const t = (key) => key;
  t.rich = (key) => key;
  return { useTranslations: () => t };
});
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ ...auth, login: vi.fn() }),
}));
vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "", NEXT_PUBLIC_APPLE_CLIENT_ID: "" } }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
}));
vi.mock("next/link", () => ({ default: ({ children, href, ...rest }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/AppleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/ButtonSpinner", () => ({ default: () => null }));

globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };

const runScript = () => new Function(PREHYDRATION_FLAGS_SCRIPT)();
const html = document.documentElement;

beforeEach(() => {
  localStorage.clear();
  html.removeAttribute("data-cookie-answered");
  html.removeAttribute("data-has-token");
  html.removeAttribute("data-from-map");
  html.removeAttribute("data-theme");
  html.removeAttribute("data-saved-city");
  html.style.removeProperty("--saved-city");
  auth.user = null;
  auth.loading = true;
});

describe("the inline flags script", () => {
  // MEH-3856: the business page's «חזרה למפה» row reads this flag before paint.
  it("flags ?from=map, and nothing for another referrer or none (control)", () => {
    const at = (search) => {
      html.removeAttribute("data-from-map");
      window.history.replaceState(null, "", `/ruach-hasadeh${search}`);
      runScript();
      return html.hasAttribute("data-from-map");
    };
    try {
      expect(at("?from=map")).toBe(true);
      expect(at("?x=1&from=map")).toBe(true);
      expect(at("")).toBe(false);
      expect(at("?from=list")).toBe(false);
      expect(at("?from=mapx")).toBe(false);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  // MEH-3080: home's search bar offers the earlier city from the first paint.
  it("publishes the saved city as a CSS string; none without one, or when the URL names a city", () => {
    runScript();
    expect(html.hasAttribute("data-saved-city")).toBe(false);
    localStorage.setItem("user_city", 'קריית "א"');
    window.history.replaceState(null, "", "/?city=x");
    try {
      runScript();
      expect(html.hasAttribute("data-saved-city")).toBe(false);
    } finally {
      window.history.replaceState(null, "", "/");
    }
    runScript();
    expect(html.hasAttribute("data-saved-city")).toBe(true);
    expect(html.style.getPropertyValue("--saved-city")).toBe(JSON.stringify('קריית "א"'));
  });

  // MEH-4467: the stored name is Hebrew; the English one comes with React.
  it("does not publish the saved city on /en", () => {
    localStorage.setItem("user_city", "חיפה");
    const at = (path) => {
      html.removeAttribute("data-saved-city");
      window.history.replaceState(null, "", path);
      runScript();
      return html.hasAttribute("data-saved-city");
    };
    try {
      expect(at("/en")).toBe(false);
      expect(at("/en/producers")).toBe(false);
      expect(at("/producers"), "control").toBe(true);
      expect(at("/enav"), "control: a business address that starts with en").toBe(true);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("does not offer the city while home will restore «קרוב אליי»", () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 11, 23, 8));
    localStorage.setItem("user_city", "חיפה");
    localStorage.setItem("user_location", '{"lat":32,"lng":35}');
    localStorage.setItem(NEAR_ME_KEY, String(Date.now()));
    runScript();
    expect(html.hasAttribute("data-saved-city")).toBe(false);
    // Only home restores it: every other list offers the city as usual.
    window.history.replaceState(null, "", "/producers");
    runScript();
    window.history.replaceState(null, "", "/");
    expect(html.hasAttribute("data-saved-city")).toBe(true);
    html.removeAttribute("data-saved-city");
    localStorage.setItem(NEAR_ME_KEY, String(Date.now() - NEAR_ME_MAX_AGE_MS - 1000));
    runScript();
    expect(html.hasAttribute("data-saved-city")).toBe(true);
    vi.restoreAllMocks();
  });

  it("flags an answered banner (either answer) and a stored token", () => {
    localStorage.setItem("cookieConsent", "essential");
    localStorage.setItem("token", "x");
    runScript();
    expect(html.hasAttribute("data-cookie-answered")).toBe(true);
    expect(html.hasAttribute("data-has-token")).toBe(true);
  });

  it("flags nothing for a first visit or an unknown consent value", () => {
    localStorage.setItem("cookieConsent", "maybe");
    runScript();
    expect(html.hasAttribute("data-cookie-answered")).toBe(false);
    expect(html.hasAttribute("data-has-token")).toBe(false);
  });

  // MEH-4353: the chosen colour theme is on <html> before the first paint.
  it.each(THEME_CHOICES)("theme choice %s: data-theme only for dark and system", (choice) => {
    localStorage.setItem(THEME_KEY, choice);
    runScript();
    expect(html.getAttribute("data-theme")).toBe(
      THEME_ATTRIBUTE_VALUES.includes(choice) ? choice : null,
    );
  });

  it("no theme stored, or an unknown value: no data-theme (light, the default)", () => {
    runScript();
    expect(html.hasAttribute("data-theme")).toBe(false);
    localStorage.setItem(THEME_KEY, "<b>");
    runScript();
    expect(html.hasAttribute("data-theme")).toBe(false);
  });

  it("reads the same keys the app writes", () => {
    const consent = fs.readFileSync(path.resolve(__dirname, "../lib/cookie-consent.js"), "utf8");
    expect(consent).toContain('COOKIE_CONSENT_KEY = "cookieConsent"');
    expect(consent).toContain('new Set(["all", "essential"])');
    const authCtx = fs.readFileSync(path.resolve(__dirname, "../lib/auth-context.js"), "utf8");
    expect(authCtx).toContain('localStorage.getItem("token")');
    const city = fs.readFileSync(path.resolve(__dirname, "../lib/use-user-city.js"), "utf8");
    expect(city).toContain('STORAGE_KEY = "user_city"');
  });

  it("stops a native submit of a form marked data-no-native-submit, and only that form", () => {
    runScript();
    const guarded = document.createElement("form");
    guarded.setAttribute("data-no-native-submit", "");
    const plain = document.createElement("form");
    document.body.append(guarded, plain);
    const fire = (f) => {
      const e = new Event("submit", { bubbles: true, cancelable: true });
      f.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(fire(guarded)).toBe(true);
    expect(fire(plain)).toBe(false);
    guarded.remove();
    plain.remove();
  });

  it("answering the banner flags <html> at once (a remount stays hidden)", async () => {
    const { setCookieConsent } = await import("@/lib/cookie-consent");
    setCookieConsent("essential");
    expect(html.hasAttribute("data-cookie-answered")).toBe(true);
  });

  it("the CSS hides only the pre-mount copies", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    expect(css).toMatch(/html\[data-cookie-answered\] \.cookie-banner\[data-prehydration\]\s*\{\s*display: none;/);
    expect(css).toMatch(/html\[data-has-token\] \[data-auth-pending\]\s*\{\s*visibility: hidden;/);
    expect(css).toMatch(/html\[data-has-token\] \[data-auth-pending\] \[data-auth-pending-note\]\s*\{\s*display: block;\s*visibility: visible;/);
    expect(css).toMatch(/\n\[data-prehydration\]\s*\{\s*pointer-events: none;/);
  });
});

describe("cookie banner", () => {
  it("is in the server HTML, marked pre-mount", () => {
    const out = renderToString(<CookieBanner />);
    expect(out).toContain('data-testid="cookie-banner"');
    expect(out).toContain("data-prehydration");
  });

  it("after mount: gone for an answered visitor, shown (unmarked) for a first visit", () => {
    localStorage.setItem("cookieConsent", "all");
    render(<CookieBanner />);
    expect(screen.queryByTestId("cookie-banner")).toBeNull();
    cleanup();
    localStorage.clear();
    render(<CookieBanner />);
    expect(screen.getByTestId("cookie-banner").hasAttribute("data-prehydration")).toBe(false);
  });
});

describe("/login", () => {
  it("the server HTML holds the form while auth is resolving, marked pending and pre-mount", () => {
    const out = renderToString(<LoginClient />);
    expect(out).toContain('data-testid="login-email"');
    expect(out).toContain("data-auth-pending");
    expect(out).toContain("data-auth-pending-note");
    expect(out).toContain("data-prehydration");
    // MEH-1522: one <form> tag carrying both, in any order (React 19 writes
    // `method` after the other attributes).
    const formTag = out.match(/<form[^>]*>/)?.[0] ?? "";
    expect(formTag).toContain('method="post"');
    expect(formTag).toContain("data-no-native-submit");
  });

  it("after mount the login page takes taps (no pre-mount marker)", () => {
    const { container } = render(<LoginClient />);
    expect(container.querySelector("[data-prehydration]")).toBeNull();
  });

  it("once auth has decided for a guest, the form is unmarked and ?email= is prefilled", () => {
    auth.loading = false;
    const { container } = render(<LoginClient />);
    expect(container.querySelector("[data-auth-pending]")).toBeNull();
    expect(screen.getByTestId("login-email").value).toBe("a@b.co");
  });

  it("a signed-in visitor never gets the form", () => {
    auth.loading = false;
    auth.user = { id: "u1" };
    render(<LoginClient />);
    expect(screen.queryByTestId("login-email")).toBeNull();
  });
});
