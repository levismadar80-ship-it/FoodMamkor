/**
 * MEH-4467 — every 404 carried the whole message catalogue (248 KB of HTML,
 * admin and dashboard strings included). It now carries the root set the
 * locale layout ships, which holds what the header, footer and message read.
 */
import { describe, it, expect, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("next-intl/server", () => ({
  getLocale: async () => "he",
  getMessages: async () => he,
  getTranslations: async () => (k) => k,
}));
vi.mock("../app/globals.css", () => ({}));
vi.mock("../app/fonts", () => ({ FONT_VARIABLES: "" }));

/** Whether an element of `type` is anywhere in the returned tree. */
function holds(node, type) {
  if (!node || typeof node !== "object") return false;
  return node.type === type || [node.props?.children].flat().some((child) => holds(child, type));
}

/** The provider element in the tree the async content returns. */
function findProvider(node) {
  if (!node || typeof node !== "object") return null;
  if (node.type === NextIntlClientProvider) return node;
  return [node.props?.children].flat().map(findProvider).find(Boolean) ?? null;
}

describe("global 404 messages", () => {
  it("sends the root set, never the admin or dashboard strings", async () => {
    const { default: GlobalNotFound } = await import("@/app/global-not-found");
    const html = GlobalNotFound();
    const body = [html.props.children].flat().find((el) => el.type === "body");
    const content = body.props.children.props.children.type;
    const provider = findProvider(await content());
    const sent = Object.keys(provider.props.messages);
    expect(sent).toEqual(expect.arrayContaining(["errors", "nav", "footer", "search", "common"]));
    expect(sent).not.toContain("admin");
    expect(sent).not.toContain("dashboard");
  });

  it("holds the assistant, which its header button opens (MEH-4821)", async () => {
    const { default: GlobalNotFound } = await import("@/app/global-not-found");
    const { default: ChatWidgetLazy } = await import("@/components/ChatWidgetLazy");
    const body = [GlobalNotFound().props.children].flat().find((el) => el.type === "body");
    expect(holds(await body.props.children.props.children.type(), ChatWidgetLazy)).toBe(true);
  });

  it("holds the cookie bar, which the footer's «הגדרות עוגיות» opens (MEH-4821)", async () => {
    const { default: GlobalNotFound } = await import("@/app/global-not-found");
    const { default: CookieBanner } = await import("@/components/CookieBanner");
    const body = [GlobalNotFound().props.children].flat().find((el) => el.type === "body");
    expect(holds(await body.props.children.props.children.type(), CookieBanner)).toBe(true);
  });
});
