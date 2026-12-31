/**
 * MEH-4467 — the hidden robot check of the public forms, run against a
 * stand-in for Cloudflare's script (window.turnstile).
 */
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SHARED from "@/lib/server-form-constants.json";

const env = vi.hoisted(() => ({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined }));
vi.mock("@/lib/env.client", () => ({ env }));
const trackEvent = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({ trackEvent }));

const scripts = () => [...document.querySelectorAll('script[src*="challenges.cloudflare.com"]')];

/** Cloudflare's script, as far as the form sees it. */
function fakeTurnstile(onRender) {
  return {
    render: vi.fn((box, options) => {
      setTimeout(() => onRender(options, box), 0);
      return "widget-1";
    }),
    remove: vi.fn(),
  };
}

/** Answer the script tag the module adds, the way the browser would. */
async function scriptArrives(turnstile) {
  await vi.waitFor(() => expect(scripts()).toHaveLength(1));
  if (turnstile) {
    window.turnstile = turnstile;
    scripts()[0].onload();
  } else {
    scripts()[0].onerror();
  }
}

let humanCheck;
let startHumanCheck;
let form;
beforeEach(async () => {
  vi.resetModules();
  ({ humanCheck, startHumanCheck } = await import("@/lib/human-check"));
  form = document.body.appendChild(document.createElement("form"));
  env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key";
});
afterEach(() => {
  vi.useRealTimers();
  delete window.turnstile;
  scripts().forEach((s) => s.remove());
  form.remove();
});

describe("humanCheck", () => {
  it("does nothing without a site key: no script, no extra argument", async () => {
    env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = undefined;
    expect(await humanCheck("contact", form)).toEqual([]);
    expect(scripts()).toHaveLength(0);
  });

  it("loads nothing from Cloudflare until a person sends", () => {
    expect(scripts()).toHaveLength(0);
  });

  it("returns the token in the header the server reads, made for this form", async () => {
    const turnstile = fakeTurnstile((o) => o.callback("token-1"));
    const answer = humanCheck("newsletter", form);
    await scriptArrives(turnstile);
    expect(await answer).toEqual([{ headers: { "X-Human-Check": "token-1" } }]);
    const [box, options] = turnstile.render.mock.calls[0];
    expect(options).toMatchObject({ sitekey: "site-key", action: "newsletter", appearance: "interaction-only" });
    expect(box).toBeInstanceOf(HTMLElement);
    expect(turnstile.remove).toHaveBeenCalledWith("widget-1");
    expect(form.children).toHaveLength(0);
  });

  it("puts a tick box inside the form it belongs to", async () => {
    let parent = null;
    window.turnstile = fakeTurnstile((o, box) => {
      parent = box.parentElement;
      o.callback("t");
    });
    await humanCheck("contact", form);
    expect(parent).toBe(form);
  });

  it("asks for a new token on every send", async () => {
    let n = 0;
    window.turnstile = fakeTurnstile((o) => o.callback(`token-${++n}`));
    await humanCheck("contact", form);
    expect(await humanCheck("contact", form)).toEqual([{ headers: { "X-Human-Check": "token-2" } }]);
  });

  it("sends without a token when the script is blocked, and tries again next time", async () => {
    const first = humanCheck("contact", form);
    await scriptArrives(null);
    expect(await first).toEqual([]);
    const second = humanCheck("contact", form);
    await scriptArrives(fakeTurnstile((o) => o.callback("later")));
    expect(await second).toEqual([{ headers: { "X-Human-Check": "later" } }]);
  });

  it("does not hang when the script never loads and never fails", async () => {
    vi.useFakeTimers();
    let answer;
    humanCheck("contact", form).then((a) => (answer = a));
    await vi.advanceTimersByTimeAsync(13000);
    expect(answer).toEqual([]);
  });

  it.each([
    ["never answers", async () => vi.advanceTimersByTimeAsync(13000)],
    ["is swapped for an empty one", async () => scripts()[0].onload()],
  ])("tries again on the next send when the script %s", async (_, blocked) => {
    vi.useFakeTimers();
    const first = humanCheck("contact", form);
    await vi.advanceTimersByTimeAsync(0);
    await blocked();
    expect(await first).toEqual([]);
    expect(scripts()).toHaveLength(0);
    const second = humanCheck("contact", form);
    await vi.advanceTimersByTimeAsync(0);
    window.turnstile = fakeTurnstile((o) => o.callback("later"));
    scripts()[0].onload();
    await vi.advanceTimersByTimeAsync(1);
    expect(await second).toEqual([{ headers: { "X-Human-Check": "later" } }]);
  });

  it("ends at once when the form closes in the middle, and says it was not sent", async () => {
    vi.useFakeTimers();
    window.turnstile = fakeTurnstile((o) => o["before-interactive-callback"]());
    const sheet = document.body.appendChild(document.createElement("form"));
    const ended = humanCheck("contact", sheet).catch((error) => error);
    await vi.advanceTimersByTimeAsync(1000);
    sheet.remove();
    await vi.advanceTimersByTimeAsync(600);
    expect((await ended).message).toContain("closed");
    expect(window.turnstile.remove).toHaveBeenCalledTimes(1);
    await expect(humanCheck("contact", null)).rejects.toThrow("closed");
  });

  it("brings a tick box into view", async () => {
    const seen = vi.fn();
    window.turnstile = fakeTurnstile((o, box) => {
      box.scrollIntoView = seen;
      o["before-interactive-callback"]();
      o.callback("t");
    });
    await humanCheck("contact", form);
    expect(seen).toHaveBeenCalled();
  });

  it("does not hang when Cloudflare says nothing, and waits longer for a person", async () => {
    vi.useFakeTimers();
    window.turnstile = fakeTurnstile((o) => o["before-interactive-callback"]());
    let answer;
    humanCheck("contact", form).then((a) => (answer = a));
    await vi.advanceTimersByTimeAsync(60000);
    expect(answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(70000);
    expect(answer).toEqual([]);

    window.turnstile = fakeTurnstile(() => {});
    let quiet;
    humanCheck("contact", form).then((a) => (quiet = a));
    await vi.advanceTimersByTimeAsync(41000);
    expect(quiet).toEqual([]);
  });

  it("still sends the token of a slow phone, half a minute later", async () => {
    vi.useFakeTimers();
    window.turnstile = fakeTurnstile((o) => setTimeout(() => o.callback("slow"), 30000));
    let answer;
    humanCheck("contact", form).then((a) => (answer = a));
    await vi.advanceTimersByTimeAsync(31000);
    expect(answer).toEqual([{ headers: { "X-Human-Check": "slow" } }]);
  });
});

describe("the wait is measured where people send", () => {
  const sent = () => trackEvent.mock.calls.filter(([name]) => name === "human_check_wait").map(([, props]) => props);
  beforeEach(() => trackEvent.mockClear());

  it("counts from the press to the token", async () => {
    vi.useFakeTimers();
    window.turnstile = fakeTurnstile((o) => setTimeout(() => o.callback("t"), 7000));
    const answer = humanCheck("contact", form);
    await vi.advanceTimersByTimeAsync(7100);
    await answer;
    expect(sent()).toEqual([{ form: "contact", result: "token", ms: expect.any(Number) }]);
    expect(sent()[0].ms).toBeGreaterThanOrEqual(7000);
    expect(sent()[0].ms).toBeLessThan(7100);
  });

  it("is about zero when the typing already finished the check", async () => {
    vi.useFakeTimers();
    window.turnstile = fakeTurnstile((o) => setTimeout(() => o.callback("t"), 7000));
    startHumanCheck("contact");
    await vi.advanceTimersByTimeAsync(8000);
    await humanCheck("contact", form);
    expect(sent()).toEqual([{ form: "contact", result: "token", ms: 0 }]);
  });

  it("says when no token came, and when the form closed first", async () => {
    window.turnstile = fakeTurnstile((o) => o["error-callback"]());
    await humanCheck("contact", form);
    window.turnstile = fakeTurnstile(() => form.remove());
    await expect(humanCheck("chat", form)).rejects.toThrow();
    expect(sent().map((p) => p.result)).toEqual(["none", "left"]);
  });

  it("sends nothing with the check off", async () => {
    env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = undefined;
    await humanCheck("contact", form);
    expect(sent()).toEqual([]);
  });
});

describe("startHumanCheck, while the person types", () => {
  it("has the token ready by the send, from one check however much is typed", async () => {
    vi.useFakeTimers();
    window.turnstile = fakeTurnstile((o) => setTimeout(() => o.callback("early"), 8000));
    startHumanCheck("contact");
    startHumanCheck("contact");
    await vi.advanceTimersByTimeAsync(9000);
    let answer;
    humanCheck("contact", form).then((a) => (answer = a));
    await vi.advanceTimersByTimeAsync(0);
    expect(answer).toEqual([{ headers: { "X-Human-Check": "early" } }]);
    expect(window.turnstile.render).toHaveBeenCalledTimes(1);
    expect(document.body.children).toHaveLength(1);
  });

  it("is used for one send, and only by its own form", async () => {
    let n = 0;
    window.turnstile = fakeTurnstile((o) => o.callback(`${o.action}-${++n}`));
    startHumanCheck("contact");
    expect(await humanCheck("newsletter", form)).toEqual([{ headers: { "X-Human-Check": "newsletter-2" } }]);
    expect(await humanCheck("contact", form)).toEqual([{ headers: { "X-Human-Check": "contact-1" } }]);
    expect(await humanCheck("contact", form)).toEqual([{ headers: { "X-Human-Check": "contact-3" } }]);
  });

  it("asks again when the token grew too old to send", async () => {
    vi.useFakeTimers();
    let n = 0;
    window.turnstile = fakeTurnstile((o) => o.callback(`token-${++n}`));
    startHumanCheck("contact");
    await vi.advanceTimersByTimeAsync(241000);
    let answer;
    humanCheck("contact", form).then((a) => (answer = a));
    await vi.advanceTimersByTimeAsync(1);
    expect(answer).toEqual([{ headers: { "X-Human-Check": "token-2" } }]);
  });

  it("shows no tick box while she types: the send asks again, inside the form", async () => {
    const parents = [];
    window.turnstile = fakeTurnstile((o, box) => {
      parents.push(box.parentElement);
      o["before-interactive-callback"]();
      o.callback("ticked");
    });
    startHumanCheck("contact");
    expect(await humanCheck("contact", form)).toEqual([{ headers: { "X-Human-Check": "ticked" } }]);
    expect(parents).toEqual([document.body, form]);
  });

  it("a form closed while its early check still runs is told at once", async () => {
    vi.useFakeTimers();
    window.turnstile = fakeTurnstile(() => {}); // Cloudflare never answers
    startHumanCheck("category_request");
    await vi.advanceTimersByTimeAsync(1000);
    const answer = humanCheck("category_request", form).catch((err) => err);
    let told = false;
    answer.then(() => { told = true; });
    form.remove();
    await vi.advanceTimersByTimeAsync(600);
    expect(told).toBe(true);
    expect((await answer).message).toMatch(/form closed/);
  });

  it("an early check with no answer does not make the send wait twice over", async () => {
    vi.useFakeTimers();
    window.turnstile = fakeTurnstile(() => {});
    startHumanCheck("contact");
    let answer;
    humanCheck("contact", form).then((a) => { answer = a; });
    await vi.advanceTimersByTimeAsync(39000);
    expect(answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(14000);
    expect(answer).toEqual([]);
  });

  it("loads nothing without a site key", () => {
    env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = undefined;
    startHumanCheck("contact");
    expect(scripts()).toHaveLength(0);
  });
});

// Read as source: a name only one side knows is a refusal for every visitor,
// and only once the keys are on, so no rendered form would show it here.
it("every form asks for its token under a name the server knows, and each name is used", () => {
  const out = execFileSync("git", ["grep", "-hoE", 'humanCheck\\("[a-z_]+"', "--", "app", "components", "lib"], {
    encoding: "utf-8",
  });
  const used = new Set([...out.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]));
  // The usage example in human-check.js's own comment names "contact" too.
  expect([...used].sort()).toEqual([...SHARED.human_check_forms].sort());
});

it("every form with fields to type in starts its check while she types", () => {
  const out = execFileSync("git", ["grep", "-hoE", 'startHumanCheck\\("[a-z_]+"', "--", "app", "components"], {
    encoding: "utf-8",
  });
  const early = new Set([...out.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]));
  // No typing before these: a picked photo, or a phone that is itself what
  // starts the check. "access_request" is on both sides: the sign-up button has
  // nothing to type, the window on a business page does (MEH-4590).
  const atSend = ["request_photo", "identity_check", "access_request"];
  expect([...new Set([...early, ...atSend])].sort()).toEqual([...SHARED.human_check_forms].sort());

  // By file too: three dialogs share the name "report", so one of them could
  // lose its early start unseen above.
  const pairs = (/** @type {string} */ call) =>
    execFileSync("git", ["grep", "-oE", `\\b${call}\\("[a-z_]+"`, "--", "app", "components"], { encoding: "utf-8" })
      .trim().split("\n").map((line) => line.replace(`${call}(`, ""));
  const missing = pairs("humanCheck").filter((p) =>
    !atSend.some((name) => p.endsWith(`"${name}"`)) && !pairs("startHumanCheck").includes(p));
  expect(missing).toEqual([]);
});

it("a check that starts with typing also starts when the field is entered", () => {
  const files = (/** @type {string} */ event) =>
    execFileSync("git", ["grep", "-hlE", `${event}=\\{.*startHumanCheck\\(`, "--", "app", "components"], { encoding: "utf-8" })
      .trim().split("\n").sort();
  // The order sheet's onChange spans lines, so it is named here.
  const typed = [...new Set([...files("onChange"), "components/public/OrderSheetPhone.jsx"])].sort();
  expect(typed.length).toBeGreaterThan(15);
  // These focus a field by themselves on opening, so there a press starts it.
  const opened = ["BusinessReportDialog", "CategoryRequestModal", "ChatWidget", "OwnershipRequestModal", "ReportInfoModal", "ReviewReportMenu"]
    .map((name) => `components/${name}.jsx`);
  expect(files("onPointerDown")).toEqual(opened);
  expect(files("onFocus")).toEqual(typed.filter((p) => !opened.includes(p)));
});
