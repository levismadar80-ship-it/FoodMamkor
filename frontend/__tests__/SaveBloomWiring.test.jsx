import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

/**
 * Save bloom wiring (Sapir 07/12/2026, thread «Add small delightful touches
 * to the site»): the card heart plays the seeds on a save, from the button
 * that was tapped, and stays quiet on an unsave. The animation itself is
 * tested in SaveBloom.test.js.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HE = JSON.parse(readFileSync(path.join(HERE, "..", "messages", "he.json"), "utf8"));
const lookup = (obj, dotted) => dotted.split(".").reduce((o, k) => o?.[k], obj);

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => {
    const full = ns ? `${ns}.${key}` : key;
    const v = lookup(HE, full);
    return typeof v === "string" ? v : full;
  },
  useLocale: () => "he",
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next/image", () => ({ default: ({ src, alt }) => <img src={src} alt={alt} /> }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

const { authState, apiMock, toastSpy, favCache, bloomSpy } = vi.hoisted(() => ({
  bloomSpy: vi.fn(),
  authState: { user: null },
  apiMock: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
  toastSpy: vi.fn(),
  favCache: { ids: new Set() },
}));

vi.mock("@/lib/auth-context", () => ({ useAuth: () => authState }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/toast", () => ({
  showToast: {
    success: (...args) => toastSpy("success", ...args),
    error: (...args) => toastSpy("error", ...args),
    info: (...args) => toastSpy("info", ...args),
  },
}));
vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: () => Promise.resolve(favCache.ids),
  isFavorited: (id) => favCache.ids.has(id),
  setFavoritedLocal: (id, value) => {
    if (value) favCache.ids.add(id);
    else favCache.ids.delete(id);
  },
  subscribeFavorites: () => () => {},
}));

vi.mock("@/lib/save-bloom", () => ({ playSaveBloom: (...args) => bloomSpy(...args) }));

import ProducerCard from "@/components/ProducerCard";
import FavoriteButton from "@/components/FavoriteButton";

const producer = {
  id: "producer-1",
  name: "חוות השקמה",
  city: "רחובות",
  images: [],
  availability_state: "accepting_orders",
  reviews_count: 0,
  categories: [],
};

beforeEach(() => {
  authState.user = null;
  apiMock.get.mockReset().mockResolvedValue({ data: {} });
  apiMock.post.mockReset().mockResolvedValue({ data: {} });
  apiMock.delete.mockReset().mockResolvedValue({ data: {} });
  toastSpy.mockClear();
  bloomSpy.mockClear();
  favCache.ids = new Set();
});

describe("save bloom · card heart", () => {
  it("a signed-in save plays the seeds from the tapped heart", async () => {
    authState.user = { id: "u1", producer_id: null };
    render(<ProducerCard producer={producer} />);
    const heart = screen.getByTestId("card-heart");
    fireEvent.click(heart);
    await waitFor(() => expect(apiMock.post).toHaveBeenCalled());
    expect(bloomSpy).toHaveBeenCalledTimes(1);
    expect(bloomSpy.mock.calls[0][0]).toBe(heart);
  });

  it("an unsave plays nothing", async () => {
    authState.user = { id: "u1", producer_id: null };
    favCache.ids.add("producer-1");
    render(<ProducerCard producer={producer} />);
    const heart = screen.getByTestId("card-heart");
    await waitFor(() => expect(heart).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(heart);
    await waitFor(() => expect(apiMock.delete).toHaveBeenCalled());
    expect(bloomSpy).not.toHaveBeenCalled();
  });

  it("a guest save plays once, and taking it back plays nothing (MEH-4785)", () => {
    render(<ProducerCard producer={producer} />);
    const heart = screen.getByTestId("card-heart");
    fireEvent.click(heart);
    fireEvent.click(heart);
    expect(bloomSpy).toHaveBeenCalledTimes(1);
    expect(bloomSpy.mock.calls[0][0]).toBe(heart);
  });
});

describe("save bloom · business page heart", () => {
  it("a signed-in save plays the seeds from the tapped button", async () => {
    authState.user = { id: "u1", producer_id: null };
    render(<FavoriteButton producerId="producer-1" variant="quiet" />);
    const button = screen.getByRole("button", { pressed: false });
    fireEvent.click(button);
    await waitFor(() => expect(apiMock.post).toHaveBeenCalled());
    expect(bloomSpy).toHaveBeenCalledTimes(1);
    expect(bloomSpy.mock.calls[0][0]).toBe(button);
  });

  it("an unsave plays nothing", async () => {
    authState.user = { id: "u1", producer_id: null };
    favCache.ids.add("producer-1");
    render(<FavoriteButton producerId="producer-1" variant="quiet" />);
    const button = await screen.findByRole("button", { pressed: true });
    fireEvent.click(button);
    await waitFor(() => expect(apiMock.delete).toHaveBeenCalled());
    expect(bloomSpy).not.toHaveBeenCalled();
  });

  it("a guest save that the browser blocked plays nothing", () => {
    const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    render(<FavoriteButton producerId="producer-1" />);
    fireEvent.click(screen.getAllByRole("button")[0]);
    blocked.mockRestore();
    expect(bloomSpy).not.toHaveBeenCalled();
  });
});
