// Sapir 22/12/2026: the phone's own Back closes an open sheet or dialog and
// stays on the page (lib/use-back-closes.js). jsdom keeps a real session
// history: pushState / back / popstate run as in a browser.
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Pressable from "@/components/ui/Pressable";
import useBackCloses, { resetBackClosesForTests } from "@/lib/use-back-closes";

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
});
