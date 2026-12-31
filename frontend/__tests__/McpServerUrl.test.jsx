/**
 * MEH-2109 (Sapir 11/12): on /mcp the server address split mid-word on a phone
 * («owne» / «r») because its box used `break-all`. The box now offers a line
 * break only before a "/" of the path, and the /mcp.md twin points the
 * «שאלות ותקלות» section at the contact page, not a mailto.
 *
 * Same day: a «העתקה» button under each address copies exactly that address.
 *
 * DISCRIMINATION: the old box rendered the address as one text node with no
 * <wbr> and `break-all` (the render cases go red on it); the old twin listed
 * `mailto:` under the contact section (the twin case goes red on it).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import ServerUrl from "@/components/mcp/ServerUrl";
import { urlParts } from "@/lib/url-parts";
import { COPIED_MS } from "@/lib/use-copied";
import { buildMcpMd } from "@/lib/agent-twins";

const OWNER = "https://mehamakor.co.il/api/mcp/owner";
const LABELS = {
  copy: he.admin.producers.claim.copy,
  copied: he.admin.producers.claim.copied,
  copyFailed: he.admin.producers.claim.copy_failed,
};

/** @param {string} url */
const renderBox = (url) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ServerUrl url={url} testId="u" copyLabels={LABELS} />
    </NextIntlClientProvider>,
  );

/** @param {(text: string) => Promise<void>} writeText */
const stubClipboard = (writeText) =>
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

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
    const { getByTestId } = renderBox(OWNER);
    const box = getByTestId("u");
    expect(box.textContent).toBe(OWNER);
    // The text that follows each <wbr> is where a line may start.
    const starts = [...box.querySelectorAll("wbr")].map((w) => w.nextSibling?.textContent);
    expect(starts).toEqual(["/api", "/mcp", "/owner"]);
    // `break-all` would let the browser cut inside «owner» anyway.
    expect(box.className).not.toMatch(/\bbreak-all\b/);
    // A piece never breaks inside (not even after its own "/"), and no <wbr>
    // sits inside a nowrap piece, where it would offer no break.
    const pieces = [...box.querySelectorAll("span")];
    expect(pieces.map((s) => s.textContent)).toEqual(urlParts(OWNER));
    for (const s of pieces) {
      expect(s.className).toMatch(/\bwhitespace-nowrap\b/);
      expect(s.querySelector("wbr")).toBeNull();
    }
  });
});

describe("ServerUrl copy button", () => {
  const execCommand = document.execCommand;
  afterEach(() => {
    vi.restoreAllMocks();
    document.execCommand = execCommand;
  });

  it("copies exactly the address and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    renderBox(OWNER);
    const button = screen.getByTestId("u-copy");
    expect(button).toHaveTextContent(he.admin.producers.claim.copy);
    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveTextContent(he.admin.producers.claim.copied));
    expect(writeText).toHaveBeenCalledWith(OWNER);
    expect(screen.queryByTestId("u-copy-failed")).toBeNull();
    // A screen reader hears which address this button copies.
    expect(button).toHaveAttribute("aria-describedby", "u");
    expect(document.getElementById("u")).toHaveTextContent(OWNER);
  });

  it("goes back to «העתקה» after two seconds", async () => {
    vi.useFakeTimers();
    try {
      stubClipboard(vi.fn().mockResolvedValue(undefined));
      renderBox(OWNER);
      const button = screen.getByTestId("u-copy");
      await act(async () => {
        fireEvent.click(button);
      });
      expect(button).toHaveTextContent(he.admin.producers.claim.copied);
      await act(async () => {
        vi.advanceTimersByTime(COPIED_MS - 1);
      });
      expect(button).toHaveTextContent(he.admin.producers.claim.copied);
      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(button).toHaveTextContent(he.admin.producers.claim.copy);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says the copy failed and how to copy by hand", async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    // The fallback path (a hidden textarea + execCommand) fails too.
    document.execCommand = vi.fn().mockReturnValue(false);
    renderBox(OWNER);
    fireEvent.click(screen.getByTestId("u-copy"));
    expect(await screen.findByTestId("u-copy-failed")).toHaveTextContent(he.admin.producers.claim.copy_failed);
    expect(screen.getByTestId("u-copy")).toHaveTextContent(he.admin.producers.claim.copy);
    // A later copy that works clears the failure line.
    stubClipboard(vi.fn().mockResolvedValue(undefined));
    fireEvent.click(screen.getByTestId("u-copy"));
    await waitFor(() => expect(screen.queryByTestId("u-copy-failed")).toBeNull());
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
