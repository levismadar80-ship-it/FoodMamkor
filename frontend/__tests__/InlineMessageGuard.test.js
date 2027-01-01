/**
 * MEH-3072 — an in-place form / page message is <InlineMessage>
 * (components/ui/InlineMessage.jsx): one red (text-error), role from tone.
 *
 * Ratchet: a file may keep hand-written role="alert" nodes only up to its
 * count in ALLOWED (field errors wired by id + aria-describedby — the form
 * field primitives' job, MEH-3060 — full-page error states, and nodes whose
 * className is an expression). A file not listed may have none. A count that
 * drops must be lowered here in the same PR (the "stale" test).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const OWNER = "components/ui/InlineMessage.jsx";

// file → hand-written role="alert" still allowed (13/11/2026).
const ALLOWED = {
  "app/[locale]/admin/producers/AdminDraftClaimActions.jsx": 1,
  "app/[locale]/events/EventsClient.jsx": 1,
  "app/[locale]/producer/dashboard/RejectedBanner.jsx": 1,
  "app/[locale]/producer/dashboard/edit/LocationsEditor.jsx": 1,
  "app/[locale]/producer/dashboard/group-buys/page.js": 1,
  "app/[locale]/producer/dashboard/insights/page.js": 1,
  "app/[locale]/producer/dashboard/offer/page.js": 1, // MEH-3785: the page's full-page load error
  "app/[locale]/producer/dashboard/page.js": 3,
  "app/[locale]/producer/dashboard/punch-card/page.js": 1, // the page's full-page load error, like offer
  // MEH-3749: the share section's full-page load error moved with it from
  // tools/page.js (2 → 1) to the share page — same node, same total.
  "app/[locale]/producer/dashboard/share/page.js": 1,
  "app/[locale]/producer/dashboard/tools/page.js": 1,
  "app/[locale]/recommend/RecommendClient.jsx": 1,
  "app/[locale]/register/producer/RegisterProducerClient.jsx": 1,
  "app/[locale]/registration/[token]/CancelRegistrationClient.jsx": 1,
  "app/[locale]/reset-password/ResetPasswordClient.jsx": 1,
  // MEH-4467: the return-date field error (id + aria-describedby) moved with
  // the availability card from producer/dashboard/page.js (4 → 3): same node.
  "components/dashboard/AvailabilityStatusCard.jsx": 1,
  "components/ExperienceForm.jsx": 1,
  "components/UnverifiedEmailNotice.jsx": 1,
  "components/admin/AdminLoadError.jsx": 1,
};

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "__tests__") continue;
      walk(p, out);
    } else if (/\.(jsx?|tsx?)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}
const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d))).map((p) => ({
  rel: path.relative(ROOT, p).split(path.sep).join("/"),
  src: fs.readFileSync(p, "utf8"),
}));

// role="alert" as an attribute inside a JSX opening tag (not prose in a comment):
// "alert", 'alert', {"alert"} or an expression that can yield "alert".
const ALERT_ATTR = /<[a-zA-Z][^<>]*\srole=(?:"alert"|'alert'|\{[^{}]*["'`]alert["'`][^{}]*\})/g;
const countAlerts = (src) => (src.match(ALERT_ATTR) || []).length;

// A red message that appears after a press and is only coloured text is silent
// to a screen reader (found on «צרו קשר» and 14 more, 25/12). A field's own
// error is told by its id, which the input points at with aria-describedby.
const SHOWN_ERROR = /(?:[eE]rror\w*|[fF]ailed|"error")\)? (?:&&|\?) \(?\s*<(?:p|div|span)(\s[^<>]*|)>/g;
const silentErrors = (src) =>
  [...src.matchAll(SHOWN_ERROR)].filter(([, a]) => /text-(?:error|danger)|bg-danger/.test(a) && !/\s(?:role|aria-live|id)=/.test(a)).length;
// Part of the page as it loads, not an answer to a press.
const SILENT_ALLOWED = {};

describe("InlineMessageGuard (MEH-3072)", () => {
  it("a red message that appears is announced", () => {
    expect(silentErrors('{error && <p className="text-sm text-error">{error}</p>}')).toBe(1);
    expect(silentErrors('{status === "error" && (\n  <div className="bg-danger-50 p-3">x</div>)}')).toBe(1);
    expect(silentErrors('{error && <p id="city-error" className="text-error">x</p>}')).toBe(0);
    expect(silentErrors("{error && <InlineMessage>{error}</InlineMessage>}")).toBe(0);
    const over = files.filter((f) => silentErrors(f.src) > (SILENT_ALLOWED[f.rel] || 0)).map((f) => f.rel);
    expect(over).toEqual([]);
    const counts = Object.fromEntries(files.map((f) => [f.rel, silentErrors(f.src)]));
    const stale = Object.entries(SILENT_ALLOWED).filter(([rel, n]) => (counts[rel] ?? 0) < n).map(([rel]) => rel);
    expect(stale, "SILENT_ALLOWED above the real count is stale: lower it or delete the entry").toEqual([]);
  });

  it("self-test: counts an attribute, not a comment", () => {
    expect(countAlerts('<p className="text-sm text-error" role="alert">x</p>')).toBe(1);
    expect(countAlerts("<p role='alert'>x</p>")).toBe(1);
    expect(countAlerts('<p role={"alert"}>x</p>')).toBe(1);
    expect(countAlerts('<p role={err ? "alert" : "status"}>x</p>')).toBe(1);
    expect(countAlerts('<p role="status">x</p>')).toBe(0);
    expect(countAlerts('{/* MEH-1165: role="alert" so it is announced */}')).toBe(0);
    // anchored to a real file: the email notice, whose role depends on `live`
    expect(countAlerts(files.find((f) => f.rel === "components/UnverifiedEmailNotice.jsx").src)).toBe(1);
    expect(countAlerts(files.find((f) => f.rel === OWNER).src)).toBe(0);
  });

  it("no new hand-written role=\"alert\" (ratchet)", () => {
    const over = files
      .filter((f) => f.rel !== OWNER)
      .map((f) => [f.rel, countAlerts(f.src), ALLOWED[f.rel] || 0])
      .filter(([, n, allowed]) => n > allowed)
      .map(([rel, n, allowed]) => `${rel}: ${n} > ${allowed}`);
    expect(over).toEqual([]);
  });

  it("ALLOWED is not stale (lower a count when it drops)", () => {
    const stale = Object.entries(ALLOWED)
      .map(([rel, allowed]) => [rel, countAlerts(files.find((f) => f.rel === rel)?.src || ""), allowed])
      .filter(([, n, allowed]) => n < allowed)
      .map(([rel, n, allowed]) => `${rel}: ${n} < ${allowed}`);
    expect(stale).toEqual([]);
  });

  // MEH-4467: a tinted box with no padding reads as marked-up text (the Google
  // profile page, 24/12/2026). The padding is the caller's, so check each caller.
  const barePanels = (/** @type {string} */ src) =>
    (src.match(/<InlineMessage\b(?:=>|[^>])*?variant="box"(?:=>|[^>])*>/g) || []).filter((tag) => !/\bp[xy]?-\d/.test(tag));

  it("a boxed message has padding inside its tint", () => {
    expect(barePanels('<InlineMessage tone="info" variant="box" className="mt-4">')).toHaveLength(1);
    expect(barePanels('<InlineMessage variant="box" onClick={() => go()} className="px-4 py-3">')).toHaveLength(0);
    expect(files.filter((f) => barePanels(f.src).length > 0).map((f) => f.rel)).toEqual([]);
  });

  it("the one red: no text-danger-* on an InlineMessage", () => {
    const bad = files.filter((f) => /<InlineMessage[^>]*text-danger-\d/.test(f.src)).map((f) => f.rel);
    expect(bad).toEqual([]);
  });
});
