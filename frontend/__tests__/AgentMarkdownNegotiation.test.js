// @ts-check
/**
 * MEH-2109 (Ora scan 09/12, 72/100): an agent that asks a page for Markdown
 * gets the page's Markdown twin at the same URL (`markdown-negotiation`,
 * `agent-ua-markdown`), and every page /llms.txt lists, /mcp and each
 * business have a twin (`markdown-url-fallback`).
 *
 * DISCRIMINATION: before this change the middleware rewrote nothing on
 * Accept: text/markdown, and /agent-md answered 404 for mcp, events and a
 * business slug, so every "→ twin" and "200" case below was red. The browser
 * and real-route cases are the controls that stop "rewrite everything".
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTranslator } from "next-intl";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

vi.mock("next-intl/middleware", () => ({
  default: () => () => ({ headers: new Headers(), __intl: true }),
}));
const rewrite = vi.fn((url) => ({ __rewrite: true, url: String(url), headers: new Headers() }));
vi.mock("next/server", () => ({
  NextResponse: { rewrite: (url) => rewrite(url), next: () => ({ __next: true, headers: new Headers() }) },
}));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (/** @type {{ locale: string, namespace?: string }} */ o) =>
    createTranslator({ locale: o.locale, messages: o.locale === "en" ? en : he, namespace: o.namespace }),
}));
/** @type {any[]} */
const CATALOG = [
  { id: "u1", slug: "honey-farm", name: "משק הדבש", short_description: "דבש מהכוורת", city: "תל אביב-יפו", categories: [{ slug: "honey" }] },
  { id: "u2", slug: "bakery", name: "מאפייה", short_description: "", city: "חיפה", categories: [] },
];
// The public list leaves out a business on vacation; its page stays open.
const OUTSIDE_CATALOG = [{ id: "u9", slug: "on-break", name: "משק בחופשה", city: "חיפה", categories: [], availability_state: "on_vacation" }];
let catalogDown = false;
vi.mock("@/lib/catalog-for-cache", () => ({ catalogForCache: async () => (catalogDown ? null : CATALOG) }));
// MEH-4735: a business twin reads GET /producers/by-slug/<slug>, as its page does.
/** @type {{ status: number, extra: any, throws: boolean }} */
const detail = { status: 200, extra: {}, throws: false };
const serverFetch = vi.fn(async (/** @type {string} */ url) => {
  if (detail.throws) throw new TypeError("fetch failed");
  const slug = decodeURIComponent(url.split("/producers/by-slug/")[1]);
  const row = [...CATALOG, ...OUTSIDE_CATALOG].find((p) => p.slug === slug);
  if (!row) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: detail.status === 200, status: detail.status, json: async () => ({ ...row, ...detail.extra }) };
});
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (/** @type {string} */ url) => serverFetch(url) }));

import middleware from "@/middleware";
import { wantsMarkdown, markdownTwinPath, LISTED_PAGES } from "@/lib/md-twins";
import { GET } from "@/app/agent-md/[...path]/route";
import { formatAiAssistants } from "@/lib/ai-assistants";

/** @param {string} pathname @param {Record<string, string>} headers */
function req(pathname, headers = {}, method = "GET") {
  return { method, url: `https://mehamakor.co.il${pathname}`, nextUrl: { pathname }, headers: new Headers(headers) };
}
const BROWSER = { accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" };
const MD = { accept: "text/markdown" };

describe("wantsMarkdown", () => {
  it.each([
    ["Accept: text/markdown", "GET", "text/markdown", "", true],
    ["markdown preferred over html", "GET", "text/markdown, text/html;q=0.5", "", true],
    ["html preferred over markdown", "GET", "text/html, text/markdown;q=0.5", "", false],
    ["markdown with q=0", "GET", "text/markdown;q=0", "", false],
    ["a browser", "GET", BROWSER.accept, "Mozilla/5.0", false],
    ["Claude-User with */*", "GET", "*/*", "Mozilla/5.0 (compatible; Claude-User/1.0)", true],
    ["ChatGPT-User with no Accept", "GET", "", "ChatGPT-User/1.0", true],
    ["ChatGPT-User asking for html", "GET", "text/html", "ChatGPT-User/1.0", false],
    ["a crawler UA (GPTBot) with */*", "GET", "*/*", "GPTBot/1.1", false],
    ["POST with text/markdown", "POST", "text/markdown", "", false],
    ["HEAD with text/markdown", "HEAD", "text/markdown", "", true],
  ])("%s → %s", (_l, method, accept, ua, expected) => {
    expect(wantsMarkdown(method, accept, ua)).toBe(expected);
  });
});

describe("markdownTwinPath", () => {
  it.each([
    ["/", "/index.md"],
    ["/en", "/index.md"],
    ["/about", "/agent-md/about"],
    ["/en/mcp", "/agent-md/en/mcp"],
    ["/events", "/agent-md/events"],
    ["/honey-farm", "/agent-md/honey-farm"],
    ["/%D7%9E%D7%A9%D7%A7", "/agent-md/%D7%9E%D7%A9%D7%A7"],
    ["/login", null],
    ["/oauth/authorize", null],
    ["/admin", null],
    ["/producer/dashboard", null],
    ["/producers/region/north", null],
  ])("%s → %s", (path, expected) => {
    expect(markdownTwinPath(path)).toBe(expected);
  });

  it("reads every page /llms.txt lists (anchored to lib/llms-txt.json)", () => {
    expect(LISTED_PAGES.size).toBeGreaterThanOrEqual(10);
    expect(LISTED_PAGES.has("events")).toBe(true);
    expect(LISTED_PAGES.has("about/for-businesses")).toBe(true);
  });
});

describe("the middleware", () => {
  beforeEach(() => rewrite.mockClear());

  it("rewrites an agent's Markdown request to the twin, with Vary: Accept", async () => {
    const res = /** @type {any} */ (await middleware(/** @type {any} */ (req("/about", MD))));
    expect(rewrite).toHaveBeenCalledTimes(1);
    expect(res.url).toBe("https://mehamakor.co.il/agent-md/about");
    expect(res.headers.get("vary")).toBe("Accept, User-Agent");
  });

  it("rewrites an assistant's */* fetch by its User-Agent", async () => {
    const res = /** @type {any} */ (await middleware(/** @type {any} */ (req("/events", { accept: "*/*", "user-agent": "Claude-User/1.0" }))));
    expect(res.url).toBe("https://mehamakor.co.il/agent-md/events");
  });

  it("sends the home page to /index.md", async () => {
    const res = /** @type {any} */ (await middleware(/** @type {any} */ (req("/", MD))));
    expect(res.url).toBe("https://mehamakor.co.il/index.md");
  });

  it("leaves a browser on the HTML page, and marks it Vary: Accept", async () => {
    const res = /** @type {any} */ (await middleware(/** @type {any} */ (req("/about", BROWSER))));
    expect(rewrite).not.toHaveBeenCalled();
    expect(res.__intl).toBe(true);
    expect(res.headers.get("vary")).toBe("Accept");
  });
});

/** @param {string} path */
async function twin(path) {
  const res = await GET(new Request(`https://mehamakor.co.il/${path}.md`), {
    params: Promise.resolve({ path: path.split("/") }),
  });
  return { res, body: await res.text() };
}

describe("the new twins", () => {
  it("/mcp.md carries the docs page's sections and the server addresses", async () => {
    const { res, body } = await twin("mcp");
    expect(res.status).toBe(200);
    expect(body.startsWith(`# ${he.mcp_docs.heading.replace("{assistants}", formatAiAssistants("he"))}\n`)).toBe(true);
    expect(body).toContain(`## ${he.mcp_docs.sections.technical.title}`);
    expect(body).toContain("- `search_businesses`: ");
    expect(body).toContain("https://mehamakor.co.il/api/mcp\n");
    expect(body).toContain("https://mehamakor.co.il/api/mcp/owner");
    expect(body).not.toMatch(/<\/?(ui|code|privacy)>/);
  });

  it("/en/mcp.md is English", async () => {
    const { body } = await twin("en/mcp");
    expect(body.startsWith(`# ${en.mcp_docs.heading.replace("{assistants}", formatAiAssistants("en"))}\n`)).toBe(true);
  });

  it("/events.md is the page's line in /llms.txt and its URL", async () => {
    const { res, body } = await twin("events");
    const page = /** @type {{ title: string, about: string }} */ (LISTED_PAGES.get("events"));
    expect(res.status).toBe(200);
    expect(body).toContain(`# ${page.title}`);
    expect(body).toContain(page.about);
    expect(body).toContain("https://mehamakor.co.il/events");
  });

  it("/producers.md lists the businesses", async () => {
    const { body } = await twin("producers");
    expect(body).toContain("- [משק הדבש](https://mehamakor.co.il/honey-farm): דבש מהכוורת · תל אביב-יפו");
    expect(body).toContain("- [מאפייה](https://mehamakor.co.il/bakery): חיפה");
  });

  it("/<slug>.md is the business, with its category name and the MCP tool", async () => {
    const { res, body } = await twin("honey-farm");
    expect(res.status).toBe(200);
    expect(body.startsWith("# משק הדבש\n")).toBe(true);
    expect(body).toContain(`- ${he.category_names.honey}`);
    expect(body).toContain("- https://mehamakor.co.il/honey-farm");
    expect(body).toContain("`get_business` (slug `honey-farm`)");
  });

  it("a Hebrew slug, decoded by Next, finds its business", async () => {
    CATALOG.push({ id: "u3", slug: "משק", name: "משק עברי", short_description: "# not a heading", city: "", categories: [] });
    const { res, body } = await twin("משק");
    CATALOG.pop();
    expect(res.status).toBe(200);
    expect(body).toContain("\\# not a heading");
  });

  it("/<slug>.md carries the page's products and prices, which the catalog row lacks (MEH-4735)", async () => {
    detail.extra = { products: [{ name: "דבש אבוקדו", price_min: "45.00", price_max: "45.00", price_unit: "jar" }] };
    const { body } = await twin("honey-farm");
    detail.extra = {};
    expect(body).toMatch(/- דבש אבוקדו: 45\u00a0₪ לצנצנת\n/);
  });

  it.each([404, 410])("a business the API answers %i for is a 404", async (status) => {
    detail.status = status;
    const { res } = await twin("honey-farm");
    detail.status = 200;
    expect(res.status).toBe(404);
  });

  it.each([
    ["answers 500", { status: 500, throws: false }],
    ["does not answer", { status: 200, throws: true }],
  ])("when the business read %s the twin is 503, not a half-empty 200", async (_name, state) => {
    Object.assign(detail, state);
    const { res } = await twin("honey-farm");
    Object.assign(detail, { status: 200, throws: false });
    expect(res.status).toBe(503);
  });

  it("a business on vacation, absent from the catalog, has a twin that says so (MEH-4735)", async () => {
    const { res, body } = await twin("on-break");
    expect(res.status).toBe(200);
    expect(body).toContain("# משק בחופשה");
    expect(body).toContain(he.producer.detail.header.status.vacation_no_date);
  });

  it("an unknown slug answers the Markdown 404", async () => {
    const { res, body } = await twin("no-such-business");
    expect(res.status).toBe(404);
    expect(body.startsWith(`# ${he.errors.not_found.heading}\n`)).toBe(true);
  });
});

describe("when the catalog API is down", () => {
  it("a business twin answers 503, not «not found»", async () => {
    catalogDown = true;
    const { res } = await twin("honey-farm-down");
    catalogDown = false;
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  // The leak probe (e2e flow 23) got 503 for these on 22/12, when staging's
  // catalog was slow: a repo file name was looked up as a business.
  it.each(["CLAUDE", "AGENTS", "HANDOFF", "ROADMAP"])("/%s.md is a 404 without asking for the catalog", async (name) => {
    catalogDown = true;
    const { res } = await twin(name);
    catalogDown = false;
    expect(res.status).toBe(404);
  });
});
