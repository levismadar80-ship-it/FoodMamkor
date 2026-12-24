/**
 * MEH-2324 — Clarity records the page URL, so it must not load while the
 * address still holds the claim token. It loads normally everywhere else,
 * including /claim once the token has been moved into storage.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import ClarityScript from "@/components/ClarityScript";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("next/script", () => ({ default: ({ id }) => <div data-testid={id} /> }));

beforeEach(() => {
  window.localStorage.setItem("cookieConsent", "all");
});

describe("ClarityScript on the claim link", () => {
  it.each([
    ["/claim/abc.def.ghi"],
    ["/en/claim/abc.def.ghi"],
    // MEH-2974: the owner-invite link carries a bearer token in the same place.
    ["/owner-invite/abcDEF123_-xyz"],
    ["/en/owner-invite/abcDEF123_-xyz"],
    // MEH-3975: the verify page carries the token and ?claim=<code>.
    ["/verify-email"],
    ["/en/verify-email"],
    // MEH-4232: the token rides after `#`, and Clarity keeps the hash too.
    ["/order/handover"],
    // MEH-4783: the link to someone's saved businesses.
    ["/favorites/shared/tttttttttttttttttttttt"],
    ["/en/favorites/shared/tttttttttttttttttttttt"],
    ["/en/order/handover"],
    ["/order/0b6c1c1e-0000-4000-8000-000000000000"],
  ])("%s: not loaded", (path) => {
    pathname = path;
    render(<ClarityScript projectId="p1" />);
    expect(screen.queryByTestId("ms-clarity")).not.toBeInTheDocument();
  });

  // MEH-4783
  it("a shared list sent to /login by a heart: not loaded", () => {
    pathname = "/login";
    window.history.replaceState(null, "", "/login?redirect=%2Ffavorites%2Fshared%2Ftttttttttttttttttttttt");
    render(<ClarityScript projectId="p1" />);
    expect(screen.queryByTestId("ms-clarity")).not.toBeInTheDocument();
    window.history.replaceState(null, "", "/");
  });

  it("stays off after leaving a shared list, because «back» returns to it", () => {
    pathname = "/favorites/shared/tttttttttttttttttttttt";
    const { rerender } = render(<ClarityScript projectId="p1" />);
    pathname = "/some-farm";
    rerender(<ClarityScript projectId="p1" />);
    expect(screen.queryByTestId("ms-clarity")).not.toBeInTheDocument();
  });

  it.each([["/claim"], ["/owner-invite"], ["/"], ["/producer/dashboard"], ["/producer/dashboard/orders/day"]])("%s: loaded", (path) => {
    pathname = path;
    render(<ClarityScript projectId="p1" />);
    expect(screen.getByTestId("ms-clarity")).toBeInTheDocument();
  });
});
