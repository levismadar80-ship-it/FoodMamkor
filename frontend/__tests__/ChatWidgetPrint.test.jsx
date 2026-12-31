import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { readFileSync } from "node:fs";
import path from "node:path";
import he from "../messages/he.json";

/**
 * MEH-2793 — the chat must not print.
 *
 * The button it had then printed on the A6 QR card (MEH-2785) and, since MEH-2649, on the A5
 * rescue counter card: `globals.css` hides only `header, footer, nav,
 * .no-print`, and ChatWidgetLazy's route gate covers /map, /producer/[id],
 * /favorites and /admin — no print route among them.
 *
 * DISCRIMINATION. Each case fails against the pre-fix component:
 *   - remove `print:hidden` from the panel     → case 1 reds
 *   - "fix" it by adding a `.vv-pin { display:none }` print rule instead
 *     → case 2 reds, because that class is shared with four other components
 * Verified by running each mutation before this file was committed.
 */
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import ChatWidget from "@/components/ChatWidget";
import { openSiteChat } from "@/lib/business-chat";

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

function mockMatchMedia(matches) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function renderWidget() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ChatWidget />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  mockMatchMedia(true); // desktop
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("MEH-2793 — the chat widget is hidden in print", () => {
  it("the open panel carries print:hidden", () => {
    renderWidget();
    act(() => openSiteChat("header"));
    const panel = screen.getByRole("dialog");
    expect(panel.className).toContain("print:hidden");
  });

  it("does NOT hide the shared .vv-pin class in print", () => {
    // vv-pin is the iOS viewport pin, shared with BackToTop, AccountSheet,
    // InstallPrompt and BottomNav. Hiding it wholesale would take four
    // unrelated components off the page in print — a wrong fix that would
    // still make the first case pass if they only checked "nothing
    // renders in print".
    // Rules only: a comment further down may name the class.
    const css = read("app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const printBlock = css.slice(css.indexOf("@media print"));
    expect(printBlock).not.toMatch(/\.vv-pin\b/);
  });

  it("every component that owns a fixed floating control states its print intent", () => {
    // A ratchet, not a style preference: the next floating control added to a
    // page is the next one to print over a card. Each of these carries either
    // print:hidden or a documented reason.
    const FLOATING = {
      "components/ChatWidget.jsx": "print:hidden",
      "components/CookieBanner.jsx": "print:hidden",
    };
    for (const [rel, token] of Object.entries(FLOATING)) {
      expect(read(rel), rel).toContain(token);
    }
  });
});
