/**
 * MEH-4467 — a request about her account that answers by email names the
 * page's language, so the email comes in it (backend/app/services/auth_emails.py).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import api from "../lib/api.js";

const EMAILS = [
  ["post", "/auth/register"],
  ["post", "/auth/google"],
  ["post", "/auth/apple"],
  ["post", "/auth/forgot-password"],
  ["post", "/auth/reset-password"],
  ["post", "/auth/resend-verify"],
  ["post", "/auth/me/delete"],
  ["patch", "/users/me"],
  ["patch", "/users/me/password"],
];

let went;
let adapter;
beforeEach(() => {
  went = [];
  adapter = api.defaults.adapter;
  api.defaults.adapter = async (config) => {
    went.push(config);
    return { status: 200, statusText: "OK", headers: {}, config, data: {} };
  };
});
afterEach(() => {
  api.defaults.adapter = adapter;
  window.history.replaceState(null, "", "/");
});

const at = (path) => window.history.replaceState(null, "", path);

describe("the language of an account email", () => {
  it("the list is the server's: every route about the account that reads ?locale=", () => {
    const { paths } = JSON.parse(readFileSync(resolve(__dirname, "../../backend/openapi.json"), "utf8"));
    const reads = Object.entries(paths).flatMap(([path, methods]) =>
      Object.entries(methods)
        .filter(([, route]) => route.parameters?.some((p) => p.in === "query" && p.name === "locale"))
        .map(([method]) => `${method} ${path}`),
    );
    // The one that saves the language, and sends no email: lib/account-locale.js names it itself.
    const saves = "put /users/me/locale";
    expect(reads).toContain(saves);
    const account = reads.filter((route) => / \/(auth|users)\//.test(route) && route !== saves);
    expect(account.toSorted()).toEqual(EMAILS.map((email) => email.join(" ")).toSorted());
  });

  it.each(EMAILS)("%s %s from /en asks for English", async (method, url) => {
    at("/en/settings");
    await api[method](url, {});
    expect(went[0].params).toEqual({ locale: "en" });
  });

  it.each(["/", "/settings", "/he/settings", "/enable"])("from %s nothing is added", async (path) => {
    at(path);
    await api.post("/auth/register", {});
    expect(went[0].params).toBeUndefined();
  });

  it("keeps what the request already carries", async () => {
    at("/en");
    await api.post("/auth/register", {}, { params: { a: 1 }, headers: { "X-Check": "t" } });
    expect(went[0].params).toEqual({ a: 1, locale: "en" });
    expect(String(went[0].headers["X-Check"])).toBe("t");
  });

  it("leaves a read and any other request alone", async () => {
    at("/en");
    await api.get("/users/me");
    await api.post("/auth/login", {});
    expect(went.map((config) => config.params)).toEqual([undefined, undefined]);
  });
});
