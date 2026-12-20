/**
 * MEH-1943 — the locale layout mounts ApiErrorCopyBridge. Without it ~160
 * detailToMessage callers silently fall back to the backend sentence, and
 * every other test still passes (they mount the bridge themselves).
 *
 * Source-text read on purpose: the layout is an async server component that
 * Next renders with fonts, providers and headers; vitest cannot run it, so
 * its JSX is checked as a registry entry (testing.md MEH-3531 exception).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const layout = readFileSync(path.join(process.cwd(), "app", "[locale]", "layout.js"), "utf8");

describe("locale layout", () => {
  it("imports the bridge from components", () => {
    expect(layout).toMatch(/import ApiErrorCopyBridge from "@\/components\/ApiErrorCopyBridge"/);
  });
  it("renders <ApiErrorCopyBridge /> outside a comment", () => {
    const code = layout
      .split("\n")
      .filter((line) => !line.trim().startsWith("{/*") && !line.trim().startsWith("//"))
      .join("\n");
    expect(code).toMatch(/<ApiErrorCopyBridge\s*\/>/);
  });
});
