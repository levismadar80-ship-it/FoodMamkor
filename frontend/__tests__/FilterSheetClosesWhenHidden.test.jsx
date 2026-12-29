import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Activity, StrictMode, useLayoutEffect, useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * MEH-4711: the filter sheet closes with its page, however soon Back lands.
 * The router hides the page inside React's Activity before the sheet hears
 * popstate, so the sheet closes from its own cleanup. That cleanup waited for
 * an animation frame, and a Back in between brought the sheet back open on
 * Forward (E2E flows/58, «Back and Forward between list and map»). Here no
 * frame ever runs.
 */

vi.mock("@/lib/use-chip-copy", async () => (await import("./helpers/he-chip-copy")).chipCopyMock);
vi.mock("@/lib/use-badge-copy", async () => (await import("./helpers/he-badge-copy")).badgeCopyMock);
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

import FilterSheet from "@/components/FilterSheet";
import Pressable from "@/components/ui/Pressable";

const CHIPS = { categoryKeys: [], has_delivery: false, pickup_points: false };

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable type="button" onClick={() => setOpen(true)}>open</Pressable>
      {/* Mounted with the sheet already open, as /events does. */}
      {open && <FilterSheet open onClose={() => setOpen(false)} chipState={CHIPS} onToggleChip={() => {}} resultCount={3} onClearAll={() => {}} />}
    </>
  );
}
const app = (mode) => <StrictMode><Activity mode={mode}><Page /></Activity></StrictMode>;
const panel = () => document.getElementById("filter-sheet-panel");

describe("FilterSheet — a page hidden by Back takes its open sheet with it", () => {
  beforeEach(() => {
    window.matchMedia = vi.fn().mockImplementation((q) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("opens and stays open, then is closed after hide and show, with no frame in between", async () => {
    const { rerender } = render(app("visible"));
    fireEvent.click(screen.getByText("open"));
    // StrictMode ran the effect twice; the sheet that just opened is still here.
    await Promise.resolve();
    expect(panel()).not.toBeNull();

    rerender(app("hidden"));
    rerender(app("visible"));
    await waitFor(() => expect(panel()).toBeNull());
  });

  it("hears an Escape pressed the moment it is on screen", () => {
    // The sheet loads on demand, so it is drawn before its passive effects
    // run; an Escape there was lost and the sheet covered the header (E2E 58).
    const onClose = vi.fn();
    function PressAtOnce() {
      useLayoutEffect(() => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); }, []);
      return <FilterSheet open onClose={onClose} chipState={CHIPS} onToggleChip={() => {}} resultCount={3} onClearAll={() => {}} />;
    }
    render(<PressAtOnce />);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
