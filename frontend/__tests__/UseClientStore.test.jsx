import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";

import {
  useHydrated,
  useMediaQuery,
  useMountMoment,
  useStoredValue,
  notifyClientStore,
  useUrlSearch,
} from "@/lib/use-client-store";

// MEH-4467: the store hooks that replace `useEffect(() => setX(read()), [])`.
// The contract: the server and the hydration draw the server value (no React
// 418), the browser value follows right after, and a component mounted after
// hydration draws the browser value in its FIRST render (no one-frame flash).

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  vi.restoreAllMocks();
});

/** Server HTML of <C/>, hydrated in a fresh host; returns host + hydration errors. */
async function hydrate(C) {
  const html = renderToString(<C />);
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.appendChild(host);
  const recoverable = [];
  await act(async () => {
    hydrateRoot(host, <C />, { onRecoverableError: (e) => recoverable.push(e) });
  });
  return { html, host, recoverable };
}

/** A controllable matchMedia: `set(true)` flips it and fires "change". */
function fakeMatchMedia(initial) {
  let matches = initial;
  const listeners = new Set();
  vi.spyOn(window, "matchMedia").mockImplementation(() => ({
    get matches() {
      return matches;
    },
    addEventListener: (_t, fn) => listeners.add(fn),
    removeEventListener: (_t, fn) => listeners.delete(fn),
  }));
  return {
    set(next) {
      matches = next;
      for (const fn of listeners) fn();
    },
  };
}

describe("useHydrated", () => {
  function Probe() {
    return <p>{useHydrated() ? "client" : "server"}</p>;
  }

  it("is false in the server HTML, true after hydration, with no mismatch", async () => {
    const { html, host, recoverable } = await hydrate(Probe);
    expect(html).toContain("server");
    expect(recoverable).toEqual([]);
    expect(host.textContent).toBe("client");
  });

  it("is true in the first render of a component mounted after hydration", () => {
    const renders = [];
    function Log() {
      renders.push(useHydrated());
      return null;
    }
    render(<Log />);
    expect(renders[0]).toBe(true);
  });
});

describe("useMediaQuery", () => {
  function Probe() {
    const m = useMediaQuery("(min-width: 768px)");
    return <p data-testid="mq">{m === null ? "unknown" : String(m)}</p>;
  }

  it("is unknown on the server, then follows the query and its changes", async () => {
    const mq = fakeMatchMedia(true);
    const { html, host, recoverable } = await hydrate(Probe);
    expect(html).toContain("unknown");
    expect(recoverable).toEqual([]);
    expect(host.textContent).toBe("true");
    await act(async () => mq.set(false));
    expect(host.textContent).toBe("false");
  });
});

describe("useStoredValue", () => {
  const read = () => localStorage.getItem("k");
  function Probe() {
    return <p data-testid="v">{useStoredValue(read, "none") ?? "null"}</p>;
  }

  it("draws the server value in the HTML and the stored value after hydration", async () => {
    localStorage.setItem("k", "stored");
    const { html, host, recoverable } = await hydrate(Probe);
    expect(html).toContain("none");
    expect(recoverable).toEqual([]);
    expect(host.textContent).toBe("stored");
  });

  it("re-reads on notifyClientStore (a write in this tab)", async () => {
    render(<Probe />);
    expect(screen.getByTestId("v").textContent).toBe("null");
    localStorage.setItem("k", "written");
    await act(async () => notifyClientStore());
    expect(screen.getByTestId("v").textContent).toBe("written");
  });

  it("re-reads on a storage event (another tab)", async () => {
    render(<Probe />);
    localStorage.setItem("k", "other-tab");
    await act(async () => window.dispatchEvent(new StorageEvent("storage", { key: "k" })));
    expect(screen.getByTestId("v").textContent).toBe("other-tab");
  });

  it("falls back to the server value when the read throws (storage blocked)", () => {
    const throwing = () => {
      throw new Error("SecurityError");
    };
    function Blocked() {
      return <p data-testid="b">{useStoredValue(throwing, "fallback")}</p>;
    }
    render(<Blocked />);
    expect(screen.getByTestId("b").textContent).toBe("fallback");
  });
});

describe("useMountMoment", () => {
  it("is null in the server HTML, a Date after hydration, and does not move on re-render", async () => {
    const seen = [];
    function Probe() {
      const m = useMountMoment();
      seen.push(m);
      return <p>{m ? "set" : "null"}</p>;
    }
    const { html, host, recoverable } = await hydrate(Probe);
    expect(html).toContain("null");
    expect(recoverable).toEqual([]);
    expect(host.textContent).toBe("set");
    const dates = seen.filter(Boolean);
    expect(dates.length).toBeGreaterThan(0);
    expect(new Set(dates.map((d) => d.getTime())).size).toBe(1);
  });
});

describe("useUrlSearch", () => {
  afterEach(() => window.history.replaceState({}, "", "/"));

  it("is empty in the server HTML, the query string after hydration, with no mismatch", async () => {
    window.history.replaceState({}, "", "/contact?topic=business");
    function Probe() {
      return <p>{useUrlSearch() || "none"}</p>;
    }
    const { html, host, recoverable } = await hydrate(Probe);
    expect(html).toContain("none");
    expect(recoverable).toEqual([]);
    expect(host.textContent).toBe("?topic=business");
  });
});
