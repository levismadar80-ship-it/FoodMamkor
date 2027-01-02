/**
 * MEH-3135: what a person hears after an action, everywhere it was missing.
 * A save names the favorites and links there; a removal happens at once and
 * «ביטול» puts back exactly what was there. Real he.json, the real toast and
 * its Toaster, the real caches; only the API and the session are stand-ins.
 * Cells: saved / removed / undone / undo refused, then again / saved again
 * meanwhile / signed out meanwhile / the heart itself left the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useState, useSyncExternalStore } from "react";
import he from "../messages/he.json";

const auth = vi.hoisted(() => ({ user: null, loading: false }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/i18n/navigation", async () => {
  const { default: NextLink } = await import("next/link");
  return {
    Link: ({ prefetch: _p, ...rest }) => <NextLink prefetch={false} {...rest} />,
    useRouter: () => ({ push: vi.fn() }),
    usePathname: () => "/",
  };
});
vi.mock("@/lib/use-israel-today", async (original) => ({ ...(await original()), useNow: () => new Date("2027-01-10T10:00:00Z") }));

import api from "@/lib/api";
import CardHeart from "@/components/CardHeart";
import FavoriteButton from "@/components/FavoriteButton";
import SaveButton from "@/components/SaveButton";
import ProductOrganizer from "@/components/ProductOrganizer";
import OpeningDateField from "@/components/dashboard/OpeningDateField";
import Toaster from "@/components/Toaster";
import CartRemindersUnsubscribe from "@/app/[locale]/unsubscribe/cart-reminders/UnsubscribeClient";
import { VisitRoutePill, VisitRouteTile } from "@/app/[locale]/map/components/VisitRoute";
import { ensureFavoritesLoaded, isFavorited, resetFavoritesCache, setFavoritedLocal, subscribeFavorites } from "@/lib/favorites-cache";
import { addGuestFavorite, getGuestFavoriteIds } from "@/lib/guest-favorites";
import { isSaved, resetSavedCache } from "@/lib/saved-cache";
import { closeToast, getToasts } from "@/lib/toast";
import { MAX_ROUTE_STOPS, addRouteStop, clearRoute, getRouteStops } from "@/lib/visit-route";

const T = he.favorites.button;
const UNDO = he.common.undo;
const ID = "11111111-1111-4111-8111-111111111111";
const ALERTS = { notify_new_product: false, whatsapp_opt_in: true, push_subscription: { endpoint: "https://fcm.googleapis.com/x" } };
const HELD = { saved_at: "2026-01-05T09:30:00Z", alerts: ALERTS };

const show = (ui) => render(
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    <main>{ui}</main>
    <Toaster />
  </NextIntlClientProvider>,
);
const undo = async () => fireEvent.click(await screen.findByRole("button", { name: UNDO }));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  resetFavoritesCache();
  resetSavedCache();
  clearRoute();
  auth.user = { id: "u1", producer_id: null };
  api.get.mockResolvedValue({ data: [] });
  api.post.mockResolvedValue({ data: {} });
  api.put.mockResolvedValue({ data: [] });
  api.delete.mockResolvedValue({ data: { undo: HELD } });
});
afterEach(() => act(() => getToasts().forEach((t) => closeToast(t.key))));

const HEARTS = [
  ["a business card", () => <CardHeart producer={{ id: ID, name: "חווה" }} />, `/users/me/favorites/${ID}`, () => isFavorited(ID), T.saved_business_toast],
  ["the business page's heart", () => <FavoriteButton producerId={ID} variant="gallery" />, `/users/me/favorites/${ID}`, () => isFavorited(ID), T.saved_business_toast],
  ["a recipe", () => <SaveButton itemType="recipe" itemId={ID} itemName="עוגה" />, `/users/me/saved/recipe/${ID}`, () => isSaved("recipe", ID), T.saved_toast],
];

describe.each(HEARTS)("%s", (_name, heart, url, inList, savedText) => {
  const press = () => fireEvent.click(within(screen.getByRole("main")).getByRole("button"));
  const pressed = () => within(screen.getByRole("main")).getByRole("button").getAttribute("aria-pressed");
  const saveThenRemove = async () => {
    press();
    await screen.findByText(savedText);
    await waitFor(() => expect(within(screen.getByRole("main")).getByRole("button")).not.toHaveAttribute("aria-busy"));
    press();
    await screen.findByText(T.removed_toast);
  };

  it("saved: says where, with the way there", async () => {
    show(heart());
    press();
    expect(await screen.findByText(savedText)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: T.see_list })).toHaveAttribute("href", expect.stringMatching(/\/favorites$/));
  });

  it("removed at once; «ביטול» sends back what the removal answered, and fills the heart after the server has it", async () => {
    show(heart());
    await saveThenRemove();
    expect(api.delete).toHaveBeenCalledWith(url); // sent already, not held for the toast
    expect(inList()).toBe(false);
    let answer;
    api.post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    await undo();
    expect(api.post).toHaveBeenLastCalledWith(url, HELD);
    expect(inList()).toBe(false);
    await act(async () => answer({ data: {} }));
    expect(inList()).toBe(true);
    expect(pressed()).toBe("true");
  });

  it("an undo the server refused says so, and works on the second try", async () => {
    show(heart());
    await saveThenRemove();
    api.post.mockRejectedValueOnce({ response: { status: 500 } });
    await undo();
    expect(await screen.findByText(T.undo_failed)).toBeInTheDocument();
    expect(inList()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: he.error.retry }));
    await waitFor(() => expect(inList()).toBe(true));
    expect(api.post).toHaveBeenLastCalledWith(url, HELD);
  });

  it("a removal the server no longer had offers nothing to undo", async () => {
    show(heart());
    press();
    await screen.findByText(savedText);
    api.delete.mockRejectedValueOnce({ response: { status: 404 } });
    press();
    await waitFor(() => expect(api.delete).toHaveBeenCalled());
    await waitFor(() => expect(inList()).toBe(false));
    expect(screen.queryByRole("button", { name: UNDO })).toBeNull();
  });

  it("saved again from the heart: the message of the removal is replaced", async () => {
    show(heart());
    await saveThenRemove();
    await waitFor(() => expect(within(screen.getByRole("main")).getByRole("button")).not.toHaveAttribute("aria-busy"));
    press();
    await screen.findByText(savedText);
    expect(screen.queryByRole("button", { name: UNDO })).toBeNull();
  });

  it("the heart is tapped while «ביטול» is on its way: one save, with its settings", async () => {
    show(heart());
    await saveThenRemove();
    await waitFor(() => expect(within(screen.getByRole("main")).getByRole("button")).not.toHaveAttribute("aria-busy"));
    api.post.mockClear();
    let answer;
    api.post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    await undo();
    press();
    await act(async () => answer({ data: {} }));
    await waitFor(() => expect(pressed()).toBe("true"));
    expect(api.post.mock.calls).toEqual([[url, HELD]]);
  });

  it("signed out meanwhile: «ביטול» writes nothing into the next person's account", async () => {
    show(heart());
    await saveThenRemove();
    act(() => resetFavoritesCache());
    api.post.mockClear();
    await undo();
    expect(api.post).not.toHaveBeenCalled();
  });
});

it("the card's count: a tap during «ביטול» counts one save once", async () => {
  let count = 4;
  const add = (/** @type {number} */ by) => { count += by; };
  show(<CardHeart producer={{ id: ID, name: "חווה" }} onCountChange={add} />);
  const heart = within(screen.getByRole("main")).getByRole("button");
  fireEvent.click(heart);
  await screen.findByText(T.saved_business_toast);
  await waitFor(() => expect(heart).not.toHaveAttribute("aria-busy"));
  expect(count).toBe(5);
  fireEvent.click(heart);
  await screen.findByText(T.removed_toast);
  expect(count).toBe(4);
  await waitFor(() => expect(heart).not.toHaveAttribute("aria-busy"));
  let answer;
  api.post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  await undo();
  fireEvent.click(heart);
  await act(async () => answer({ data: {} }));
  await waitFor(() => expect(heart).not.toHaveAttribute("aria-busy"));
  expect(count).toBe(5);
});

describe("a heart that leaves the page with its card (/favorites)", () => {
  function List() {
    const on = useSyncExternalStore(subscribeFavorites, () => isFavorited(ID), () => false);
    return on ? <CardHeart producer={{ id: ID, name: "חווה" }} /> : <p>ריק</p>;
  }

  it("«ביטול» outlives it, takes the focus, and brings the card back", async () => {
    await ensureFavoritesLoaded();
    show(<List />);
    act(() => setFavoritedLocal(ID, true));
    const heart = await screen.findByTestId("card-heart");
    await waitFor(() => expect(heart).toHaveAttribute("aria-pressed", "true"));
    heart.focus();
    fireEvent.click(heart);
    expect(await screen.findByText("ריק")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: UNDO })).toHaveFocus());
    await undo();
    expect(await screen.findByTestId("card-heart")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
  });
});

it("the business page answers a save itself: no toast, and an old «ביטול» goes", async () => {
  const onFavorited = vi.fn();
  show(<FavoriteButton producerId={ID} variant="quiet" onFavorited={onFavorited} />);
  const press = () => fireEvent.click(within(screen.getByRole("main")).getByRole("button"));
  press();
  await waitFor(() => expect(onFavorited).toHaveBeenCalledTimes(1));
  expect(getToasts()).toHaveLength(0);
  press();
  await screen.findByRole("button", { name: UNDO });
  press();
  await waitFor(() => expect(onFavorited).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("button", { name: UNDO })).toBeNull();
});

it("a guest's removal goes back to its own place, without the account API", async () => {
  auth.user = null;
  ["c", ID, "a"].forEach(addGuestFavorite); // newest first: a, ID, c
  show(<CardHeart producer={{ id: ID, name: "חווה" }} />);
  fireEvent.click(screen.getByTestId("card-heart"));
  expect(getGuestFavoriteIds()).toEqual(["a", "c"]);
  await undo();
  await waitFor(() => expect(getGuestFavoriteIds()).toEqual(["a", ID, "c"]));
  expect(api.post).not.toHaveBeenCalled();
});

describe("a stop of the route", () => {
  const stop = (n) => ({ key: `k${n}`, producerId: `p${n}`, main: true, name: `עסק ${n}`, place: "", lat: 32, lng: 34 + n, path: `/producer/p${n}` });
  const keys = () => getRouteStops().map((s) => s.key);
  const open = async (count) => {
    for (let n = 1; n <= count; n += 1) addRouteStop(stop(n));
    show(<VisitRoutePill />);
    fireEvent.click(screen.getByTestId("map-route-pill"));
    await screen.findByTestId("map-route-dialog"); // its own download
  };
  const removeStop = (n) => fireEvent.click(screen.getByRole("button", { name: `להסיר את עסק ${n} מהמסלול` }));

  it("one of many returns to its place, with the list still open", async () => {
    await open(3);
    removeStop(2);
    expect(keys()).toEqual(["k1", "k3"]);
    await undo();
    expect(keys()).toEqual(["k1", "k2", "k3"]);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("full: the message opens the route, where a stop can be removed", async () => {
    for (let n = 1; n <= MAX_ROUTE_STOPS; n += 1) addRouteStop(stop(n));
    show(<><VisitRoutePill /><div data-testid="hidden-map"><VisitRoutePill /></div><VisitRouteTile producer={{ id: "p9", name: "עסק 9", locations: [{ lat: 32.1, lng: 34.9, precision: "exact", is_primary: true }] }} /></>);
    fireEvent.click(screen.getByTestId("map-route-tile"));
    // jsdom draws nothing, so it is told which of the two maps is on screen.
    const rects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function rectsOf() {
      return this.matches('[data-testid="hidden-map"], [data-testid="hidden-map"] *') ? [] : [{}];
    });
    fireEvent.click(await screen.findByRole("button", { name: he.map.route.title }));
    rects.mockRestore();
    expect(await screen.findAllByRole("dialog")).toHaveLength(1);
  });

  it("clearing the route offers the same", async () => {
    await open(3);
    fireEvent.click(screen.getByTestId("map-route-clear"));
    expect(keys()).toEqual([]);
    expect(await screen.findByText(he.map.route.cleared)).toBeInTheDocument();
    await undo();
    expect(keys()).toEqual(["k1", "k2", "k3"]);
  });

  it("a route that filled up meanwhile says so and keeps the new stop", async () => {
    await open(MAX_ROUTE_STOPS);
    removeStop(1);
    act(() => { addRouteStop(stop(9)); });
    await undo();
    expect(await screen.findByText(he.map.route.full)).toBeInTheDocument();
    expect(keys()).toEqual(["k2", "k3", "k4", "k9"]);
  });
});

it("an opening date returns, sent as a change from «no date»", async () => {
  const onSaved = vi.fn();
  show(<OpeningDateField openingDate="2027-02-01" onSaved={onSaved} />);
  fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.availability.opening_date_remove }));
  await undo();
  await waitFor(() => expect(onSaved).toHaveBeenLastCalledWith("2027-02-01"));
  expect(api.put).toHaveBeenLastCalledWith("/producers/me", { opening_date: "2027-02-01", seen: { opening_date: null } });
});

describe("a deleted product group", () => {
  const hours = { start: "07:00", end: "12:00" };
  const GROUPS = [{ id: "g0", name: "מאפים" }, { id: "g1", name: "לחמים", hours }, { id: "g2", name: "עוגות" }];
  const products = ["p0", "p1", "p2"].map((id, i) => ({ id, name: `מוצר ${i}`, position: i, group_id: i < 2 ? "g1" : null }));

  const remove = async () => {
    api.get.mockResolvedValue({ data: GROUPS });
    let made = 0;
    api.put.mockImplementation((url, body) => {
      if (url.endsWith("/assign")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: body.groups.map((g) => ({ ...GROUPS.find((x) => x.id === g.id), ...g, id: g.id ?? `new${(made += 1)}` })) });
    });
    function Owner() {
      const [list, setList] = useState(products);
      return <ProductOrganizer products={list} onProductsChange={setList} />;
    }
    show(<Owner />);
    fireEvent.click(screen.getByTestId("product-organizer-open"));
    fireEvent.click((await screen.findAllByTestId("product-group-delete"))[1]);
    await screen.findByText(he.settings.products.organize.group_deleted);
  };
  const sent = (end) => api.put.mock.calls.filter(([u]) => u.endsWith(end)).map(([, body]) => body);

  it("returns with its name, hours, place and products", async () => {
    await remove();
    await undo();
    await waitFor(() => expect(sent("/assign")).toEqual([{ moves: [{ group_id: "new1", product_ids: ["p0", "p1"] }] }]));
    expect(sent("/product-groups").at(-1).groups).toEqual([
      { id: "g0", name: "מאפים" }, { name: "לחמים", hours }, { id: "g2", name: "עוגות" },
    ]);
  });

  it("the group itself failed to come back: says so once, and the second try brings it", async () => {
    await remove();
    api.put.mockRejectedValueOnce(new Error("offline"));
    await undo();
    expect(await screen.findByText(he.settings.products.organize.group_undo_failed)).toBeInTheDocument();
    expect(screen.queryByText(he.settings.products.organize.save_failed)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: he.error.retry }));
    await waitFor(() => expect(sent("/assign")).toEqual([{ moves: [{ group_id: "new1", product_ids: ["p0", "p1"] }] }]));
  });

  it("the products failed to move back: the second try does not make the group twice", async () => {
    await remove();
    const answer = api.put.getMockImplementation();
    let refused = false;
    api.put.mockImplementation((url, body) => {
      if (url.endsWith("/assign") && !refused) {
        refused = true;
        return Promise.reject({ response: { status: 500 } });
      }
      return answer(url, body);
    });
    await undo();
    expect(await screen.findByText(he.settings.products.organize.group_undo_failed)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: he.error.retry }));
    await waitFor(() => expect(sent("/assign")).toHaveLength(2));
    expect(sent("/product-groups")).toHaveLength(2); // the delete, and one group made
  });
});

it("the cart-reminder page links to the settings it names", async () => {
  show(<CartRemindersUnsubscribe token="tok" />);
  const link = await screen.findByRole("link", { name: he.cart_reminder_unsubscribe.cta_settings });
  expect(link).toHaveAttribute("href", expect.stringMatching(/\/settings\?tab=emails$/));
});
