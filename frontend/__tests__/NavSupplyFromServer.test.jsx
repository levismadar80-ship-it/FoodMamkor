import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";

/**
 * MEH-4060 — the conditional nav links («אירועים», «חוויות», «קבוצות רכישה»,
 * «סלי הפתעה») are decided on the server. The layout reads the supply once and
 * hands it down through NavSupplyProvider; each gate hook starts from that
 * answer, so the server HTML and the first frame in the browser already show
 * (or hide) the link. Before this, every hook started hidden + unsettled and
 * asked the API from the browser, and the link landed seconds after the page.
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

describe.each(GATES)("%s gate with a server answer (MEH-4060)", (gate) => {
  it("true → the server HTML already shows the link, settled", () => {
    expect(renderToString(tree(gate, { ...UNKNOWN, [gate]: true }))).toContain("shown/settled");
  });

  it("false → the server HTML already hides it, settled (no held place)", () => {
    expect(renderToString(tree(gate, { ...UNKNOWN, [gate]: false }))).toContain("hidden/settled");
  });

  it("true → the first client render shows it and no request leaves", () => {
    render(tree(gate, { ...UNKNOWN, [gate]: true }));
    expect(screen.getByTestId("gate").textContent).toBe("shown/settled");
    expect(get).not.toHaveBeenCalled();
  });

  it("unknown → hidden and pending on the server, then the browser asks as before", async () => {
    expect(renderToString(tree(gate, UNKNOWN))).toContain("hidden/pending");
    render(tree(gate, UNKNOWN));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  });
});

describe("no provider at all (a test or a story that mounts a nav alone)", () => {
  it.each(GATES)("%s behaves as unknown", async (gate) => {
    render(<Probe gate={gate} />);
    expect(screen.getByTestId("gate").textContent).toBe("hidden/pending");
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  });
});

describe("rescue: a server «no» can be an hour old, the bags are today's", () => {
  it("server false, the browser's fresh read finds a bag → the link arrives", async () => {
    get.mockReturnValue(Promise.resolve({ data: [{ id: "bag" }] }));
    render(tree("rescue", { ...UNKNOWN, rescue: false }));
    await waitFor(() => expect(screen.getByTestId("gate").textContent).toBe("shown/settled"));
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
