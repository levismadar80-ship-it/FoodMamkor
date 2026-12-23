// MEH-4783: the page a shared favourites link opens. A dead link is a 404, an
// emptied list is a live page, and an API failure is an error, never «stopped».
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import he from "@/messages/he.json";
import { redactClaimPath } from "@/lib/claim-token";
import { replayAllowed } from "@/lib/sentry-replay-gate";
import { serverFetch } from "@/lib/server-fetch";

vi.mock("@/lib/server-fetch", () => ({ serverFetch: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
const lookup = (ns) => (key) => `${ns}.${key}`.split(".").reduce((o, k) => o?.[k], he) ?? key;
vi.mock("next-intl/server", () => ({
  getTranslations: async ({ namespace }) => lookup(namespace),
  setRequestLocale: () => {},
}));
vi.mock("@/components/ProducerCard", () => ({ default: ({ producer }) => <article>{producer.name}</article> }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children, href }) => <a href={href}>{children}</a> }));

const { default: Page, generateMetadata } = await import("@/app/[locale]/favorites/shared/[token]/page");

const TOKEN = "t".repeat(22);
const params = (token = TOKEN) => ({ params: Promise.resolve({ locale: "he", token }) });
const answer = (businesses) => ({ ok: true, status: 200, json: async () => ({ businesses }) });
const business = (n) => ({ id: `0000000${n}-0000-4000-8000-000000000000`, name: `עסק ${n}` });

beforeEach(() => vi.clearAllMocks());

describe("/favorites/shared/[token]", () => {
  it("is read fresh every time, so a stopped link dies at once", async () => {
    serverFetch.mockResolvedValue(answer([]));
    await Page(params());
    expect(serverFetch.mock.calls[0][0]).toContain(`/shared-favorites/${TOKEN}`);
    expect(serverFetch.mock.calls[0][1]).toEqual({ cache: "no-store" });
  });

  it("an emptied list is a live page that says it is empty", async () => {
    serverFetch.mockResolvedValue(answer([]));
    render(await Page(params()));
    expect(screen.getByText(he.favorites.shared.empty_title)).toBeTruthy();
    expect(screen.queryByText(he.favorites.shared.intro)).toBeNull();
  });

  it.each([1, 3])("shows %i businesses", async (n) => {
    serverFetch.mockResolvedValue(answer(Array.from({ length: n }, (_, i) => business(i + 1))));
    render(await Page(params()));
    expect(screen.getAllByRole("article")).toHaveLength(n);
    expect(screen.queryByText(he.favorites.shared.empty_title)).toBeNull();
  });

  it("a stopped link is a 404, and a malformed one never reaches the API", async () => {
    serverFetch.mockResolvedValue({ ok: false, status: 404 });
    await expect(Page(params())).rejects.toThrow("NOT_FOUND");
    serverFetch.mockClear();
    await expect(Page(params("../me"))).rejects.toThrow("NOT_FOUND");
    expect(serverFetch).not.toHaveBeenCalled();
  });

  it("an API failure is an error, not a stopped link", async () => {
    serverFetch.mockResolvedValue({ ok: false, status: 503 });
    await expect(Page(params())).rejects.toThrow("503");
  });

  it("stays out of search, and the token is in no tag", async () => {
    const meta = await generateMetadata(params());
    expect(meta.robots).toEqual({ index: false, follow: false });
    expect(meta.referrer).toBe("no-referrer");
    expect(JSON.stringify(meta)).not.toContain(TOKEN);
  });
});

describe("the token stays out of telemetry", () => {
  it.each([
    [`/favorites/shared/${TOKEN}`, "/favorites/shared/[token]"],
    [`https://x.co/en/favorites/shared/${TOKEN}?a=1`, "https://x.co/en/favorites/shared/[token]?a=1"],
    [`/login?redirect=%2Ffavorites%2Fshared%2F${TOKEN}`, "/login?redirect=%2Ffavorites%2Fshared%2F[token]"],
    // 23 characters is a file name, not a link we made: the look-ahead leaves it.
    [`/favorites/shared/${TOKEN}x`, `/favorites/shared/${TOKEN}x`],
    [`https://api/shared-favorites/${TOKEN}`, "https://api/shared-favorites/[token]"],
  ])("%s", (from, to) => expect(redactClaimPath(from)).toBe(to));

  it("leaves the page's own files alone, and records no replay there", () => {
    const file = "favorites/shared/[token]/page-0123456789abcdef.js";
    expect(redactClaimPath(file)).toBe(file);
    expect(replayAllowed(`/favorites/shared/${TOKEN}`, true)).toBe(false);
    expect(replayAllowed(`/login?redirect=%2Ffavorites%2Fshared%2F${TOKEN}`, true)).toBe(false);
    expect(replayAllowed("/login?redirect=%2Ffavorites", true)).toBe(true);
    expect(replayAllowed("/favorites", true)).toBe(true);
  });
});
