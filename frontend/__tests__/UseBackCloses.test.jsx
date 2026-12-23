// Sapir 22/12/2026: the phone's own Back closes an open sheet or dialog and
// stays on the page (lib/use-back-closes.js). jsdom keeps a real session
// history: pushState / back / popstate run as in a browser.
import { describe, it, expect, afterEach, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Pressable from "@/components/ui/Pressable";
import useBackCloses, { resetBackClosesForTests } from "@/lib/use-back-closes";

// Registered before the hook's own listener, as the header's is in the app: a
// React commit in it lets Next rewrite the entry inside the same popstate.
const early = vi.hoisted(() => {
  const flags = { rewriteOnPop: false };
  window.addEventListener("popstate", () => {
    if (flags.rewriteOnPop) window.history.replaceState(window.history.state, "", window.location.href);
  }, true);
  return flags;
});

function Overlay({ name, onClose, children = null }) {
  useBackCloses(true, onClose);
  return (
    <div data-testid={name}>
      <Pressable onClick={onClose}>{`close ${name}`}</Pressable>
      {children}
    </div>
  );
}

function Page() {
  const [sheet, setSheet] = useState(false);
  const [dialog, setDialog] = useState(false);
  return (
    <div>
      <Pressable onClick={() => setSheet(true)}>open sheet</Pressable>
      {sheet && (
        <Overlay name="sheet" onClose={() => setSheet(false)}>
          <Pressable onClick={() => setDialog(true)}>open dialog</Pressable>
          {dialog && <Overlay name="dialog" onClose={() => setDialog(false)} />}
        </Overlay>
      )}
    </div>
  );
}

const PAGE = "/he/producer/sandra";
const openSheet = () => fireEvent.click(screen.getByText("open sheet"));
const back = () => window.history.back();
const settled = () => new Promise((r) => setTimeout(r, 30));

afterEach(() => {
  early.rewriteOnPop = false;
  resetBackClosesForTests();
  window.history.replaceState(null, "", "/");
});

describe("useBackCloses: Back closes the overlay, not the page", () => {
  it("open sheet, then Back: the sheet closes and the address is the page's", async () => {
    window.history.pushState(null, "", PAGE);
    const before = window.history.length;
    render(<Page />);
    openSheet();
    expect(window.history.length).toBe(before + 1);
    expect(window.location.pathname).toBe(PAGE);
    back();
    await waitFor(() => expect(screen.queryByTestId("sheet")).not.toBeInTheDocument());
    expect(window.location.pathname).toBe(PAGE);
  });

  it("closed with its own ×: its entry is taken back out, so the next Back leaves the page", async () => {
    window.history.replaceState(null, "", "/he");
    window.history.pushState(null, "", PAGE);
    render(<Page />);
    openSheet();
    fireEvent.click(screen.getByText("close sheet"));
    await settled();
    expect(window.location.pathname).toBe(PAGE);
    back();
    await waitFor(() => expect(window.location.pathname).toBe("/he"));
  });

  it("a dialog over the sheet: Back closes the dialog only, a second Back the sheet", async () => {
    window.history.pushState(null, "", PAGE);
    render(<Page />);
    openSheet();
    fireEvent.click(screen.getByText("open dialog"));
    back();
    await waitFor(() => expect(screen.queryByTestId("dialog")).not.toBeInTheDocument());
    expect(screen.getByTestId("sheet")).toBeInTheDocument();
    back();
    await waitFor(() => expect(screen.queryByTestId("sheet")).not.toBeInTheDocument());
    expect(window.location.pathname).toBe(PAGE);
  });

  it("the dialog closed with its ×: the sheet under it stays open, and Back then closes it", async () => {
    window.history.pushState(null, "", PAGE);
    render(<Page />);
    openSheet();
    fireEvent.click(screen.getByText("open dialog"));
    fireEvent.click(screen.getByText("close dialog"));
    await settled();
    expect(screen.getByTestId("sheet")).toBeInTheDocument();
    back();
    await waitFor(() => expect(screen.queryByTestId("sheet")).not.toBeInTheDocument());
    expect(window.location.pathname).toBe(PAGE);
  });

  it("closing with × and opening again: one entry at a time, Back still closes it", async () => {
    window.history.pushState(null, "", PAGE);
    const before = window.history.length;
    render(<Page />);
    openSheet();
    fireEvent.click(screen.getByText("close sheet"));
    await settled();
    openSheet();
    expect(window.history.length).toBe(before + 1);
    back();
    await waitFor(() => expect(screen.queryByTestId("sheet")).not.toBeInTheDocument());
  });

  it("a link inside moved to another address: closing does not undo it, and one Back from there returns to the page", async () => {
    window.history.replaceState(null, "", "/he");
    window.history.pushState(null, "", PAGE);
    const { unmount } = render(<Page />);
    openSheet();
    window.history.pushState(null, "", "/he/map");
    unmount();
    await settled();
    expect(window.location.pathname).toBe("/he/map");
    back();
    await settled();
    expect(window.location.pathname).toBe(PAGE);
    // The sheet's entry was stepped over: the next Back leaves the page.
    back();
    await waitFor(() => expect(window.location.pathname).toBe("/he"));
  });

  it("a dialog and the sheet under it both left behind by a link: one Back steps over both", async () => {
    window.history.replaceState(null, "", "/he");
    window.history.pushState(null, "", PAGE);
    const { unmount } = render(<Page />);
    openSheet();
    fireEvent.click(screen.getByText("open dialog"));
    window.history.pushState(null, "", "/he/map");
    unmount();
    back();
    await settled();
    expect(window.location.pathname).toBe(PAGE);
    back();
    await waitFor(() => expect(window.location.pathname).toBe("/he"));
  });

  // Review of PR 7207 (22/12): all of the below failed on the first version.
  it("after a sheet was closed, two more pages: Back returns one page at a time", async () => {
    window.history.replaceState(null, "", "/he");
    window.history.pushState(null, "", PAGE);
    render(<Page />);
    openSheet();
    fireEvent.click(screen.getByText("close sheet"));
    window.history.pushState(null, "", "/he/map");
    window.history.pushState(null, "", "/he/events");
    back();
    await settled();
    expect(window.location.pathname).toBe("/he/map");
  });

  it("a filter picked while the sheet is open: Back closes the sheet and keeps the filter in the address", async () => {
    window.history.pushState(null, "", PAGE);
    render(<Page />);
    openSheet();
    window.history.replaceState(null, "", `${PAGE}?city=haifa`);
    /** @type {string[]} */
    const seen = [];
    const read = () => seen.push(window.location.search);
    window.addEventListener("popstate", read);
    back();
    await waitFor(() => expect(screen.queryByTestId("sheet")).not.toBeInTheDocument());
    window.removeEventListener("popstate", read);
    expect(window.location.search).toBe("?city=haifa");
    // The page's own listener already read the filtered address.
    expect(seen).toEqual(["?city=haifa"]);
  });

  it("filter, close, open a card: Back returns to the filtered list, the next Back leaves it", async () => {
    window.history.replaceState(null, "", "/he");
    window.history.pushState(null, "", PAGE);
    render(<Page />);
    openSheet();
    window.history.replaceState(null, "", `${PAGE}?city=haifa`);
    fireEvent.click(screen.getByText("close sheet"));
    window.history.pushState(null, "", "/he/card");
    back();
    await settled();
    expect(window.location.pathname + window.location.search).toBe(`${PAGE}?city=haifa`);
    back();
    await waitFor(() => expect(window.location.pathname).toBe("/he"));
  });

  it("a dialog that goes back one step inside itself: a second Back closes it, on the same page", async () => {
    function Steps() {
      const [step, setStep] = useState(2);
      return step > 0 ? <Overlay name={`step ${step}`} onClose={() => setStep(step - 1)} /> : <p>closed</p>;
    }
    window.history.replaceState(null, "", "/he");
    window.history.pushState(null, "", PAGE);
    render(<Steps />);
    back();
    expect(await screen.findByTestId("step 1")).toBeInTheDocument();
    back();
    expect(await screen.findByText("closed")).toBeInTheDocument();
    expect(window.location.pathname).toBe(PAGE);
  });

  it("loaded again on the entry of an overlay: one Back leaves the page", async () => {
    window.history.replaceState(null, "", "/he");
    window.history.pushState(null, "", PAGE);
    const { unmount } = render(<Page />);
    openSheet();
    // A reload keeps the entry and its state, and forgets the open overlay.
    unmount();
    resetBackClosesForTests();
    render(<Page />);
    back();
    await waitFor(() => expect(window.location.pathname).toBe("/he"));
  });

  it("the page pushes an address of its own under an open sheet: Back undoes that, and the sheet stays", async () => {
    window.history.pushState(null, "", PAGE);
    render(<Page />);
    openSheet();
    window.history.pushState(null, "", `${PAGE}?category=honey`);
    window.history.pushState(null, "", `${PAGE}?category=dairy`);
    back();
    await waitFor(() => expect(window.location.search).toBe("?category=honey"));
    back();
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(screen.getByTestId("sheet")).toBeInTheDocument();
    back();
    await waitFor(() => expect(screen.queryByTestId("sheet")).not.toBeInTheDocument());
    expect(window.location.pathname).toBe(PAGE);
  });

  it("a link in the page to one of its own sections, after a sheet was closed, is not undone", async () => {
    window.history.pushState(null, "", PAGE);
    render(<Page />);
    openSheet();
    fireEvent.click(screen.getByText("close sheet"));
    window.location.hash = "#products";
    await settled();
    expect(window.location.hash).toBe("#products");
  });

  it("the router rewrites the entry before our listener runs: one Back still leaves a page whose sheet was closed", async () => {
    window.history.replaceState(null, "", "/he");
    window.history.pushState(null, "", PAGE);
    render(<Page />);
    openSheet();
    fireEvent.click(screen.getByText("close sheet"));
    early.rewriteOnPop = true;
    back();
    await waitFor(() => expect(window.location.pathname).toBe("/he"));
  });

  // Next reloads the page on a Back to an entry whose state has no __NA.
  it("a sheet opened after a #section link: every entry it writes carries the router's state", async () => {
    window.history.pushState({ __NA: true, tree: "t" }, "", PAGE);
    render(<Page />);
    window.location.hash = "#reviews";
    await settled();
    expect(window.history.state?.__NA).toBeUndefined();
    openSheet();
    expect(window.history.state).toMatchObject({ __NA: true, tree: "t" });
    back();
    await waitFor(() => expect(screen.queryByTestId("sheet")).not.toBeInTheDocument());
    expect(window.location.hash).toBe("#reviews");
    expect(window.history.state).toMatchObject({ __NA: true, tree: "t" });
  });
});
