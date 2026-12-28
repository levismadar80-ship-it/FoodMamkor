/**
 * Module:   MessagesRedirect tests
 * Purpose:  /messages sends an old link to the shopper questions on /about, in
 *           the visitor's own language. PublicPageReachabilityGuard only checks
 *           that the page calls redirect(), not where to.
 * Related:  app/[locale]/messages/page.js
 */
import { describe, expect, it, vi } from "vitest";

const redirect = vi.hoisted(() => vi.fn());
vi.mock("@/i18n/navigation", () => ({ redirect }));

import MessagesRedirect from "@/app/[locale]/messages/page";

describe("/messages", () => {
  it.each(["he", "en"])("redirects to the questions on /about (%s)", async (locale) => {
    redirect.mockClear();
    await MessagesRedirect({ params: Promise.resolve({ locale }) });
    expect(redirect).toHaveBeenCalledExactlyOnceWith({ href: "/about#faq", locale });
  });
});
