/**
 * MEH-3200 (Sapir 12/12): /mcp gets one-click install links for the editors
 * whose own docs publish one, built from the public server address.
 *
 * Formats, as their docs give them (checked 12/12/2026):
 * - Cursor: cursor://anysphere.cursor-deeplink/mcp/install?name=$NAME&config=$BASE64_ENCODED_CONFIG,
 *   config = base64(JSON.stringify(server object)); a remote server is { url }.
 * - VS Code: vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name, type: "http", url }))},
 *   on a web page through https://vscode.dev/redirect?url=<url-encoded vscode URL>.
 *
 * DISCRIMINATION: each case decodes the link back to its parts, so a wrong
 * scheme, a config that wraps the name (Cursor wants the server object only),
 * a missing `type` (VS Code needs it) or a raw custom scheme on the page goes red.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import he from "../messages/he.json";
import en from "../messages/en.json";
import InstallLinks, {
  SERVER_NAME,
  cursorInstallHref,
  vscodeInstallHref,
} from "@/components/mcp/InstallLinks";
import { AI_ASSISTANTS, CONNECTORS_SCREEN, assistantsWithScreen } from "@/lib/ai-assistants";

const URL_ = "https://mehamakor.co.il/api/mcp";

describe("cursorInstallHref", () => {
  it("is Cursor's documented install deeplink with the server object base64-encoded", () => {
    const href = cursorInstallHref(SERVER_NAME, URL_);
    expect(href.startsWith("cursor://anysphere.cursor-deeplink/mcp/install?")).toBe(true);
    const params = new URL(href).searchParams;
    expect([...params.keys()]).toEqual(["name", "config"]);
    expect(params.get("name")).toBe("mehamakor");
    expect(JSON.parse(atob(params.get("config") ?? ""))).toEqual({ url: URL_ });
  });
});

describe("vscodeInstallHref", () => {
  it("is VS Code's mcp/install link inside the documented vscode.dev redirect", () => {
    const href = vscodeInstallHref(SERVER_NAME, URL_);
    const outer = new URL(href);
    expect(outer.origin + outer.pathname).toBe("https://vscode.dev/redirect");
    const inner = outer.searchParams.get("url") ?? "";
    expect(inner.startsWith("vscode:mcp/install?")).toBe(true);
    const json = decodeURIComponent(inner.slice("vscode:mcp/install?".length));
    expect(JSON.parse(json)).toEqual({ name: "mehamakor", type: "http", url: URL_ });
  });
});

describe("InstallLinks", () => {
  const labels = (copy) => ({
    title: copy.title,
    cursor: copy.cursor.replaceAll(/<\/?ui>/g, ""),
    vscode: copy.vscode.replaceAll(/<\/?ui>/g, ""),
    note: copy.note,
    open: Object.fromEntries(assistantsWithScreen().map((a) => [a.name, copy.open.replace("<ui>{name}</ui>", a.name)])),
    chatNote: copy.chat_note,
    newWindow: he.a11y.new_window,
  });

  afterEach(() => vi.unstubAllGlobals());

  it("renders one link per editor, pointing at the given server", () => {
    render(<InstallLinks url={URL_} labels={labels(he.mcp_docs.install)} />);
    const cursor = screen.getByTestId("mcp-install-cursor");
    const vscode = screen.getByTestId("mcp-install-vscode");
    expect(cursor.tagName).toBe("A");
    expect(cursor).toHaveAttribute("href", cursorInstallHref(SERVER_NAME, URL_));
    expect(cursor).toHaveTextContent("הוספה ל-Cursor");
    // The custom scheme opens the app; a new tab would stay blank.
    expect(cursor).not.toHaveAttribute("target");
    expect(vscode).toHaveAttribute("href", vscodeInstallHref(SERVER_NAME, URL_));
    expect(vscode).toHaveAttribute("target", "_blank");
    expect(vscode.getAttribute("rel")).toMatch(/noopener/);
    // A screen reader is told the redirect page opens in a new window.
    expect(vscode).toHaveAccessibleName(`הוספה ל-VS Code, ${he.a11y.new_window}`);
    expect(screen.getByTestId("mcp-install")).toHaveTextContent(he.mcp_docs.install.note);
  });

  it.each([
    ["he", he.mcp_docs.install],
    ["en", en.mcp_docs.install],
  ])("%s has every label, and names each editor", (_locale, copy) => {
    expect(Object.keys(copy).toSorted()).toEqual(["chat_note", "cursor", "note", "open", "title", "vscode"]);
    expect(copy.open).toContain("<ui>{name}</ui>");
    expect(copy.cursor).toContain("<ui>Cursor</ui>");
    expect(copy.vscode).toContain("<ui>VS Code</ui>");
  });

  // MEH-3200 (Sapir 21/12): Claude and ChatGPT publish no install link, so
  // their buttons copy the address and open the connectors screen.
  it.each([
    ["mcp-open-claude", "https://claude.ai/customize/connectors", "פתיחה ב-Claude"],
    ["mcp-open-chatgpt", "https://chatgpt.com/plugins", "פתיחה ב-ChatGPT"],
  ])("%s opens the connectors screen in a new tab and copies the address", (testId, href, name) => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { ...globalThis.navigator, clipboard: { writeText } });
    render(<InstallLinks url={URL_} labels={labels(he.mcp_docs.install)} />);
    const link = screen.getByTestId(testId);
    expect(link).toHaveAttribute("href", href);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAccessibleName(`${name}, ${he.a11y.new_window}`);
    fireEvent.click(link);
    expect(writeText).toHaveBeenCalledWith(URL_);
    expect(screen.getByTestId("mcp-install")).toHaveTextContent(he.mcp_docs.install.chat_note);
  });

  // The buttons come from the site's one list (lib/ai-assistants.json): one
  // per listed assistant that has a connectors screen, none for the rest.
  it("renders exactly the listed assistants that have a screen, in list order", () => {
    render(<InstallLinks url={URL_} labels={labels(he.mcp_docs.install)} />);
    const shown = screen.queryAllByTestId(/^mcp-open-/).map((el) => el.getAttribute("href"));
    const expected = AI_ASSISTANTS.filter((n) => CONNECTORS_SCREEN[n]).map((n) => CONNECTORS_SCREEN[n]);
    expect(shown).toEqual(expected);
    expect(shown.length).toBeGreaterThan(0);
  });

  // Sapir 22/12 (screenshot of /mcp): «הוספה ל-  Cursor» showed a gap. The
  // page passes rich labels (text + <bdi>), and each run became its own item of
  // the inline-flex button, with gap-2 between them. The visible label must be
  // ONE child of the link; the only other child is the sr-only new-tab hint.
  it("keeps a rich label (text + bdi) as one child of the button", () => {
    const rich = (text, name) => (
      <>
        {text}
        <bdi dir="ltr">{name}</bdi>
      </>
    );
    render(
      <InstallLinks
        url={URL_}
        labels={{
          ...labels(he.mcp_docs.install),
          cursor: rich("הוספה ל-", "Cursor"),
          vscode: rich("הוספה ל-", "VS Code"),
          open: Object.fromEntries(assistantsWithScreen().map((a) => [a.name, rich("פתיחה ב-", a.name)])),
        }}
      />,
    );
    const links = [screen.getByTestId("mcp-install-cursor"), screen.getByTestId("mcp-install-vscode"), ...screen.getAllByTestId(/^mcp-open-/)];
    for (const link of links) {
      const visible = [...link.childNodes].filter((n) => !(n instanceof Element && n.classList.contains("sr-only")));
      expect(visible).toHaveLength(1);
    }
  });

  it("every connectors screen belongs to a name in the list", () => {
    for (const name of Object.keys(CONNECTORS_SCREEN)) expect(AI_ASSISTANTS).toContain(name);
  });

  it("still opens the screen when the copy is refused", () => {
    vi.stubGlobal("navigator", { ...globalThis.navigator, clipboard: { writeText: () => Promise.reject(new Error("denied")) } });
    // lib/clipboard.copyText swallows the refusal; the link's own href still opens.
    render(<InstallLinks url={URL_} labels={labels(he.mcp_docs.install)} />);
    expect(() => fireEvent.click(screen.getByTestId("mcp-open-claude"))).not.toThrow();
  });
});
