import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import LinkEverywhere, { LINK_PLACES } from "@/components/producer/LinkEverywhere";
import ShareVisitsLine from "@/components/producer/ShareVisitsLine";

// MEH-3331 — «קישור אחד לכל מקום» rows and the insights share-visits line.
// Toggle states per row: unticked / ticked, persisted per business, and the
// card survives storage that throws. Count states for the line: absent / 0
// (hidden) / 1 / many.

const copyMock = vi.hoisted(() => ({ copyText: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/clipboard", () => copyMock);
const toastMock = vi.hoisted(() => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/toast", () => toastMock);
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns}.${k}${v ? JSON.stringify(v) : ""}`,
}));

const producer = { id: "p1", slug: "test-bakery" };
const KEY = "mehamakor.link-everywhere.p1";

beforeEach(() => {
  window.localStorage.clear();
  copyMock.copyText.mockClear();
  toastMock.showToast.error.mockClear();
});

describe("LinkEverywhere", () => {
  it("renders one row per place, none ticked on a first visit", () => {
    render(<LinkEverywhere producer={producer} />);
    expect(LINK_PLACES).toEqual(["instagram", "facebook", "google", "whatsapp", "website"]);
    for (const place of LINK_PLACES) {
      expect(screen.getByTestId(`link-place-${place}`)).toBeTruthy();
      expect(screen.getByTestId(`link-done-${place}`).getAttribute("aria-pressed")).toBe("false");
    }
  });

  it("copies a link tagged with from=share and the row's place as utm_source", async () => {
    render(<LinkEverywhere producer={producer} />);
    fireEvent.click(screen.getByTestId("link-copy-google"));
    await waitFor(() => expect(copyMock.copyText).toHaveBeenCalledTimes(1));
    const url = new URL(copyMock.copyText.mock.calls[0][0]);
    expect(url.pathname).toBe("/p/test-bakery");
    expect(url.searchParams.get("from")).toBe("share");
    expect(url.searchParams.get("utm_source")).toBe("google");
    await waitFor(() => expect(screen.getByTestId("link-copy-google").textContent).toContain("links.copied"));
  });

  it("ticks and unticks a row, and keeps the ticks for this business across mounts", () => {
    const { unmount } = render(<LinkEverywhere producer={producer} />);
    fireEvent.click(screen.getByTestId("link-done-instagram"));
    expect(screen.getByTestId("link-done-instagram").getAttribute("aria-pressed")).toBe("true");
    expect(JSON.parse(window.localStorage.getItem(KEY))).toEqual(["instagram"]);
    unmount();

    render(<LinkEverywhere producer={producer} />);
    expect(screen.getByTestId("link-done-instagram").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("link-done-facebook").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByTestId("link-done-instagram"));
    expect(screen.getByTestId("link-done-instagram").getAttribute("aria-pressed")).toBe("false");
    expect(JSON.parse(window.localStorage.getItem(KEY))).toEqual([]);
  });

  it("ignores a stored value that is not a list of known places", () => {
    window.localStorage.setItem(KEY, JSON.stringify(["instagram", "tiktok"]));
    render(<LinkEverywhere producer={producer} />);
    expect(screen.getByTestId("link-done-instagram").getAttribute("aria-pressed")).toBe("true");
  });

  it("still works when storage throws", () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(<LinkEverywhere producer={producer} />);
    fireEvent.click(screen.getByTestId("link-done-whatsapp"));
    expect(screen.getByTestId("link-done-whatsapp").getAttribute("aria-pressed")).toBe("true");
    get.mockRestore();
    set.mockRestore();
  });

  // MEH-2854 — the website row copies our badge's HTML, not a bare link.
  it("copies the badge HTML: one link to the business page, counted as a share, holding only the badge image", async () => {
    render(<LinkEverywhere producer={producer} />);
    expect(screen.getByTestId("link-website-badge").getAttribute("src")).toContain("/site-badge.svg");
    expect(screen.getByTestId("link-copy-website").textContent).toContain("links.website.copy");
    fireEvent.click(screen.getByTestId("link-copy-website"));
    await waitFor(() => expect(copyMock.copyText).toHaveBeenCalledTimes(1));
    const html = copyMock.copyText.mock.calls[0][0];
    expect(html).not.toMatch(/<script/i);
    // Raw text, not the parsed DOM: DOMParser would accept a bare "&" too.
    expect(html).toContain("?from=share&amp;utm_source=badge&amp;utm_medium=owner_share");
    expect(html).not.toMatch(/&(?!amp;|quot;|lt;|gt;)/);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const links = doc.querySelectorAll("a");
    expect(links).toHaveLength(1);
    const url = new URL(links[0].getAttribute("href"));
    expect(url.pathname).toBe("/test-bakery");
    expect(url.searchParams.get("from")).toBe("share");
    expect(url.searchParams.get("utm_source")).toBe("badge");
    expect(links[0].textContent).toBe("");
    const img = links[0].querySelector("img");
    expect(new URL(img.getAttribute("src")).pathname).toBe("/site-badge.svg");
    expect(img.getAttribute("alt")).toBe("story.canvas.owner.links.website.badge_alt");
  });

  it("keeps ticks saved before the website row existed, and ticks the new row", () => {
    window.localStorage.setItem(KEY, JSON.stringify(["instagram", "facebook", "google", "whatsapp"]));
    render(<LinkEverywhere producer={producer} />);
    expect(screen.getByTestId("link-done-whatsapp").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("link-done-website").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByTestId("link-done-website"));
    expect(JSON.parse(window.localStorage.getItem(KEY))).toContain("website");
  });

  it("shows an error and no «copied» when the copy fails", async () => {
    copyMock.copyText.mockImplementationOnce(() => Promise.resolve(false));
    render(<LinkEverywhere producer={producer} />);
    fireEvent.click(screen.getByTestId("link-copy-website"));
    await waitFor(() => expect(toastMock.showToast.error).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("link-copy-website").textContent).not.toContain("links.copied");
  });

  it("renders nothing for a business without a public slug", () => {
    const { container } = render(<LinkEverywhere producer={{ id: "p2" }} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("ShareVisitsLine", () => {
  it("is hidden on a payload without the key, and at 0", () => {
    const a = render(<ShareVisitsLine windows={undefined} />);
    expect(a.container.innerHTML).toBe("");
    const b = render(<ShareVisitsLine windows={{ last_7d: 0, last_30d: 0, total: 4 }} />);
    expect(b.container.innerHTML).toBe("");
  });

  it("shows the 30-day count, for one visit and for many", () => {
    const { rerender } = render(<ShareVisitsLine windows={{ last_30d: 1 }} />);
    expect(screen.getByTestId("insights-share-visits").textContent).toContain('share_visits{"count":1}');
    rerender(<ShareVisitsLine windows={{ last_7d: 2, last_30d: 7, total: 9 }} />);
    expect(screen.getByTestId("insights-share-visits").textContent).toContain('share_visits{"count":7}');
  });
});
