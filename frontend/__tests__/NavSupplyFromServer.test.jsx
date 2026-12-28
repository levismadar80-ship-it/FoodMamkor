import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";

/**
 * MEH-4060 — the conditional nav links («אירועים», «חוויות», «קבוצות רכישה»,
 * «סלי הפתעה») are decided on the server. The layout reads the supply once and
 * hands it down through NavSupplyProvider; each gate hook starts from that
 * answer, so the server HTML and the first frame in the browser already show
 * (or hide) the link. Before this, every hook started hidden + unsettled and
 * asked the API from the browser, and the link landed seconds after the page.
 *
 * The server's answer is the first frame, not the last word: each hook still
 * reads for itself and corrects a stale answer. When its own read fails, the
 * server's answer stands.
 *
 * Each case renders the real hooks. `renderToString` is the server pass: what
 * it prints is what the visitor's first frame holds.
 */

const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...args) => get(...args), post: vi.fn() } }));

import { NavSupplyProvider } from "@/lib/nav-supply-context";
import { supplyFromCounts, EXPERIENCES_NAV_THRESHOLD } from "@/lib/nav-supply-rules";
import { useEventsNavGateState, resetEventsNavGateRequest } from "@/lib/use-events-nav-gate";
import { useExperiencesNavGateState, resetExperiencesNavGateRequest } from "@/lib/use-experiences-nav-gate";
import { useHubNavGateState, resetHubNavGateRequests } from "@/lib/use-hub-nav-gate";

const GATES = /** @type {const} */ (["events", "experiences", "groupBuys", "rescue"]);

const show = ({ visible, settled }) => (
  <span data-testid="gate">{`${visible ? "shown" : "hidden"}/${settled ? "settled" : "pending"}`}</span>
);
function EventsProbe() {
  return show(useEventsNavGateState());
}
function ExperiencesProbe() {
  return show(useExperiencesNavGateState());
}
function HubProbe({ hub }) {
  return show(useHubNavGateState(hub));
}
function Probe({ gate }) {
  if (gate === "events") return <EventsProbe />;
  if (gate === "experiences") return <ExperiencesProbe />;
  return <HubProbe hub={gate} />;
}
const tree = (gate, supply) => (
  <NavSupplyProvider supply={supply}>
    <Probe gate={gate} />
  </NavSupplyProvider>
);
const UNKNOWN = { events: null, experiences: null, groupBuys: null, rescue: null };

beforeEach(() => {
  resetEventsNavGateRequest();
  resetExperiencesNavGateRequest();
  resetHubNavGateRequests();
  get.mockReset();
  get.mockReturnValue(new Promise(() => {}));
  sessionStorage.clear();
  vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
});
afterEach(() => vi.unstubAllEnvs());

/** What the browser's own read answers, per gate, for «there is supply» / «there is none». */
const BROWSER = {
  events: { yes: [{ id: "e" }], no: [] },
  experiences: { yes: { count: EXPERIENCES_NAV_THRESHOLD }, no: { count: 0 } },
  groupBuys: { yes: [{ id: "g" }], no: [] },
  rescue: { yes: [{ id: "r" }], no: [] },
};
const gateText = () => screen.getByTestId("gate").textContent;
/** Let a resolved browser read land (or prove nothing lands). */
const flush = () => act(async () => {});

describe.each(GATES)("%s gate with a server answer (MEH-4060)", (gate) => {
  it("true → the server HTML already shows the link, settled", () => {
    expect(renderToString(tree(gate, { ...UNKNOWN, [gate]: true }))).toContain("shown/settled");
  });

  it("true → the first client render shows it, before any read answers", () => {
    render(tree(gate, { ...UNKNOWN, [gate]: true }));
    expect(gateText()).toBe("shown/settled");
  });

  it("hydrating the server HTML raises no mismatch", async () => {
    const supply = { ...UNKNOWN, [gate]: true };
    const container = document.createElement("div");
    // Rendered before the spy: under jsdom `window` exists during the server
    // pass, so React prints its useLayoutEffect-on-the-server note here. A
    // real server takes the plain-effect branch.
    container.innerHTML = renderToString(tree(gate, supply));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    document.body.appendChild(container);
    let root;
    try {
      await act(async () => {
        root = hydrateRoot(container, tree(gate, supply), { onRecoverableError: (e) => console.error(e) });
      });
      expect(container.textContent).toBe("shown/settled");
      expect(errors).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      container.remove();
      errors.mockRestore();
    }
  });

  it("true, and the browser's read agrees → nothing changes", async () => {
    get.mockResolvedValue({ data: BROWSER[gate].yes });
    render(tree(gate, { ...UNKNOWN, [gate]: true }));
    await flush();
    expect(get).toHaveBeenCalledTimes(1);
    expect(gateText()).toBe("shown/settled");
  });

  it("a stale «yes» → the browser's read takes the link away", async () => {
    get.mockResolvedValue({ data: BROWSER[gate].no });
    render(tree(gate, { ...UNKNOWN, [gate]: true }));
    await waitFor(() => expect(gateText()).toBe("hidden/settled"));
  });

  it("a stale «no» → the browser's read brings the link", async () => {
    get.mockResolvedValue({ data: BROWSER[gate].yes });
    render(tree(gate, { ...UNKNOWN, [gate]: false }));
    await waitFor(() => expect(gateText()).toBe("shown/settled"));
  });

  it("true, and the browser's read fails → the server's answer stands", async () => {
    get.mockRejectedValue(new Error("429"));
    render(tree(gate, { ...UNKNOWN, [gate]: true }));
    await flush();
    expect(get).toHaveBeenCalledTimes(1);
    expect(gateText()).toBe("shown/settled");
  });

  it("unknown → hidden and pending on the server, then the browser asks as before", async () => {
    expect(renderToString(tree(gate, UNKNOWN))).toContain("hidden/pending");
    render(tree(gate, UNKNOWN));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  });

  it("unknown, and the browser's read fails → hidden, settled (fail-closed)", async () => {
    get.mockRejectedValue(new Error("down"));
    render(tree(gate, UNKNOWN));
    await waitFor(() => expect(gateText()).toBe("hidden/settled"));
  });
});

/** The hook's own session cache, as a fresh read would have left it. */
const CACHE = {
  events: (yes) => ["meh_events_upcoming_any", { any: yes }],
  experiences: (yes) => ["meh_experiences_count", { count: yes ? EXPERIENCES_NAV_THRESHOLD : 0 }],
  groupBuys: (yes) => ["meh_group_buys_any", { any: yes }],
  rescue: (yes) => ["meh_rescue_offers_any", { any: yes }],
};
const seedCache = (gate, yes) => {
  const [key, value] = CACHE[gate](yes);
  sessionStorage.setItem(key, JSON.stringify({ ...value, at: Date.now() }));
};

describe.each(GATES)("%s: the browser's cached answer beats the server's", (gate) => {
  it("server «yes», cache «no» → hidden on the first client frame, nothing asked", () => {
    seedCache(gate, false);
    render(tree(gate, { ...UNKNOWN, [gate]: true }));
    expect(gateText()).toBe("hidden/settled");
    expect(get).not.toHaveBeenCalled();
  });

  it("server «no», cache «yes» → shown on the first client frame, nothing asked", () => {
    seedCache(gate, true);
    render(tree(gate, { ...UNKNOWN, [gate]: false }));
    expect(gateText()).toBe("shown/settled");
    expect(get).not.toHaveBeenCalled();
  });
});

describe.each(["events", "experiences", "groupBuys"])("%s: a server «no» is settled at once", (gate) => {
  it("server HTML and first client render: hidden, no held place", () => {
    const supply = { ...UNKNOWN, [gate]: false };
    expect(renderToString(tree(gate, supply))).toContain("hidden/settled");
    render(tree(gate, supply));
    expect(gateText()).toBe("hidden/settled");
  });
});

describe("no provider at all (a test or a story that mounts a nav alone)", () => {
  it.each(GATES)("%s behaves as unknown", async (gate) => {
    render(<Probe gate={gate} />);
    expect(gateText()).toBe("hidden/pending");
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  });
});

describe("rescue: the bags are today's, the page can be hours old", () => {
  const no = { ...UNKNOWN, rescue: false };
  const yes = { ...UNKNOWN, rescue: true };

  it("server «no», pilot on → the place is HELD (pending) on the server and the first client render", () => {
    // MEH-3809: the Header holds a pending link's place. Settled-hidden here
    // would drop the place, and a bag found a moment later would wrap the row.
    expect(renderToString(tree("rescue", no))).toContain("hidden/pending");
    render(tree("rescue", no));
    expect(gateText()).toBe("hidden/pending");
  });

  it("server «no», the browser finds no bag either → hidden, settled", async () => {
    get.mockResolvedValue({ data: [] });
    render(tree("rescue", no));
    await waitFor(() => expect(gateText()).toBe("hidden/settled"));
  });

  it("server «no», the browser's read fails → hidden, settled", async () => {
    get.mockRejectedValue(new Error("down"));
    render(tree("rescue", no));
    await waitFor(() => expect(gateText()).toBe("hidden/settled"));
  });

  it("a bag the BROWSER saw keeps the link for the visit, across a remount (MEH-3125)", async () => {
    get.mockResolvedValue({ data: [{ id: "bag" }] });
    const first = render(tree("rescue", yes));
    await flush();
    first.unmount();
    sessionStorage.clear();
    get.mockResolvedValue({ data: [] });
    render(tree("rescue", no));
    expect(gateText()).toBe("shown/settled");
  });

  it("a «yes» only the SERVER gave does not pin the link for the visit", async () => {
    get.mockResolvedValue({ data: [] });
    const first = render(tree("rescue", yes));
    await waitFor(() => expect(gateText()).toBe("hidden/settled"));
    first.unmount();
    render(tree("rescue", no));
    expect(gateText()).not.toContain("shown");
  });

  it("pilot off, server «no» → settled in the server HTML: no place is held for a link that cannot come", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    expect(renderToString(tree("rescue", no))).toContain("hidden/settled");
  });

  it("a server «yes» whose browser read FAILED does not pin the link either", async () => {
    get.mockRejectedValue(new Error("down"));
    const first = render(tree("rescue", yes));
    await flush();
    expect(gateText()).toBe("shown/settled");
    first.unmount();
    get.mockResolvedValue({ data: [] });
    render(tree("rescue", no));
    expect(gateText()).not.toContain("shown");
  });

  it("a cached «yes» pins the link for the visit (MEH-3125)", async () => {
    seedCache("rescue", true);
    const first = render(tree("rescue", no));
    expect(gateText()).toBe("shown/settled");
    first.unmount();
    sessionStorage.clear();
    get.mockResolvedValue({ data: [] });
    render(tree("rescue", no));
    expect(gateText()).toBe("shown/settled");
  });

  it("pilot off, server «yes» (a stale page from before the switch) → hidden, and nothing is asked", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    render(tree("rescue", yes));
    await flush();
    expect(gateText()).toBe("hidden/settled");
    expect(get).not.toHaveBeenCalled();
  });
});

describe("supplyFromCounts — the server's counts become the four answers", () => {
  it("applies each gate's own threshold", () => {
    expect(
      supplyFromCounts({ eventsUpcoming: 1, experiences: EXPERIENCES_NAV_THRESHOLD, groupBuys: 1, rescue: 1 }),
    ).toEqual({ events: true, experiences: true, groupBuys: true, rescue: true });
    expect(
      supplyFromCounts({ eventsUpcoming: 0, experiences: EXPERIENCES_NAV_THRESHOLD - 1, groupBuys: 0, rescue: 0 }),
    ).toEqual({ events: false, experiences: false, groupBuys: false, rescue: false });
  });

  it("an unknown count stays unknown, never «no»", () => {
    expect(supplyFromCounts({ eventsUpcoming: null, experiences: null, groupBuys: null, rescue: null })).toEqual(UNKNOWN);
  });
});
