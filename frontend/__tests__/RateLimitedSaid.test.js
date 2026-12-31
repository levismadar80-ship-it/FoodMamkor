/**
 * MEH-4467: a person who tried too often is told so. The API sends the reason
 * in `detail` (tests/test_meh2109_problem_details.py), and this holds the other
 * half: no form answers a refusal with its own «try again» before reading it.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import he from "@/messages/he.json";
import en from "@/messages/en.json";
import { refusalText } from "@/lib/errors";

const ROOT = join(__dirname, "..");
const sources = ["app", "components"].flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true })
    .filter((name) => /\.jsx?$/.test(name))
    .map((name) => ({ name: join(dir, name), text: readFileSync(join(ROOT, dir, name), "utf8") })),
);
// `robotRefusal(err) || t("…")`: only the robot check is read, any other reason is lost.
const SKIPS_REASON = /(?<!refusalText\(\w+\) \|\| )robotRefusal\(\w+\) \|\| t\w*\(/;

describe("too many tries", () => {
  it("the scan catches the wrong shape and passes the right one", () => {
    expect(SKIPS_REASON.test('showToast.error(robotRefusal(err) || t("toasts.error"))')).toBe(true);
    expect(SKIPS_REASON.test('showToast.error(refusalText(err) || robotRefusal(err) || t("toasts.error"))')).toBe(false);
  });

  it("no form skips the server's reason", () => {
    expect(sources.length).toBeGreaterThan(500);
    // The chat answers a 429 with its own sentence in the branch above.
    const bad = sources.filter(({ text }) => SKIPS_REASON.test(text) && !/status === 429/.test(text)).map(({ name }) => name);
    expect(bad).toEqual([]);
  });

  it("the reason is read from a 429, and a 500 still says «try again»", () => {
    const err = (status) => ({ response: { status, data: { detail: "יותר מדי ניסיונות" } } });
    expect(refusalText(err(429))).toBe("יותר מדי ניסיונות");
    expect(refusalText(err(500))).toBeNull();
  });

  it("the form and the shared error text say the same words", () => {
    for (const messages of [he, en]) {
      expect(messages.error.api.rate_limited).toBe(messages.error.mapper.rate_limited);
    }
  });
});
