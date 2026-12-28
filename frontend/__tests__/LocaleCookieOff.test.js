/**
 * MEH-4280: the site sends no NEXT_LOCALE cookie. It was never read
 * (localeDetection is off) and it went out without `Secure`, which failed the
 * Mozilla Observatory cookie test.
 *
 * Runs next-intl's own cookie step (the function its middleware calls, at
 * middleware.js:157) with the site's real routing config. The deep import is
 * on purpose: the package's middleware entry imports "next/server", which
 * Node's ESM resolver cannot load outside a Next build, so the other
 * middleware tests stub next-intl whole (MiddlewareAgentLinks.test.js).
 */
import { describe, it, expect } from "vitest";
import { routing } from "@/i18n/routing";
import { receiveRoutingConfig } from "../node_modules/next-intl/dist/esm/development/routing/config.js";
import syncCookie from "../node_modules/next-intl/dist/esm/development/middleware/syncCookie.js";

// A document request for /en from a Hebrew browser with no cookie yet: the
// case where next-intl writes the cookie when the cookie is on.
const cookiesSetFor = (config, locale) => {
  const set = [];
  const request = {
    headers: new Headers({ "accept-language": "he-IL,he;q=0.9", "sec-fetch-dest": "document" }),
    cookies: { has: () => false, get: () => undefined },
    nextUrl: { basePath: "" },
  };
  const response = { cookies: { set: (name, value, attrs) => set.push({ name, value, attrs }) } };
  syncCookie(request, response, locale, receiveRoutingConfig(config));
  return set;
};

describe("locale cookie (MEH-4280)", () => {
  it("control: with the cookie on, next-intl sets NEXT_LOCALE=en", () => {
    expect(cookiesSetFor({ ...routing, localeCookie: true }, "en")).toEqual([
      expect.objectContaining({ name: "NEXT_LOCALE", value: "en" }),
    ]);
  });

  it("the site's routing sets no cookie for /en", () => {
    expect(cookiesSetFor(routing, "en")).toEqual([]);
  });

  // The client side (navigation/shared/syncLocaleCookie.js, used by Link and
  // the router on a language switch) reads the same resolved value and writes
  // nothing when it is false.
  it("the resolved config turns the cookie off for the client router too", () => {
    expect(receiveRoutingConfig(routing).localeCookie).toBe(false);
  });
});
