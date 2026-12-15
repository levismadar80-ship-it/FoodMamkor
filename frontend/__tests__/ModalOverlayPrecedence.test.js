import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (file) => readFileSync(new URL(file, import.meta.url), "utf8");

describe("discovery dialogs take precedence over optional floating help", () => {
  it("uses one modal ownership rule for launcher and open chat, not per-sheet z-index", () => {
    const chat = source("../components/ChatWidget.jsx");
    const css = source("../app/globals.css");
    expect(chat).toMatch(/data-testid="chat-launcher"\s+data-yield-to-modal/);
    expect(chat).toMatch(/aria-modal="false"\s+data-yield-to-modal/);
    // CSS that jsdom cannot apply (`:has`), so the rule is read as text. The
    // selector may span lines (it skips modals inside a hidden Activity page).
    expect(css).toMatch(/body:has\(\[aria-modal="true"\][^{]*\[data-yield-to-modal\]\s*\{\s*display: none !important;/);
    expect(source("../components/FilterSheet.jsx")).toMatch(/role="dialog"\s+aria-modal="true"/);
  });

  it("the custom-cursor rule is never joined to a display:none selector list", () => {
    const css = source("../app/globals.css");
    const rule = css.match(/\.custom-cursor-on,\s*([^{]*)\{([^}]*)\}/);
    expect(rule, "control: the custom cursor rule is still in globals.css").not.toBeNull();
    expect(rule[1].trim()).toBe(".custom-cursor-on *");
    expect(rule[2]).not.toMatch(/display:\s*none/);
  });
});
