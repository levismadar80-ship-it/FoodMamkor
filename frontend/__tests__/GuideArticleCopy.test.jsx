/**
 * MEH-2772 — the guide shell's eyebrow, byline and back link come from
 * messages/{he,en}.json (guides.article), and the eyebrow addresses business
 * owners gender-neutrally (ADR-037): «לבעלי עסקים», not «לבעלות עסק».
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { heFmt } from "./helpers/he-format";

const h = vi.hoisted(() => ({ messages: null, locale: "he" }));
vi.mock("next-intl/server", () => ({
  getLocale: async () => h.locale,
  getTranslations: async (ns) => createTranslator({ locale: h.locale, messages: h.messages, namespace: ns }),
}));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, ...p }) => <a href={href} {...p}>{children}</a> }));

const support = vi.hoisted(() => ({ NEXT_PUBLIC_SUPPORT_PHONE: /** @type {string | undefined} */ ("972501112233") }));
vi.mock("@/lib/env", async (orig) => ({ ...(await orig()), env: support }));
afterEach(() => { support.NEXT_PUBLIC_SUPPORT_PHONE = "972501112233"; });

import GuideArticle from "@/components/GuideArticle";

async function renderGuide(locale, messages, blocks = []) {
  h.locale = locale;
  h.messages = messages;
  const ui = await GuideArticle({ title: "T", subtitle: null, readMinutes: 4, blocks });
  return render(ui);
}

describe("GuideArticle shell copy", () => {
  it("he: neutral eyebrow with the minutes, byline and back link from messages", async () => {
    await renderGuide("he", he);
    expect(screen.getByText("מדריך לבעלי עסקים · קריאה של כ-4 דקות")).toBeTruthy();
    expect(screen.queryByText(/לבעלות עסק/)).toBeNull();
    expect(screen.getByText(he.guides.article.back)).toBeTruthy();
    expect(screen.getByText("צוות מהמקור")).toBeTruthy();
    expect(screen.queryByText(/ספיר|טופז/)).toBeNull();
  });

  it("en: the shell is English, not Hebrew", async () => {
    await renderGuide("en", en);
    expect(screen.getByText(heFmt(en.guides.article.eyebrow, { minutes: 4 }, "en"))).toBeTruthy();
    expect(screen.getByText(en.guides.article.back)).toBeTruthy();
    expect(screen.queryByText("חזרה למדריכים")).toBeNull();
    expect(screen.getByText("The Mehamakor team")).toBeTruthy();
  });

  // MEH-4405 (Sapir 7/12): every guide ends with a way to ask the team for help.
  it.each([["he", he], ["en", en]])("%s: a help line with a WhatsApp link to the support number", async (locale, messages) => {
    await renderGuide(locale, messages);
    expect(screen.getByTestId("guide-help").textContent).toContain(messages.guides.article.help_text);
    const link = screen.getByTestId("guide-help-whatsapp");
    expect(link.textContent).toBe(`${messages.guides.article.help_link} (${messages.a11y.new_window})`);
    expect(link.getAttribute("href")).toBe("https://wa.me/972501112233");
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it("no support number configured: no help line, never a made-up number (MEH-4467)", async () => {
    support.NEXT_PUBLIC_SUPPORT_PHONE = undefined;
    await renderGuide("he", he);
    expect(screen.getByText(he.guides.article.back)).toBeTruthy();
    expect(screen.queryByTestId("guide-help")).toBeNull();
  });

  // MEH-4405: a `link` block opens a page outside the site (WhatsApp's own help).
  it("a link block renders its text as an external link to its href", async () => {
    await renderGuide("he", he, [{ type: "link", key: "b1", text: "עמוד העזרה", href: "https://faq.whatsapp.com/1" }]);
    const a = screen.getByText("עמוד העזרה").closest("a");
    expect(a.getAttribute("href")).toBe("https://faq.whatsapp.com/1");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.textContent).toContain(he.a11y.new_window);
  });
});
