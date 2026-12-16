import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { externalSourceTag } from "@/lib/traffic-source";
import { trackProducerView } from "@/lib/contact-tracking";

// MEH-4609: a visit with no `?from=` tag is classified into one word of a
// fixed set from its utm fields and document.referrer. Only that word leaves
// the browser.
const OWN = "https://mehamakor.co.il";
let referrerSpy;

/** Set the page's query string and document.referrer, then classify. */
function classify(referrer, search = "") {
  vi.stubGlobal("location", { origin: OWN, search, pathname: "/b/x" });
  referrerSpy.mockReturnValue(referrer);
  return externalSourceTag();
}

beforeEach(() => {
  referrerSpy = vi.spyOn(document, "referrer", "get");
});
afterEach(() => {
  vi.unstubAllGlobals();
  referrerSpy.mockRestore();
});

describe("externalSourceTag from the referrer", () => {
  it.each([
    ["https://www.google.com/", "google"],
    ["https://www.google.co.il/", "google"],
    ["https://gemini.google.com/app", "ai"],
    ["https://chatgpt.com/", "ai"],
    ["https://claude.ai/chat/x", "ai"],
    ["https://www.perplexity.ai/search", "ai"],
    ["https://mail.google.com/mail/u/0/", "email"],
    ["https://l.instagram.com/", "instagram"],
    ["https://lm.facebook.com/", "facebook"],
    ["https://web.whatsapp.com/", "whatsapp"],
    ["android-app://com.whatsapp/", "whatsapp"],
    ["android-app://com.google.android.googlequicksearchbox/", "google"],
    ["android-app://com.google.android.gm/", "email"],
    ["https://www.ynet.co.il/food", "other-site"],
  ])("%s → %s", (ref, want) => {
    expect(classify(ref)).toBe(want);
  });

  it("is null for this site, an empty referrer and junk", () => {
    expect(classify(`${OWN}/map`)).toBeNull();
    expect(classify("")).toBeNull();
    expect(classify("not a url")).toBeNull();
  });

  it("does not count a look-alike host as Google or an assistant", () => {
    expect(classify("https://google.com.evil.example/")).toBe("other-site");
    expect(classify("https://notchatgpt.com/")).toBe("other-site");
  });
});

describe("externalSourceTag from utm fields", () => {
  it.each([
    ["?utm_source=qr&utm_medium=print", "qr"],
    ["?utm_medium=print", "qr"],
    ["?utm_source=newsletter&utm_medium=email", "email"],
    ["?utm_source=chatgpt.com", "ai"],
    ["?utm_source=whatsapp&utm_medium=share", "whatsapp"],
    ["?utm_source=IG", "instagram"],
    ["?utm_source=fb", "facebook"],
  ])("%s → %s", (search, want) => {
    expect(classify("https://www.ynet.co.il/", search)).toBe(want);
  });

  it("an unknown utm falls back to the referrer", () => {
    expect(classify("https://www.google.com/", "?utm_source=partner-x&utm_medium=cpc")).toBe("google");
    expect(classify("", "?utm_source=partner-x")).toBeNull();
  });
});

describe("trackProducerView sends the outside source only when there is no tag", () => {
  const PID = "11111111-1111-1111-1111-111111111111";
  let fetchSpy;

  beforeEach(() => {
    localStorage.clear();
    fetchSpy = vi.fn(() => Promise.resolve({ ok: true }));
    vi.stubGlobal("fetch", fetchSpy);
    referrerSpy.mockReturnValue("https://chatgpt.com/");
  });

  const sent = () => JSON.parse(fetchSpy.mock.calls[0][1].body).referrer;

  it("no tag + a chat assistant referrer → ai", () => {
    trackProducerView(PID, null);
    expect(sent()).toBe("ai");
  });

  it("a site tag wins over the referrer", () => {
    trackProducerView(PID, "map");
    expect(sent()).toBe("map");
  });

  it("no tag and no referrer → null", () => {
    referrerSpy.mockReturnValue("");
    trackProducerView(PID, null);
    expect(sent()).toBeNull();
  });
});
