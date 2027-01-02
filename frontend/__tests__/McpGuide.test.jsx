// @vitest-environment jsdom
/**
 * Refs MEH-2827 — /mcp: one goal and one assistant at a time.
 *
 * What must not break: all three addresses and every step stay in the server
 * HTML (the page is the public docs URL of the Claude and ChatGPT
 * directories); #customers / #business open their goal, on load, on
 * hashchange and on a same-page link (which fires no hashchange in Next);
 * «אחר» is offered for search only (the backend allowlist).
 */
import { Activity } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import McpGuide from "@/components/mcp/McpGuide";
import { MCP_GOAL_ATTR, MCP_GOAL_SCRIPT } from "@/lib/mcp-goal-inline";

const GOALS = ["search", "order", "manage"];
const url = (goal) => `https://example.test/api/${goal}`;
const PROPS = {
  labels: {
    goals: { search: "לחפש", order: "להזמין", manage: "לנהל עסק" },
    goalTitle: "מה רוצים לעשות?",
    connectTitle: "איך מחברים",
    other: "אחר",
    copy: "מעתיקים את הכתובת:",
    newWindow: "נפתח בחלון חדש",
  },
  panels: { search: <p>panel search</p>, order: <p>panel order</p>, manage: <p>panel manage</p> },
  addresses: Object.fromEntries(GOALS.map((goal) => [goal, { url: url(goal), box: <code>{url(goal)}</code> }])),
  assistants: [
    { name: "Claude", href: "https://claude.example/", openLabel: "פתיחה ב-Claude", paste: "paste claude" },
    { name: "ChatGPT", href: "https://chatgpt.example/", openLabel: "פתיחה ב-ChatGPT", before: "settings chatgpt", paste: "paste chatgpt" },
    { name: "Gemini", paste: "paste gemini", signedIn: "authenticate gemini" },
  ],
  otherApp: <p>other app</p>,
  signIn: "sign in",
};

/** Shown = no hidden part above it. */
const shown = (text) => screen.getByText(text).closest(".hidden") === null;
const shownGoal = () => GOALS.filter((goal) => shown(`panel ${goal}`));
const shownUrl = () => GOALS.filter((goal) => shown(url(goal)));
const go = (hash) => window.history.replaceState(null, "", `/mcp${hash}`);

beforeEach(() => go(""));
afterEach(() => vi.unstubAllGlobals());

describe("McpGuide", () => {
  it("puts every panel, address and step in the server HTML", () => {
    // eslint-disable-next-line testing-library/render-result-naming-convention -- renderToString gives a string, not a render result
    const html = renderToString(<McpGuide {...PROPS} />);
    for (const goal of GOALS) {
      expect(html).toContain(`panel ${goal}`);
      expect(html).toContain(url(goal));
    }
    for (const text of ["paste claude", "settings chatgpt", "paste chatgpt", "paste gemini", "other app", "sign in"]) {
      expect(html).toContain(text);
    }
    expect(html).toContain('id="customers"');
    expect(html).toContain('id="business"');
    expect(html).toMatch(/<noscript><style>[^<]*data-mcp-part/);
  });

  it("opens on search, one panel and one address, no sign-in step", () => {
    render(<McpGuide {...PROPS} />);
    expect(shownGoal()).toEqual(["search"]);
    expect(shownUrl()).toEqual(["search"]);
    expect(shown("paste claude")).toBe(true);
    expect(shown("paste chatgpt")).toBe(false);
    expect(shown("sign in")).toBe(false);
  });

  it.each([
    ["#customers", "order"],
    ["#business", "manage"],
  ])("%s opens «%s» on load", (hash, goal) => {
    go(hash);
    render(<McpGuide {...PROPS} />);
    expect(shownGoal()).toEqual([goal]);
    expect(shownUrl()).toEqual([goal]);
    expect(shown("sign in")).toBe(true);
  });

  it("a step after the paste shows only for its assistant, and only for a goal that signs in", () => {
    go("#customers");
    render(<McpGuide {...PROPS} />);
    expect(shown("authenticate gemini")).toBe(false);
    fireEvent.click(screen.getByText("Gemini"));
    expect(shown("authenticate gemini")).toBe(true);
    go("");
    act(() => {
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(shown("authenticate gemini")).toBe(false);
  });

  it("an unknown hash stays on search", () => {
    go("#connect");
    render(<McpGuide {...PROPS} />);
    expect(shownGoal()).toEqual(["search"]);
  });

  it("going back to the address without a hash goes back to search", () => {
    go("#customers");
    document.documentElement.setAttribute(MCP_GOAL_ATTR, "order");
    render(<McpGuide {...PROPS} />);
    expect(shownGoal()).toEqual(["order"]);
    // Still set, the script's mark would show «order» over a «search» pick.
    expect(document.documentElement.hasAttribute(MCP_GOAL_ATTR)).toBe(false);
    go("");
    act(() => {
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(shownGoal()).toEqual(["search"]);
  });

  it("a later visit starts from its own address (Next keeps the left page in an Activity)", () => {
    const at = (mode) => (
      <Activity mode={mode}>
        <McpGuide {...PROPS} />
      </Activity>
    );
    go("#customers");
    const { rerender } = render(at("visible"));
    expect(shownGoal()).toEqual(["order"]);
    rerender(at("hidden"));
    go("");
    rerender(at("visible"));
    expect(shownGoal()).toEqual(["search"]);
    rerender(at("hidden"));
    go("#business");
    rerender(at("visible"));
    expect(shownGoal()).toEqual(["manage"]);
  });

  it("follows a later hashchange, and a same-page link after another pick", () => {
    render(
      <>
        <McpGuide {...PROPS} />
        {/* eslint-disable-next-line design-system/no-html-anchor, @next/next/no-html-link-for-pages -- stands in for the footer's Link */}
        <a href="/mcp#business" onClick={(event) => event.preventDefault()}>
          footer
        </a>
      </>,
    );
    go("#customers");
    act(() => {
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(shownGoal()).toEqual(["order"]);
    fireEvent.click(screen.getByText("footer"));
    expect(shownGoal()).toEqual(["manage"]);
  });

  it("the open button copies the address of the picked goal", () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { ...globalThis.navigator, clipboard: { writeText } });
    render(<McpGuide {...PROPS} />);
    fireEvent.click(screen.getByTestId("mcp-tab-manage"));
    fireEvent.click(screen.getByTestId("mcp-open-claude"));
    expect(writeText).toHaveBeenCalledWith(url("manage"));
  });

  // Sapir 1/1/2027: the address went missing when Claude's button began to fill it in.
  it("an assistant with a prefilled link: its button carries the address, and the address still shows under it, once", () => {
    const link = (goal) => `https://claude.example/?add=${goal}`;
    const assistants = [
      { ...PROPS.assistants[0], prefill: { search: link("search"), order: link("order"), manage: link("manage") }, fallback: "copy it yourself" },
      ...PROPS.assistants.slice(1),
    ];
    render(<McpGuide {...PROPS} assistants={assistants} />);
    expect(screen.getByTestId("mcp-open-claude")).toHaveAttribute("href", link("search"));
    expect(screen.getByTestId("mcp-fallback")).toHaveTextContent(`copy it yourself${url("search")}`);
    expect(shownUrl()).toEqual(["search"]);
    expect(shown(PROPS.labels.copy)).toBe(false);
    fireEvent.click(screen.getByTestId("mcp-tab-manage"));
    expect(screen.getByTestId("mcp-open-claude")).toHaveAttribute("href", link("manage"));
    expect(shownUrl()).toEqual(["manage"]);
    fireEvent.click(screen.getByText("ChatGPT"));
    expect(screen.queryByTestId("mcp-fallback")).toBeNull();
    expect(shown(PROPS.labels.copy)).toBe(true);
    expect(shownUrl()).toEqual(["manage"]);
  });

  it("«אחר» is a choice for search only; leaving search goes back to the first assistant", () => {
    render(<McpGuide {...PROPS} />);
    fireEvent.click(screen.getByRole("radio", { name: "אחר" }));
    expect(shown("other app")).toBe(true);
    expect(shown("paste claude")).toBe(false);
    expect(screen.getByTestId("mcp-steps").hasAttribute("data-plain")).toBe(true);
    fireEvent.click(screen.getByTestId("mcp-tab-order"));
    expect(screen.queryByRole("radio", { name: "אחר" })).toBeNull();
    expect(shown("other app")).toBe(false);
    expect(shown("paste claude")).toBe(true);
  });
});

describe("the anchor's goal before hydration (lib/mcp-goal-inline.js)", () => {
  const run = (hash) => {
    window.history.replaceState(null, "", `/mcp${hash}`);
    document.documentElement.removeAttribute(MCP_GOAL_ATTR);
    window.eval(MCP_GOAL_SCRIPT);
    return document.documentElement.getAttribute(MCP_GOAL_ATTR);
  };
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    document.documentElement.removeAttribute(MCP_GOAL_ATTR);
  });

  it("writes the goal of a known anchor, and nothing for another or none", () => {
    expect(run("#business")).toBe("manage");
    expect(run("#customers")).toBe("order");
    expect(run("#connect")).toBeNull();
    expect(run("")).toBeNull();
  });
});
