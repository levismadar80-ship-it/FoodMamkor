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
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  useRouter: () => nav.router,
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }), useOptionalAuth: () => ({ user: null }) }));

import BlockUserConfirm from "@/components/admin/BlockUserConfirm";
import CitiesAutocomplete from "@/components/CitiesAutocomplete";
import { ProposeDialog } from "@/components/dashboard/orders/OrderDialogs";
import Toaster from "@/components/Toaster";
import Dialog from "@/components/ui/Dialog";
import { closeToast, dismissToast, getToasts, showToast } from "@/lib/toast";
import { useHomePage } from "@/lib/use-home-page";

const offline = () => Promise.reject(new Error("Network Error"));

beforeEach(() => {
  api.get.mockReset();
  act(() => [...getToasts()].forEach((x) => closeToast(x.key)));
});

describe("a message while a window is open", () => {
  const stack = () => screen.getByRole("status");

  it("is drawn above the window, at the top", () => {
    render(<><div role="dialog" aria-modal="true" aria-label="w" /><Toaster /></>);
    act(() => showToast.error("לא נשמר"));
    expect(stack().className).toMatch(/\bz-toast-over-window\b/);
    expect(stack().className).toMatch(/(^| )top-/);
    expect(stack().className).not.toMatch(/(^| )bottom-/);
  });

  // The real window, not a stand-in: on a phone its sheet covers the bottom of
  // the screen in both directions, and there is no width at which the stack stays there.
  it.each([["a phone sheet", true], ["a centred window", false]])("%s: every message is above it, once, and leaves", (_, mobileSheet) => {
    render(<><Dialog mobileSheet={mobileSheet} label="שליחה" onClose={() => {}}><p>x</p></Dialog><Toaster /></>);
    act(() => {
      showToast.success("נשמר", { id: "ok" });
      showToast.error("ראשונה", { id: "a" });
      showToast.error("שנייה", { id: "b" });
    });
    expect(stack().className).toMatch(/\bz-toast-over-window\b/);
    expect(stack().className).not.toMatch(/(^| )(md:)?bottom-/);
    for (const text of ["נשמר", "ראשונה", "שנייה"]) expect(stack()).toContainElement(screen.getByText(text));
    act(() => ["ok", "a", "b"].forEach(dismissToast));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("a window that opens over a message lifts it, and one that closes does not make it jump", async () => {
    const page = (open) => <><Dialog mobileSheet open={open} label="שליחה" onClose={() => {}}><p>x</p></Dialog><Toaster /></>;
    const { rerender } = render(page(false));
    act(() => showToast.success("נשמר", { id: "ok" }));
    expect(stack().className).toMatch(/\bz-toast\b(?!-)/);
    rerender(page(true));
    await waitFor(() => expect(stack().className).toMatch(/\bz-toast-over-window\b/));
    expect(screen.getAllByText("נשמר")).toHaveLength(1);
    rerender(page(false));
    await act(async () => {});
    expect(stack().className).toMatch(/\bz-toast-over-window\b/);
    act(() => { dismissToast("ok"); });
    act(() => showToast.success("הבאה", { id: "next" }));
    expect(stack().className).toMatch(/\bz-toast\b(?!-)/);
  });

  it("follows a window that opens after it was raised, and one that closes", async () => {
    // Approving a business that is missing something: the reason is raised
    // before React has drawn the window that opens with it.
    const { rerender } = render(<Toaster />);
    act(() => showToast.info("חסרה תמונה"));
    expect(stack().className).toMatch(/\bz-toast\b(?!-)/);
    const page = (open) => <>{<Toaster />}{open && <div role="dialog" aria-modal="true" aria-label="w" />}</>;
    rerender(page(true));
    await waitFor(() => expect(stack().className).toMatch(/\bz-toast-over-window\b/));
    rerender(page(false));
    await waitFor(() => expect(stack().className).toMatch(/\bz-toast\b(?!-)/));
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
  api.get.mockResolvedValue({ data: { business_name: null, open_bookings: 0, own_orders: 0, own_repeats: 0 } });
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
