/**
 * MEH-2324 — the claim link is a bearer credential in its path. These pin the
 * redaction that keeps it out of Sentry and Speed Insights, and the storage
 * fallback the claim page relies on.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  clearClaimToken,
  clearOwnerInviteToken,
  readClaimToken,
  readOwnerInviteToken,
  redactClaimPath,
  scrubClaimTokens,
  stashClaimToken,
  stashOwnerInviteToken,
} from "@/lib/claim-token";

const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwLTEifQ.s1g-_x";
// MEH-2974: the SHAPE of a `secrets.token_urlsafe(32)` — 43 url-safe
// characters, no dot. Spelled with "example" so secrets-scan-guard.sh reads it
// as the placeholder it is; what the redaction tests exercise is the length
// and the character class, never a particular value.
const INVITE_TOKEN = "example-token-nn2lsMmYGRO8vlYIdErxoU8xxxxxxx";

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe("redactClaimPath", () => {
  it.each([
    [`https://mehamakor.co.il/claim/${TOKEN}`, "https://mehamakor.co.il/claim/[token]"],
    [`/en/claim/${TOKEN}?utm=x#top`, "/en/claim/[token]?utm=x#top"],
    [`navigated from /claim/${TOKEN} to /claim`, "navigated from /claim/[token] to /claim"],
    // auth-context builds /login?redirect= with encodeURIComponent(pathname).
    [`/login?redirect=%2Fclaim%2F${TOKEN}`, "/login?redirect=%2Fclaim%2F[token]"],
    [`/login?redirect=%2Fen%2Fclaim%2f${TOKEN}&x=1`, "/login?redirect=%2Fen%2Fclaim%2F[token]&x=1"],
  ])("%s", (input, expected) => {
    expect(redactClaimPath(input)).toBe(expected);
  });

  // MEH-2768: the sign-up cancel link, page and API.
  const REG = "Xb3_kQ9-vR2mN7pL4sT8wY1zA6cE5fH0jK3nP9qU2xV";
  it.each([
    [`https://mehamakor.co.il/registration/${REG}`, "https://mehamakor.co.il/registration/[token]"],
    [`/en/registration/${REG}?x=1`, "/en/registration/[token]?x=1"],
    [`GET https://api.example/registrations/${REG}`, "GET https://api.example/registrations/[token]"],
    [`POST /registrations/${REG}/cancel`, "POST /registrations/[token]/cancel"],
    [`/login?redirect=%2Fregistration%2F${REG}`, "/login?redirect=%2Fregistration%2F[token]"],
  ])("cancel link: %s", (input, expected) => {
    expect(redactClaimPath(input)).toBe(expected);
  });

  it.each([
    "webpack://_N_E/./app/[locale]/registration/[token]/CancelRegistrationClient.jsx",
    "https://mehamakor.co.il/_next/static/chunks/app/%5Blocale%5D/registration/%5Btoken%5D/page-0a1b2c3d.js",
    "/events/11111111-0000-0000-0000-000000000001/registrations",
  ])("leaves a registration route file / list URL alone: %s", (url) => {
    expect(redactClaimPath(url)).toBe(url);
  });

  // MEH-3975: the claim code rides on the verification link.
  it.each([
    ["/verify-email?token=t&claim=Pk8VP2JpqGI3", "/verify-email?token=[token]&claim=[token]"],
    ["/verify-email?claim=Pk8VP2JpqGI3&x=1", "/verify-email?claim=[token]&x=1"],
    ["/login?redirect=%2Fverify-email%3Fclaim%3DPk8VP2JpqGI3", "/login?redirect=%2Fverify-email%3Fclaim%3D[token]"],
  ])("redacts ?claim=<code>: %s", (input, expected) => {
    expect(redactClaimPath(input)).toBe(expected);
  });

  it("leaves token-less paths alone", () => {
    expect(redactClaimPath("/claim")).toBe("/claim");
    expect(redactClaimPath("/producer/dashboard")).toBe("/producer/dashboard");
  });

  // Sentry stack frames carry the route's chunk URL. Rewriting its %5Btoken%5D
  // segment would break the frame's link to the served file.
  it.each([
    "https://mehamakor.co.il/_next/static/chunks/app/%5Blocale%5D/claim/%5Btoken%5D/page-0a1b2c3d.js",
    "https://mehamakor.co.il/_next/static/chunks/app/%5Blocale%5D/claim/page-0a1b2c3d.js",
    "https://mehamakor.co.il/_next/static/chunks/app/%5Blocale%5D/claim/page-0a1b2c3d.js.map",
    "webpack://_N_E/./app/[locale]/claim/ClaimClient.jsx",
    "/login?redirect=%2Fclaim%2Fpage-0a1b2c3d.js",
  ])("leaves a route file URL alone: %s", (url) => {
    expect(redactClaimPath(url)).toBe(url);
  });
});

describe("password-reset ?token= (MEH-4167)", () => {
  const RESET = "Ab3_dE-9xYz.longResetToken42";
  it("redacts the token query of the reset link, plain and encoded", () => {
    expect(redactClaimPath(`https://mehamakor.co.il/he/reset-password?token=${RESET}`)).toBe(
      "https://mehamakor.co.il/he/reset-password?token=[token]",
    );
    expect(redactClaimPath(`/he/reset-password?lang=he&token=${RESET}#x`)).toBe(
      "/he/reset-password?lang=he&token=[token]#x",
    );
    expect(redactClaimPath(`/login?redirect=%2Freset-password%3Ftoken%3D${RESET}%26a%3D1`)).toBe(
      "/login?redirect=%2Freset-password%3Ftoken%3D[token]%26a%3D1",
    );
  });
  it("leaves other query keys that merely contain the word alone", () => {
    const url = "/he/producers?csrf_token=1&tokens=2";
    expect(redactClaimPath(url)).toBe(url);
  });
  it("redacts it inside a PostHog-shaped capture", () => {
    const ev = { properties: { $current_url: `https://mehamakor.co.il/he/reset-password?token=${RESET}` } };
    expect(JSON.stringify(scrubClaimTokens(ev))).not.toContain(RESET);
  });
});

describe("scrubClaimTokens", () => {
  it("redacts every string in a Sentry-shaped event, nested in arrays and objects", () => {
    const event = {
      request: { url: `https://mehamakor.co.il/claim/${TOKEN}` },
      transaction: `/claim/${TOKEN}`,
      breadcrumbs: [{ category: "navigation", data: { from: `/claim/${TOKEN}`, to: "/claim" } }],
      extra: { count: 3, ok: true, nothing: null },
    };
    const out = JSON.stringify(scrubClaimTokens(event));
    expect(out).not.toContain(TOKEN);
    expect(out).toContain('"from":"/claim/[token]"');
    expect(out).toContain('"count":3');
  });

  it("survives a cyclic object", () => {
    const cyclic = { a: `/claim/${TOKEN}` };
    cyclic.self = cyclic;
    expect(() => scrubClaimTokens(cyclic)).not.toThrow();
    expect(cyclic.a).toBe("/claim/[token]");
  });

  it("redacts a token however deep it sits", () => {
    let deep = { url: `/claim/${TOKEN}` };
    for (let i = 0; i < 20; i += 1) deep = { child: deep };
    expect(JSON.stringify(scrubClaimTokens(deep))).not.toContain(TOKEN);
  });

  it("redacts a token in an object reached twice", () => {
    const shared = { url: `/claim/${TOKEN}` };
    const out = scrubClaimTokens({ a: shared, b: [shared] });
    expect(JSON.stringify(out)).not.toContain(TOKEN);
  });

  // A server event carries Sentry's own objects (Scope instances under
  // sdkProcessingMetadata) and can carry Buffers or frozen data. A throw here
  // would drop every server error, not only claim ones.
  it("does not walk or write non-plain objects, frozen data or getters", () => {
    class Scope {
      constructor() {
        this.note = `/claim/${TOKEN}`;
      }
    }
    const scope = new Scope();
    const frozen = Object.freeze({ url: "/about" });
    const withGetter = Object.defineProperty({}, "url", { get: () => "/about", enumerable: true });
    const throwingGetter = Object.defineProperty({}, "url", {
      get: () => {
        throw new Error("boom");
      },
      enumerable: true,
    });
    const event = {
      request: { url: `/claim/${TOKEN}` },
      sdkProcessingMetadata: { capturedSpanScope: scope, normalizedRequest: { url: `/claim/${TOKEN}` } },
      extra: { buf: Buffer.from("x"), frozen, withGetter, throwingGetter },
    };
    expect(() => scrubClaimTokens(event)).not.toThrow();
    expect(event.request.url).toBe("/claim/[token]");
    // Sentry's internals are left as they are; they are stripped before send.
    expect(scope.note).toBe(`/claim/${TOKEN}`);
    expect(event.sdkProcessingMetadata.normalizedRequest.url).toBe(`/claim/${TOKEN}`);
  });
});

describe("storage", () => {
  it("round-trips and clears", () => {
    expect(stashClaimToken(TOKEN)).toBe(true);
    expect(readClaimToken()).toBe(TOKEN);
    clearClaimToken();
    expect(readClaimToken()).toBeNull();
  });

  it("reports failure when storage refuses, so the page keeps the token in memory", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(stashClaimToken(TOKEN)).toBe(false);
  });
});

/**
 * MEH-2974 — the owner-invite link is a bearer credential in its path too, and
 * a stronger one: it hands over a LIVE business page. Same redaction, same
 * storage contract, separate key.
 */
describe("owner-invite redaction", () => {
  it.each([
    [
      `https://mehamakor.co.il/owner-invite/${INVITE_TOKEN}`,
      "https://mehamakor.co.il/owner-invite/[token]",
    ],
    [`/he/owner-invite/${INVITE_TOKEN}?utm=x#top`, "/he/owner-invite/[token]?utm=x#top"],
    [
      `navigated from /owner-invite/${INVITE_TOKEN} to /owner-invite`,
      "navigated from /owner-invite/[token] to /owner-invite",
    ],
    [
      `/login?redirect=%2Fowner-invite%2F${INVITE_TOKEN}`,
      "/login?redirect=%2Fowner-invite%2F[token]",
    ],
    [
      `/login?redirect=%2Fhe%2Fowner-invite%2f${INVITE_TOKEN}&x=1`,
      "/login?redirect=%2Fhe%2Fowner-invite%2F[token]&x=1",
    ],
  ])("%s", (input, expected) => {
    expect(redactClaimPath(input)).toBe(expected);
  });

  it("leaves the route's own build artifacts alone", () => {
    // The 40-character floor is what keeps stack frames pointing at their
    // source. A redactor that swallowed these would make every Sentry frame
    // from this route unattributable — which is the cost the floor buys.
    for (const frame of [
      "/_next/static/chunks/app/[locale]/owner-invite/[token]/page-8f21c0.js",
      "/owner-invite/OwnerInviteClient.jsx",
      "/owner-invite/page.js",
    ]) {
      expect(redactClaimPath(frame)).toBe(frame);
    }
  });

  it("scrubs a nested telemetry payload", () => {
    const event = {
      request: { url: `/he/owner-invite/${INVITE_TOKEN}` },
      breadcrumbs: [{ data: { to: `/owner-invite/${INVITE_TOKEN}` } }],
    };
    scrubClaimTokens(event);
    expect(event.request.url).toBe("/he/owner-invite/[token]");
    expect(event.breadcrumbs[0].data.to).toBe("/owner-invite/[token]");
    expect(JSON.stringify(event)).not.toContain(INVITE_TOKEN);
  });
});

describe("owner-invite storage", () => {
  it("round-trips and clears", () => {
    expect(stashOwnerInviteToken(INVITE_TOKEN)).toBe(true);
    expect(readOwnerInviteToken()).toBe(INVITE_TOKEN);
    clearOwnerInviteToken();
    expect(readOwnerInviteToken()).toBeNull();
  });

  it("keeps its own key, so the two flows cannot overwrite each other", () => {
    // Both can legitimately be open in one tab — an admin testing an invite
    // while holding a claim link — and one clobbering the other would send the
    // wrong credential to the wrong endpoint.
    stashClaimToken(TOKEN);
    stashOwnerInviteToken(INVITE_TOKEN);
    expect(readClaimToken()).toBe(TOKEN);
    expect(readOwnerInviteToken()).toBe(INVITE_TOKEN);
    clearOwnerInviteToken();
    expect(readClaimToken()).toBe(TOKEN);
  });
});

/**
 * MEH-3377 — the draft-preview link carries a JWT in its path for as long as
 * the page is open, and the page fetches /producer-preview/<jwt>.
 */
describe("draft-preview link", () => {
  it.each([
    [`https://mehamakor.co.il/draft-preview/${TOKEN}`, "https://mehamakor.co.il/draft-preview/[token]"],
    [`/en/draft-preview/${TOKEN}?utm=x`, "/en/draft-preview/[token]?utm=x"],
    [`/api/producer-preview/${TOKEN}`, "/api/producer-preview/[token]"],
    [`/login?redirect=%2Fhe%2Fdraft-preview%2F${TOKEN}`, "/login?redirect=%2Fhe%2Fdraft-preview%2F[token]"],
  ])("%s", (input, expected) => {
    expect(redactClaimPath(input)).toBe(expected);
  });

  it("leaves the route's own files alone, so stack frames keep their source", () => {
    const frame = "webpack://_N_E/./app/[locale]/draft-preview/[token]/DraftPreviewClient.jsx";
    expect(redactClaimPath(frame)).toBe(frame);
  });

  it("is scrubbed out of a whole event", () => {
    const event = {
      request: { url: `/he/draft-preview/${TOKEN}` },
      breadcrumbs: [{ category: "fetch", data: { url: `/api/producer-preview/${TOKEN}` } }],
    };
    scrubClaimTokens(event);
    expect(JSON.stringify(event)).not.toContain(TOKEN);
  });
});

/**
 * MEH-3896 — the short links. /v/<code> stays in the address while the
 * preview is open; /c/<code> is in the first page view before ClaimClient
 * swaps it to /claim. The code is 12 base62 characters.
 */
describe("short preview and claim links", () => {
  const CODE = "K7m2Qx9aPbR4";
  it.each([
    [`https://mehamakor.co.il/v/${CODE}`, "https://mehamakor.co.il/v/[token]"],
    [`https://mehamakor.co.il/c/${CODE}`, "https://mehamakor.co.il/c/[token]"],
    [`/en/v/${CODE}?utm=x`, "/en/v/[token]?utm=x"],
    [`/api/producer-preview/${CODE}`, "/api/producer-preview/[token]"],
    [`/login?redirect=%2Fhe%2Fc%2F${CODE}`, "/login?redirect=%2Fhe%2Fc%2F[token]"],
  ])("%s", (input, expected) => {
    expect(redactClaimPath(input)).toBe(expected);
  });

  it("redacts the request the sign-up link makes (MEH-4467)", () => {
    expect(redactClaimPath("GET /register/producer/prefill/a-b_c failed")).toBe("GET /register/producer/prefill/[token] failed");
  });

  it.each([
    "webpack://_N_E/./app/[locale]/v/[token]/page.js",
    "webpack://_N_E/./app/[locale]/c/[token]/page.js",
    // 13 characters: not a code, a word.
    "/c/abcdefghijklm",
    // A business slug that merely starts with a 12-letter word.
    "/v/abcdefghijkl-bakery",
  ])("leaves %s alone", (value) => {
    expect(redactClaimPath(value)).toBe(value);
  });
});

/**
 * MEH-4467 — what someone searched for stays on the site: PostHog, Sentry and
 * Speed Insights all send through this scrub.
 */
describe("search words in the address", () => {
  const WORDS = "%D7%9C%D7%97%D7%9D+%D7%9E%D7%97%D7%9E%D7%A6%D7%AA";
  it.each([
    [`https://mehamakor.co.il/producers?q=${WORDS}`, "https://mehamakor.co.il/producers?q=[search]"],
    [`/en/producers?city=x&q=${WORDS}&sort=new#top`, "/en/producers?city=x&q=[search]&sort=new#top"],
    ["/producers?q=לחם&city=חיפה", "/producers?q=[search]&city=חיפה"],
    // The same words on a result's card link, and on /recommend.
    [`/producer/x?from=search&st=${WORDS}`, "/producer/x?from=search&st=[search]"],
    [`/recommend?name=${WORDS}&city=x`, "/recommend?name=[search]&city=x"],
    ["/api/admin/users?page=2&search=dana@example.com", "/api/admin/users?page=2&search=[search]"],
    ["/login?redirect=%2Fadmin%3Fsearch%3Ddana%26page%3D2", "/login?redirect=%2Fadmin%3Fsearch%3D[search]%26page%3D2"],
    ['button[aria-label="להסיר את החיפוש לחם"][type="button"]', 'button[aria-label][type="button"]'],
    // Sentry's request.query_string and the span's http.query.
    [`q=${WORDS}&page=2`, "q=[search]&page=2"],
    [`/login?redirect=%2Fproducers%3Fq%3D${WORDS}%26city%3Dx`, "/login?redirect=%2Fproducers%3Fq%3D[search]%26city%3Dx"],
  ])("%s", (input, expected) => {
    expect(redactClaimPath(input)).toBe(expected);
  });

  it.each(["/producers?q=", "/producers?faq=1&seq=2&first=3&surname=4", "/producers?city=q", "FAQ=1"])("leaves %s alone", (value) => {
    expect(redactClaimPath(value)).toBe(value);
  });

  it("is scrubbed out of a whole Sentry event", () => {
    const event = {
      request: { url: `/producers?q=${WORDS}`, query_string: `q=${WORDS}`, headers: { Referer: `/?q=${WORDS}`, "next-router-state-tree": `%5B%22q%22%3A%22${WORDS}%22%5D` } },
      breadcrumbs: [{ category: "fetch", data: { url: `/api/producers?limit=20&q=${WORDS}` } }],
      spans: [{ data: { "http.query": `?q=${WORDS}` } }],
    };
    scrubClaimTokens(event);
    expect(JSON.stringify(event)).not.toContain(WORDS);
  });
});
