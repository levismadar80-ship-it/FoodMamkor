/**
 * MEH-2863 — a page Next keeps alive (cacheComponents → React <Activity>) runs
 * its effects again when it is shown again (Back). The list on screen is the
 * one she left, so a data effect that runs again with the same inputs must
 * refresh quietly: no skeleton over the list, and /map does not load again.
 * The reshow is driven by React's own <Activity>, the mechanism Next uses.
 */
import { Activity } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import GroupBuysClient from "@/app/[locale]/group-buys/GroupBuysClient";
import { FreshSwr } from "./helpers/fresh-swr";
import { useProducersFeed } from "@/app/[locale]/map/state/useProducersFeed";
import api from "@/lib/api";

// The list ends with «פתחו קבוצת רכישה» (HostAddCta), which reads the session.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
  useLocale: () => "he",
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("next/image", () => ({ default: (props) => <img alt="" {...props} /> }));
// MEH-3080: the desktop city is the row + LocationModal now. Stand-in: an
// input that picks the city the way the dialog does (onSelectCity).
vi.mock("@/components/LocationModal", () => ({
  default: ({ currentCity, onSelectCity }) => (
    <input data-testid="city-input" value={currentCity} onChange={(e) => onSelectCity(e.target.value)} />
  ),
}));
vi.mock("@/components/CitySearch", () => ({
  default: ({ value, onChange, onSubmit }) => (
    <input data-testid="city-input" value={value} onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Enter") onSubmit(e.currentTarget.value); }} />
  ),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn() } }));

const GB = {
  id: "gb-1",
  producer_id: "p-1",
  producer_name: "מאפיית רוח השדה",
  producer_image_url: null,
  title: "שק קמח כוסמין",
  product_name: "קמח כוסמין",
  status: "open",
  deadline: "2099-01-01T00:00:00Z",
  city: "זכרון יעקב",
  fulfillment_note: null,
  min_participants: 5,
  max_participants: 20,
  commits_count: 2,
  price_per_unit_regular: "18.00",
  price_per_unit_group: "13.00",
  user_committed: false,
  user_commit: null,
};
const COUNTS = { open: 1, funded: 0, fulfilled: 0 };
const listCalls = () => api.get.mock.calls.filter(([url, cfg]) => url === "/group-buys" && cfg?.params?.status);
const never = () => new Promise(() => {});

beforeEach(() => {
  api.get.mockReset();
  api.get.mockImplementation((url) =>
    Promise.resolve({ data: url === "/group-buys/counts" ? COUNTS : [GB] }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("/group-buys shown again (Back)", () => {
  const Page = ({ mode }) => (
    <FreshSwr><Activity mode={mode}>
      <GroupBuysClient initialItems={[GB]} initialCounts={COUNTS} />
    </Activity></FreshSwr>
  );

  it("keeps the filtered list on screen and refreshes it in the background", async () => {
    // MEH-4467: the list is an SWR read, which skips a request for the same key
    // within 2 s of the last one (dedupingInterval). A real Back comes later
    // than that, so the clock is moved past it before the reshow.
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "Date"] });
    const { rerender } = render(<Page mode="visible" />);
    // a city filter: a non-seeded list, the case that used to flash the skeleton
    fireEvent.change(screen.getByTestId("city-input"), { target: { value: "זכרון יעקב" } });
    fireEvent.keyDown(screen.getByTestId("city-input"), { key: "Enter" });
    await waitFor(() => expect(listCalls().at(-1)[1].params.city).toBe("זכרון יעקב"));
    await waitFor(() => expect(screen.getAllByTestId("group-buy-card")).toHaveLength(1));
    const before = listCalls().length;

    // the refresh on reshow never answers: whatever shows is what the reshow drew
    api.get.mockImplementation(never);
    await act(async () => vi.advanceTimersByTime(2500));
    await act(async () => rerender(<Page mode="hidden" />));
    await act(async () => rerender(<Page mode="visible" />));

    await waitFor(() => expect(listCalls().length).toBe(before + 1)); // still refreshed
    vi.useRealTimers();
    expect(screen.getAllByTestId("group-buy-card")).toHaveLength(1); // no skeleton
  });

  it("after a failed load, a reshow never shows the empty state", async () => {
    const { rerender } = render(<Page mode="visible" />);
    api.get.mockImplementation((url) =>
      url === "/group-buys/counts" ? Promise.resolve({ data: COUNTS }) : Promise.reject(new Error("down")),
    );
    fireEvent.change(screen.getByTestId("city-input"), { target: { value: "זכרון יעקב" } });
    fireEvent.keyDown(screen.getByTestId("city-input"), { key: "Enter" });
    expect(await screen.findByTestId("group-buys-error")).toBeTruthy();

    // the reload on reshow fails too: the page must still say it failed
    await act(async () => rerender(<Page mode="hidden" />));
    await act(async () => rerender(<Page mode="visible" />));
    expect(await screen.findByTestId("group-buys-error")).toBeTruthy();
    expect(screen.queryByTestId("group-buys-empty")).toBeNull();
  });
});

describe("/map feed shown again (Back)", () => {
  const SHOP = { id: 1, name: "מאפיית אורה", lat: 32.1, lng: 34.8, images: [] };

  it("does not load the catalog again and keeps its list", async () => {
    api.get.mockImplementation((url) => Promise.resolve({ data: url === "/producers" ? [SHOP] : [] }));
    let mode = "visible";
    const wrapper = ({ children }) => <Activity mode={mode}>{children}</Activity>;
    const { result, rerender } = renderHook(() => useProducersFeed(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const producerCalls = () => api.get.mock.calls.filter(([url]) => url === "/producers").length;
    const before = producerCalls();
    expect(before).toBe(1);

    api.get.mockImplementation(never);
    mode = "hidden";
    await act(async () => rerender());
    mode = "visible";
    await act(async () => rerender());

    expect(producerCalls()).toBe(before);
    expect(result.current.loading).toBe(false);
    expect(result.current.allProducers).toHaveLength(1);
  });

  it("loads again on reshow when the first load failed", async () => {
    api.get.mockImplementation((url) =>
      url === "/producers" ? Promise.reject(new Error("down")) : Promise.resolve({ data: [] }),
    );
    let mode = "visible";
    const wrapper = ({ children }) => <Activity mode={mode}>{children}</Activity>;
    const { result, rerender } = renderHook(() => useProducersFeed(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.allProducers).toHaveLength(0);

    api.get.mockImplementation((url) => Promise.resolve({ data: url === "/producers" ? [SHOP] : [] }));
    mode = "hidden";
    await act(async () => rerender());
    mode = "visible";
    await act(async () => rerender());
    await waitFor(() => expect(result.current.allProducers).toHaveLength(1));
  });
});
