import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { countLetters } from "@/lib/count-letters";

/**
 * MEH-2453, MEH-4467 — the forms' 3-letter floor counts the same letters as the
 * server's (`_LETTER_REGEX` in schemas.py). If the two drift, a form blocks a
 * text the server would take, or lets through one it rejects with a raw 422.
 * The client copy cannot import the Python regex, so this pins the two
 * character classes to each other textually.
 */
const SCHEMAS = readFileSync(resolve(__dirname, "../../backend/app/schemas/schemas.py"), "utf8");
const OWNER = readFileSync(resolve(__dirname, "../lib/count-letters.js"), "utf8");

// Python: _LETTER_REGEX = re.compile(\n    r"[^<class>]"\n)
const serverClass = SCHEMAS.match(/_LETTER_REGEX = re\.compile\(\s*r"\[\^([^\]]+)\]"/)?.[1];
// JS: const LETTER = /[<class>]/g;
const clientClass = OWNER.match(/const LETTER = \/\[([^\]]+)\]\/g;/)?.[1];

describe("letter class: client ↔ server", () => {
  it("control: both definitions are found, and both cover Hebrew", () => {
    expect(serverClass).toBeTruthy();
    expect(clientClass).toBeTruthy();
    expect(serverClass).toContain("\\u05d0-\\u05ea");
  });

  it("the forms count exactly the letters the server counts", () => {
    expect(clientClass).toBe(serverClass);
  });

  it.each([["לחם", 3], ["Tea", 3], ["خبز", 3], ["כן.", 2], ["123 !", 0], ["", 0]])("%s has %i", (text, count) => {
    expect(countLetters(text)).toBe(count);
  });
});
