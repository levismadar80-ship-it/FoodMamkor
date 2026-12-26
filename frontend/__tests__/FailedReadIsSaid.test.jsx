// @vitest-environment jsdom
/**
 * MEH-4467: every button on the site was pressed with the network cut. These
 * are the ones that hid it: old rows under a new title, an empty choice, a
 * button that did nothing, and an error message drawn behind an open window.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import he from "@/messages/he.json";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("next-intl", () => {
  const cache = new Map();
  return {
    useLocale: () => "he",
    useTranslations: (scope) => {
      if (!cache.has(scope)) {
        cache.set(scope, (key) => `${scope ? `${scope}.` : ""}${key}`.split(".").reduce((o, k) => o?.[k], he) ?? key);
      }
      return cache.get(scope);
    },
  };
});
const nav = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => nav.router }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch: _p, ...rest }) => <a href={String(href)} {...rest}>{children}</a>,
  useRouter: () => nav.router,
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }), useOptionalAuth: () => ({ user: null }) }));

import BlockUserConfirm from "@/components/admin/BlockUserConfirm";
import CitiesAutocomplete from "@/components/CitiesAutocomplete";
import { ProposeDialog } from "@/components/dashboard/orders/OrderDialogs";
import Toaster from "@/components/Toaster";
import { closeToast, getToasts, showToast } from "@/lib/toast";
import { useHomePage } from "@/lib/use-home-page";

const offline = () => Promise.reject(new Error("Network Error"));

beforeEach(() => {
  api.get.mockReset();
  act(() => [...getToasts()].forEach((x) => closeToast(x.key)));
});

describe("a message while a window is open", () => {
  const stack = () => document.querySelector('[role="status"][aria-live="polite"]');

  it("is drawn above the window, at the top", () => {
    render(<><div role="dialog" aria-modal="true" aria-label="w" /><Toaster /></>);
    act(() => showToast.error("לא נשמר"));
    expect(stack().className).toMatch(/\bz-toast-over-window\b/);
    expect(stack().className).toMatch(/(^| )top-/);
    expect(stack().className).not.toMatch(/(^| )bottom-/);
  });

  it("stays at the bottom when no window is open", () => {
    render(<Toaster />);
    act(() => showToast.error("לא נשמר"));
    expect(stack().className).toMatch(/\bz-toast\b(?!-)/);
    expect(stack().className).toMatch(/(^| )bottom-/);
  });
});

describe("the home list", () => {
  it("a city whose businesses did not load offers to read them again", async () => {
    api.get.mockImplementation(() => Promise.resolve({ data: [], headers: {} }));
    const { result } = renderHook(() => useHomePage({ initialProducers: [], initialCategories: [], initialStats: {} }));
    api.get.mockImplementation((url) => (url === "/producers" ? offline() : Promise.resolve({ data: [], headers: {} })));
    act(() => result.current.handleCitySelected("חיפה"));
    await waitFor(() => expect(result.current.retryFeed).toBeTypeOf("function"));

    api.get.mockImplementation(() => Promise.resolve({ data: [], headers: {} }));
    await act(async () => { await result.current.retryFeed(); });
    const reads = api.get.mock.calls.filter(([url]) => url === "/producers");
    expect(reads.some(([, o]) => o?.params?.delivery_city === "חיפה")).toBe(true);
    expect(result.current.retryFeed).toBeNull();
  });

  it("«surprise me» says it when it could not pick", async () => {
    api.get.mockImplementation(() => Promise.resolve({ data: [], headers: {} }));
    const { result } = renderHook(() => useHomePage({ initialProducers: [], initialCategories: [], initialStats: {} }));
    api.get.mockImplementation(offline);
    await act(async () => { await result.current.handleSurprise(); });
    expect(getToasts().some((x) => x.type === "error")).toBe(true);
  });
});

it("blocking a user: a failed check can be repeated in the window", async () => {
  api.get.mockImplementationOnce(offline);
  render(<BlockUserConfirm user={{ id: "u1", name: "נועה" }} busy={false} onConfirm={() => {}} onClose={() => {}} />);
  const again = await screen.findByTestId("block-confirm-retry");
  expect(screen.queryByTestId("block-confirm-submit")).toBeNull();
  api.get.mockResolvedValue({ data: { business_name: null, open_bookings: 0 } });
  fireEvent.click(again);
  await waitFor(() => expect(screen.getByTestId("block-confirm-submit")).not.toBeDisabled());
});

it("offering another time: times that did not load are not «no other time»", () => {
  const readSlots = vi.fn();
  const order = { id: "o1", fulfilment: "pickup", is_custom: false };
  const { rerender } = render(<ProposeDialog order={order} slots={null} readSlots={readSlots} onClose={() => {}} onDone={() => {}} />);
  expect(screen.queryByText(he.dashboard.producer.orders.actions.propose_same_slot)).toBeNull();
  fireEvent.click(screen.getByTestId("order-propose-slots-error-retry"));
  expect(readSlots).toHaveBeenCalledTimes(1);
  rerender(<ProposeDialog order={order} slots={[]} readSlots={readSlots} onClose={() => {}} onDone={() => {}} />);
  expect(screen.getByText(he.dashboard.producer.orders.actions.propose_same_slot)).toBeTruthy();
});

it("the towns field says the list did not load, and keeps what was typed", async () => {
  api.get.mockImplementation(offline);
  render(<CitiesAutocomplete value={[]} onChange={() => {}} />);
  const input = screen.getByRole("combobox");
  fireEvent.change(input, { target: { value: "חיפה" } });
  expect((await screen.findByTestId("cities-read-error")).textContent).toBeTruthy();
  fireEvent.blur(input);
  expect(input).toHaveValue("חיפה");
});
