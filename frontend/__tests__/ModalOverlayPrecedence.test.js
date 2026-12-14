import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (file) => readFileSync(new URL(file, import.meta.url), "utf8");

describe("discovery dialogs take precedence over optional floating help", () => {
  it("uses one modal ownership rule for launcher and open chat, not per-sheet z-index", () => {
    const chat = source("../components/ChatWidget.jsx");
    const css = source("../app/globals.css");
    expect(chat).toMatch(/data-testid="chat-launcher"\s+data-yield-to-modal/);
    expect(chat).toMatch(/aria-modal="false"\s+data-yield-to-modal/);
    expect(css).toMatch(/body:has\(\[aria-modal="true"\][^\n]+\[data-yield-to-modal\]\s*\{\s*display: none !important;/);
    expect(source("../components/FilterSheet.jsx")).toMatch(/role="dialog"\s+aria-modal="true"/);
  });

  it("install guidance remains explicit and inline inside the account menu", () => {
    const install = source("../components/InstallPrompt.jsx");
    expect(install).toMatch(/removeEventListener\("appinstalled", installed\);\s*\};\s*\}, \[\]\);\s*return null;/);
    expect(source("../components/AccountSheet.jsx")).toContain("<InstallMenuAction");
  });
});
