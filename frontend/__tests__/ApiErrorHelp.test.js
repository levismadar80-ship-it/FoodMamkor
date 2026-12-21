/**
 * MEH-1943 — Stripe-style error help: kind, incident ref, guide link.
 * The stub `t` returns the key (and the ref) so each test asserts WHICH copy
 * the mapper picked.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  errorKind,
  errorRef,
  errorHelpAction,
  errorMessage,
  showErrorToast,
} from "../lib/errors";
import { ERROR_GUIDES, guideHrefForCode } from "../lib/api-error-help";
import { showToast } from "../lib/toast";
import he from "../messages/he.json";

vi.mock("../lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const t = (key, values) => (values?.ref ? `${key}:${values.ref}` : key);
const resp = (status, extra = {}) => ({ response: { status, ...extra } });
const RID = "0f1e2d3c4b5a69788796a5b4c3d2e1f0";

afterEach(() => vi.clearAllMocks());

describe("errorKind", () => {
  it.each([
    [{ message: "Network Error" }, "connection"],
    [resp(401), "auth"],
    [resp(429), "rate_limit"],
    [resp(500), "server"],
    [resp(503), "server"],
    [resp(400), "invalid_request"],
    [resp(404), "invalid_request"],
    [resp(422), "invalid_request"],
  ])("%j → %s", (err, kind) => {
    expect(errorKind(err)).toBe(kind);
  });
});

describe("errorRef", () => {
  it("takes the first 8 characters of X-Request-ID on a 5xx", () => {
    expect(errorRef(resp(500, { headers: { "x-request-id": RID } }))).toBe(
      "0f1e2d3c"
    );
  });

  it("reads an AxiosHeaders-style get()", () => {
    const headers = { get: (h) => (h === "x-request-id" ? RID : undefined) };
    expect(errorRef(resp(502, { headers }))).toBe("0f1e2d3c");
  });

  it("is null on a 4xx even when the header is there", () => {
    expect(errorRef(resp(409, { headers: { "x-request-id": RID } }))).toBeNull();
  });

  it("is null when the header is missing or too short", () => {
    expect(errorRef(resp(500, { headers: {} }))).toBeNull();
    expect(errorRef(resp(500, { headers: { "x-request-id": "ab" } }))).toBeNull();
  });
});

describe("errorMessage on a 5xx", () => {
  it("shows the incident code when the server sent a request id", () => {
    expect(
      errorMessage(resp(500, { headers: { "x-request-id": RID } }), t)
    ).toBe("mapper.server_ref:0f1e2d3c");
  });

  it("falls back to the plain line without one", () => {
    expect(errorMessage(resp(500), t)).toBe("mapper.server");
  });

  it("the Hebrew line names the code", () => {
    expect(he.error.mapper.server_ref).toContain("{ref}");
  });
});

describe("errorHelpAction", () => {
  const coded = (code) =>
    resp(409, { data: { detail: { code, message: "x", params: {} } } });

  it("links a mapped code to its guide", () => {
    expect(errorHelpAction(coded("rescue_paid_mark_needs_prepay"), t)).toEqual({
      label: "mapper.guide.getting_paid",
      href: "/about/for-businesses/guides/getting-paid",
    });
  });

  it("is null for an unmapped code, a string detail and no detail", () => {
    expect(errorHelpAction(coded("forbidden"), t)).toBeNull();
    expect(errorHelpAction(resp(400, { data: { detail: "טקסט" } }), t)).toBeNull();
    expect(errorHelpAction(resp(500), t)).toBeNull();
  });

  it("showErrorToast passes the link as the toast action", () => {
    showErrorToast(coded("rescue_paid_mark_needs_prepay"), t);
    expect(showToast.error).toHaveBeenCalledWith(expect.any(String), {
      action: {
        label: "mapper.guide.getting_paid",
        href: "/about/for-businesses/guides/getting-paid",
      },
    });
  });

  it("showErrorToast adds no action when no guide fits", () => {
    showErrorToast(resp(500), t);
    expect(showToast.error).toHaveBeenCalledWith("mapper.server");
  });
});

describe("ERROR_GUIDES map", () => {
  const guidesDir = path.join(
    __dirname,
    "../app/[locale]/about/for-businesses/guides"
  );

  it("is not empty", () => {
    expect(Object.keys(ERROR_GUIDES).length).toBeGreaterThan(0);
  });

  it.each(Object.entries(ERROR_GUIDES))(
    "%s has error copy and its guide %s is a real page",
    (code, slug) => {
      expect(he.error.api[code]).toBeTruthy();
      expect(he.error.mapper.guide[slug.replace(/-/g, "_")]).toBeTruthy();
      expect(fs.existsSync(path.join(guidesDir, slug, "page.js"))).toBe(true);
      expect(guideHrefForCode(code)).toBe(
        `/about/for-businesses/guides/${slug}`
      );
    }
  );

  it("an unknown or empty code has no guide", () => {
    expect(guideHrefForCode("no_such_code")).toBeNull();
    expect(guideHrefForCode(null)).toBeNull();
  });
});
