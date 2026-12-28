/**
 * The phone's Back, for the tests of what covers the page (MEH-4467). jsdom
 * keeps a real session history, so back() runs popstate as a browser does.
 */
import { afterEach, expect, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import { resetBackClosesForTests } from "@/lib/use-back-closes";

const PAGE = "/he/some-page";
const original = window.matchMedia;

/** Answers min-width / max-width queries for a screen this wide; call before render. */
export function screenWidth(px) {
  window.matchMedia = vi.fn((query) => {
    const min = Number(/min-width:\s*(\d+)/.exec(query)?.[1] ?? 0);
    const max = Number(/max-width:\s*(\d+)/.exec(query)?.[1] ?? Infinity);
    return {
      matches: /width/.test(query) && px >= min && px <= max,
      media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    };
  });
}

/** Stand on a page that has another one behind it. */
export function standOnPage() {
  window.history.pushState(null, "", "/he/page-before");
  window.history.pushState(null, "", PAGE);
}

/** Back closes what `gone` looks for, and the visitor is still on the page. */
export async function expectBackCloses(isOpen) {
  expect(isOpen()).toBe(true);
  window.history.back();
  await waitFor(() => expect(isOpen()).toBe(false));
  expect(window.location.pathname).toBe(PAGE);
}

/** Back belongs to the page: it leaves, as with nothing open. */
export async function expectBackLeavesPage() {
  window.history.back();
  await waitFor(() => expect(window.location.pathname).toBe("/he/page-before"));
}

afterEach(() => {
  window.matchMedia = original;
  resetBackClosesForTests();
});
