/**
 * MEH-2109 (Sapir 11/12): on /mcp the server address split mid-word on a phone
 * («owne» / «r») because its box used `break-all`. The box now offers a line
 * break only before a "/" of the path, and the /mcp.md twin points the
 * «שאלות ותקלות» section at the contact page, not a mailto.
 *
 * DISCRIMINATION: the old box rendered the address as one text node with no
 * <wbr> and `break-all` (the render cases go red on it); the old twin listed
 * `mailto:` under the contact section (the twin case goes red on it).
 */
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import he from "../messages/he.json";
import en from "../messages/en.json";
import ServerUrl, { urlParts } from "@/components/mcp/ServerUrl";
import { buildMcpMd } from "@/lib/agent-twins";

const OWNER = "https://mehamakor.co.il/api/mcp/owner";

describe("urlParts", () => {
  it.each([
    [OWNER, ["https://mehamakor.co.il", "/api", "/mcp", "/owner"]],
    ["https://mehamakor.co.il/api/mcp", ["https://mehamakor.co.il", "/api", "/mcp"]],
    ["https://mehamakor.co.il", ["https://mehamakor.co.il"]],
  ])("%s", (url, parts) => {
    expect(urlParts(url)).toEqual(parts);
    expect(urlParts(url).join("")).toBe(url);
  });
});

describe("ServerUrl", () => {
  it("offers a break only before each / of the path, and keeps the copied text whole", () => {
    const { getByTestId } = render(<ServerUrl url={OWNER} testId="u" />);
    const box = getByTestId("u");
    expect(box.textContent).toBe(OWNER);
    // The text that follows each <wbr> is where a line may start.
    const starts = [...box.querySelectorAll("wbr")].map((w) => w.nextSibling?.textContent);
    expect(starts).toEqual(["/api", "/mcp", "/owner"]);
    // `break-all` would let the browser cut inside «owner» anyway.
    expect(box.className).not.toMatch(/\bbreak-all\b/);
  });
});

describe("/mcp.md contact section", () => {
  it.each([
    ["he", he.mcp_docs, "https://mehamakor.co.il/contact"],
    ["en", en.mcp_docs, "https://mehamakor.co.il/en/contact"],
  ])("%s points at the contact page, not a mailto", (locale, docs, contactUrl) => {
    const md = buildMcpMd(docs, /** @type {"he" | "en"} */ (locale));
    const section = md.slice(md.indexOf(`## ${docs.sections.contact.title}`));
    expect(section).toContain(`- ${contactUrl}`);
    expect(md).not.toContain("mailto:");
  });
});
