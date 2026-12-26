/**
 * MEH-4467 — after a link brings another page, the keyboard and the screen
 * reader start at its content, not on the header or footer link that was
 * pressed. Never on Back, and never away from a field or an open dialog.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import Link from "next/link";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
import Pressable from "@/components/ui/Pressable";
import NavigationProgress from "@/components/NavigationProgress";
import { navigationStarted, navigationSettled } from "@/lib/nav-progress";

const ui = () => (
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
    <NavigationProgress />
    <header>
      <Link href="/about">קישור בראש הדף</Link>
      <input aria-label="חיפוש" />
    </header>
    <main id="main-content" tabIndex={-1}>
      <Link href="/tab">לשונית</Link>
      <section id="faq" aria-label="שאלות" />
    </main>
    <div role="dialog" aria-label="חלון">
      <Pressable>כפתור בחלון</Pressable>
    </div>
  </NextIntlClientProvider>
);

/** @param {HTMLElement} from @param {"push" | "traverse"} type */
function moveFrom(from, type, rerender) {
  from.focus();
  act(() => navigationStarted("/about", type));
  pathname = "/about";
  rerender(ui());
}

beforeEach(() => {
  pathname = "/";
  window.history.replaceState(null, "", "/");
  navigationSettled();
});

describe("focus after a move to another page", () => {
  it("goes from the pressed header link to the page's content", () => {
    const { rerender } = render(ui());
    moveFrom(screen.getByRole("link", { name: "קישור בראש הדף" }), "push", rerender);
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("goes to the content when the pressed link left with its page", () => {
    const { rerender } = render(ui());
    moveFrom(document.body, "push", rerender);
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("goes to the content when the pressed link is in the hidden page she left", () => {
    const { rerender } = render(ui());
    const link = screen.getByRole("link", { name: "לשונית" });
    link.checkVisibility = () => false; // jsdom has no layout
    moveFrom(link, "push", rerender);
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("stays put on Back", () => {
    const { rerender } = render(ui());
    const link = screen.getByRole("link", { name: "קישור בראש הדף" });
    moveFrom(link, "traverse", rerender);
    expect(link).toHaveFocus();
  });

  it.each([
    ["the header search field", () => screen.getByRole("textbox")],
    ["a tab inside the page", () => screen.getByRole("link", { name: "לשונית" })],
    ["an open dialog", () => screen.getByRole("button", { name: "כפתור בחלון" })],
  ])("stays on %s", (_n, find) => {
    const { rerender } = render(ui());
    const from = find();
    moveFrom(from, "push", rerender);
    expect(from).toHaveFocus();
  });

  it.each([
    ["starts at the section a link points to", "/about#faq", () => screen.getByRole("region", { name: "שאלות" })],
    ["leaves the focus when that section is not there yet", "/about#later", () => screen.getByRole("link", { name: "קישור בראש הדף" })],
  ])("%s", (_n, url, expected) => {
    const { rerender } = render(ui());
    screen.getByRole("link", { name: "קישור בראש הדף" }).focus();
    act(() => navigationStarted(url, "push"));
    pathname = "/about";
    window.history.replaceState(null, "", url);
    rerender(ui());
    expect(expected()).toHaveFocus();
  });

  it("does not take the focus on the first load", () => {
    render(ui());
    expect(document.body).toHaveFocus();
  });
});
