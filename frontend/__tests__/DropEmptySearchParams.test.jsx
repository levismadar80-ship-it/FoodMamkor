import { describe, it, expect, afterEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import DropEmptySearchParams, { withoutEmptyParams } from "@/components/DropEmptySearchParams";

// MEH-3153 follow-up: an Enter on an emptied /producers search box before React
// hydrates is a native GET to «/producers?q=». The page then shows no search,
// and nothing ever removed the empty «?q=» (WebKit flake, e2e flows/17:46).
// These render the component and read the address bar it leaves behind.

const go = (path) => globalThis.history.replaceState(null, "", path);
const here = () => globalThis.location.pathname + globalThis.location.search + globalThis.location.hash;
// Past the component's one macrotask, for the cases that must NOT change.
const AFTER_MACROTASK_MS = 20;
const settle = () => new Promise((resolve) => setTimeout(resolve, AFTER_MACROTASK_MS));

describe("DropEmptySearchParams", () => {
  afterEach(() => go("/"));

  it("removes an empty ?q= and keeps the other params", async () => {
    go("/producers?city=%D7%97%D7%99%D7%A4%D7%94&q=&category=3#list");
    render(<DropEmptySearchParams names={["q"]} />);
    await waitFor(() => expect(here()).toBe("/producers?city=%D7%97%D7%99%D7%A4%D7%94&category=3#list"));
  });

  it("removes ?q= that is only spaces, and a bare «?q»", async () => {
    go("/en/producers?q=+++");
    render(<DropEmptySearchParams names={["q"]} />);
    await waitFor(() => expect(here()).toBe("/en/producers"));
    go("/producers?q");
    render(<DropEmptySearchParams names={["q"]} />);
    await waitFor(() => expect(here()).toBe("/producers"));
  });

  it("leaves a real search term alone", async () => {
    go("/producers?q=%D7%9C%D7%97%D7%9D");
    render(<DropEmptySearchParams names={["q"]} />);
    await settle();
    expect(here()).toBe("/producers?q=%D7%9C%D7%97%D7%9D");
  });

  it("leaves an empty param it was not told about", async () => {
    go("/producers?city=&q=x");
    render(<DropEmptySearchParams names={["q"]} />);
    await settle();
    expect(here()).toBe("/producers?city=&q=x");
  });

  it("runs after the mount, once Next has patched history (not inside the effect)", () => {
    go("/producers?q=");
    render(<DropEmptySearchParams names={["q"]} />);
    expect(here()).toBe("/producers?q=");
  });

  it("returns null when there is nothing to remove (no history write)", () => {
    expect(withoutEmptyParams(new URL("https://x.test/producers?page=2"), ["q"])).toBeNull();
  });
});
