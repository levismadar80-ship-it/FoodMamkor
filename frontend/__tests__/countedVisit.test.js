/**
 * MEH-4467 — on the live site a browser driven by a program is counted nowhere.
 * Every counter is tried, and the source scan holds a counter added later.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  pingWhatsAppBeacon,
  trackContactClick,
  trackProducerView,
} from "@/lib/contact-tracking";
import { trackItemClick, resetItemClicks } from "@/lib/item-clicks";
import {
  reportSearchImpressions,
  resetSearchImpressions,
} from "@/lib/search-impressions";

const COUNTERS = {
  view: () => trackProducerView("p1", null),
  "contact-click": () => trackContactClick("p1", "phone"),
  "whatsapp-click": () => pingWhatsAppBeacon("p1"),
  "whatsapp-click with a city": () => pingWhatsAppBeacon("p1", "חיפה"),
  "item-click": () => trackItemClick("p1", { kind: "product", item: "a" }),
  "search-impressions": () => reportSearchImpressions("לחם", [{ id: "p1" }]),
};

let sent;

function browser({ host, webdriver }) {
  vi.stubGlobal("location", {
    ...window.location,
    hostname: host,
    search: "",
    pathname: "/",
  });
  vi.stubGlobal("navigator", {
    webdriver,
    sendBeacon: (url) => sent.push(url),
  });
}

beforeEach(() => {
  sent = [];
  resetItemClicks();
  resetSearchImpressions();
  localStorage.clear();
  vi.stubGlobal("fetch", (url) => {
    sent.push(url);
    return Promise.resolve();
  });
});
afterEach(() => vi.unstubAllGlobals());

describe.each(Object.keys(COUNTERS))("%s", (name) => {
  it("is not sent by a program on the live site", () => {
    browser({ host: "mehamakor.co.il", webdriver: true });
    COUNTERS[name]();
    expect(sent).toEqual([]);
  });

  it("is sent by a person on the live site", () => {
    browser({ host: "mehamakor.co.il", webdriver: false });
    COUNTERS[name]();
    expect(sent).toHaveLength(1);
  });

  it("is sent by our tests on staging, which check it", () => {
    browser({ host: "staging.mehamakor.co.il", webdriver: true });
    COUNTERS[name]();
    expect(sent).toHaveLength(1);
  });
});

it("every file that sends a count asks first", () => {
  const COUNT_URL = /\/producers\/[^"'`\s]*(\/view|-click|-impressions)["'`]/;
  const root = join(__dirname, "..");
  const senders = ["lib", "components", "app"]
    .flatMap((dir) =>
      readdirSync(join(root, dir), { recursive: true }).map((file) =>
        join(root, dir, String(file)),
      ),
    )
    .filter((file) => /\.jsx?$/.test(file) && !file.includes("generated"))
    .filter((file) => COUNT_URL.test(readFileSync(file, "utf8")));
  expect(senders.map((file) => file.slice(root.length + 1))).toEqual(
    expect.arrayContaining([
      "lib/contact-tracking.js",
      "lib/item-clicks.js",
      "lib/search-impressions.js",
    ]),
  );
  const missing = senders.filter(
    (file) => !readFileSync(file, "utf8").includes("isCountedVisit()"),
  );
  expect(missing).toEqual([]);
});
