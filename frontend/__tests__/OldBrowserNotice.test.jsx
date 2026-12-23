/**
 * A phone that cannot read our bundles must be told so (iPhone, iOS 15.4,
 * checked 23/12/2026: buttons and the map were dead with no message).
 *
 * The gate is two inline scripts. Each runs here as the browser runs it: a
 * script that does not parse is skipped whole, and the others still run.
 */
import { Script } from "node:vm";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { OLD_BROWSER_CLEAR_SCRIPT, OLD_BROWSER_MARK_SCRIPT } from "@/lib/old-browser-gate-inline";
import OldBrowserNotice from "@/components/OldBrowserNotice";

const html = document.documentElement;

/** Load the page's two inline scripts; one that does not parse is dropped. */
function loadPage(scripts) {
  for (const code of scripts) {
    let run;
    try {
      run = new Script(code);
    } catch {
      continue;
    }
    run.runInThisContext();
  }
}

/** What an old browser sees: syntax it has no grammar for. */
const unreadable = (code, syntax) => {
  expect(code).toContain(syntax);
  return code.replace(syntax, "@@");
};

beforeEach(() => html.removeAttribute("data-old-browser"));

describe("the old-browser gate", () => {
  it("leaves no flag in a browser that reads our bundles", () => {
    loadPage([OLD_BROWSER_MARK_SCRIPT, OLD_BROWSER_CLEAR_SCRIPT]);
    expect(html.hasAttribute("data-old-browser")).toBe(false);
  });

  it.each([
    ["a class static block", "static{"],
    ["a regex lookbehind", "/(?<=a)b/"],
  ])("keeps the flag in a browser that cannot read %s", (_name, syntax) => {
    loadPage([OLD_BROWSER_MARK_SCRIPT, unreadable(OLD_BROWSER_CLEAR_SCRIPT, syntax)]);
    expect(html.hasAttribute("data-old-browser")).toBe(true);
  });

  it("the notice is plain text with nothing to press", () => {
    const { container } = render(<OldBrowserNotice title="כותרת" body="הסבר" />);
    expect(screen.getByText("כותרת")).toBeTruthy();
    expect(screen.getByText("הסבר")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    // Every page carries this text, so search engines are told to skip it.
    expect(container.firstChild.hasAttribute("data-nosnippet")).toBe(true);
  });
});
