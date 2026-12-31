/**
 * MEH-4467: a person who tried too often is told so. The API sends the reason
 * in `detail` (tests/test_meh2109_problem_details.py), and this holds the other
 * half for the forms that check for a robot first.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import he from "@/messages/he.json";
import en from "@/messages/en.json";
import { errorMessage, refusalText } from "@/lib/errors";

const ROOT = join(__dirname, "..");
const sources = ["app", "components"].flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true })
    .filter((name) => /\.jsx?$/.test(name))
    .map((name) => ({ name: join(dir, name), text: readFileSync(join(ROOT, dir, name), "utf8") })),
);
// `robotRefusal(err)` with nothing beside it that reads another reason: it is
// lost. Does not see a catch that never looks at the error.
const SKIPS_REASON = /(?<!refusalText\(\w+\) \|\| )robotRefusal\(\w+\)(?! \|\| \(?detail)/;
// Each answers a 429 in a branch of its own, with its own sentence.
const OWN_WORDS = [
  "app/[locale]/recommend/RecommendClient.jsx",
  "app/[locale]/register/producer/steps/ImportOpener.jsx",
  "components/ChatWidget.jsx",
];

describe("too many tries", () => {
  it("the scan catches the wrong shape and passes the right one", () => {
    expect(SKIPS_REASON.test('showToast.error(robotRefusal(err) || t("toasts.error"))')).toBe(true);
    expect(SKIPS_REASON.test("return { refused: robotRefusal(err) };")).toBe(true);
    expect(SKIPS_REASON.test("setRefusal(robotRefusal(err) || fieldRefusal(err))")).toBe(true);
    expect(SKIPS_REASON.test('showToast.error(refusalText(err) || robotRefusal(err) || t("toasts.error"))')).toBe(false);
  });

  it("a form that checks for a robot also reads any other reason", () => {
    expect(sources.length).toBeGreaterThan(500);
    const bad = sources.filter(({ text }) => SKIPS_REASON.test(text)).map(({ name }) => name);
    expect(bad.sort()).toEqual(OWN_WORDS);
    for (const { text } of sources.filter(({ name }) => OWN_WORDS.includes(name))) expect(text).toMatch(/\b429\b/);
  });

  it("the reason is read from a 429, and a 500 still says «try again»", () => {
    const err = (status) => ({ response: { status, data: { detail: "יותר מדי ניסיונות" } } });
    expect(refusalText(err(429))).toBe("יותר מדי ניסיונות");
    expect(refusalText(err(500))).toBeNull();
  });

  it("the shared error text names the real wait too", () => {
    const t = Object.assign((key) => `said ${key}`, { has: () => true });
    const err = { response: { status: 429, data: { detail: { code: "rate_limited_day", message: "מחר", params: {} } } } };
    expect(errorMessage(err, t)).toBe("said api.rate_limited_day");
  });

  it("the form and the shared error text say the same words", () => {
    for (const messages of [he, en]) {
      expect(messages.error.api.rate_limited).toBe(messages.error.mapper.rate_limited);
    }
  });
});
