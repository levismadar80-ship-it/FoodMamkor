/**
 * MEH-339 — the «סרטון» chip on a business page and the owner's VideoCard.
 * Chip cells: no video · YouTube (closed → open) · Instagram · Facebook.
 * Card cells: empty · pending · live · live + pending · rejected · broken.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";
import api from "@/lib/api";
import VideoChip from "@/components/VideoChip";
import { VideoCard } from "@/app/[locale]/producer/dashboard/edit/cards";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1" }, loading: false }),
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

const G = he.gallery;
const V = he.dashboard.producer.video;
const YT = { provider: "youtube", id: "dQw4w9WgXcQ", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", plays_in_page: true };
const IG = { provider: "instagram", id: "reel/C1a2B3c4D5e", url: "https://www.instagram.com/reel/C1a2B3c4D5e/", plays_in_page: false };
const FB = { provider: "facebook", id: "v/1234567890123", url: "https://www.facebook.com/watch/?v=1234567890123", plays_in_page: false };

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <SWRConfig value={{ provider: () => new Map() }}>{ui}</SWRConfig>
    </NextIntlClientProvider>,
  );

describe("VideoChip", () => {
  it("no video → nothing", () => {
    const { container } = wrap(<VideoChip video={null} producerName="מאפייה" />);
    expect(container.innerHTML).toBe("");
  });

  it("YouTube: no iframe before the tap; the tap opens a youtube-nocookie player", () => {
    wrap(<VideoChip video={YT} producerName="מאפייה" />);
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: G.video_dialog_title.replace("{name}", "מאפייה") }));
    const frame = screen.getByTestId("video-iframe");
    expect(frame.getAttribute("src")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&playsinline=1",
    );
    expect(frame.getAttribute("title")).toBe(G.video_dialog_title.replace("{name}", "מאפייה"));
  });

  it("the video's window closes on its X and on Escape, and the page behind it does not scroll", () => {
    wrap(<VideoChip video={YT} producerName="מאפייה" />);
    const open = () => fireEvent.click(screen.getByRole("button", { name: G.video_dialog_title.replace("{name}", "מאפייה") }));
    open();
    expect(document.body.style.overflow).toBe("hidden");
    // YouTube allows nothing over its player: the X is not inside the player's box.
    expect(within(screen.getByTestId("video-iframe").parentElement).queryByRole("button")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: G.video_close }));
    expect(screen.queryByTestId("video-dialog")).toBeNull();
    expect(document.body.style.overflow).not.toBe("hidden");
    open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("video-dialog")).toBeNull();
  });

  it.each([
    [IG, "אינסטגרם"],
    [FB, "פייסבוק"],
  ])("%s.provider opens outside in a new tab, never an iframe", (video, providerName) => {
    wrap(<VideoChip video={video} producerName="מאפייה" />);
    const link = screen.getByTestId("video-chip");
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe(video.url);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("aria-label")).toContain(providerName);
    fireEvent.click(link);
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("a YouTube id of the wrong shape is never put in an iframe src", () => {
    wrap(<VideoChip video={{ ...YT, id: "x\"><script>" }} producerName="מאפייה" />);
    expect(screen.getByTestId("video-chip").tagName).toBe("A");
  });
});

const owner = (over = {}) => ({ live: null, pending: null, pending_at: null, rejection_reason: null, status: "unchecked", ...over });

describe("VideoCard", () => {
  beforeEach(() => vi.clearAllMocks());

  async function renderCard(state) {
    api.get.mockResolvedValue({ data: state });
    wrap(<VideoCard />);
    await waitFor(() => expect(api.get.mock.calls[0]?.[0]).toBe("/producers/me/video"));
  }

  it("empty → the link field, no remove button", async () => {
    await renderCard(owner());
    await screen.findByText(V.input_label);
    expect(screen.queryByTestId("video-remove")).toBeNull();
  });

  it("pending, nothing live → waiting line and its hint", async () => {
    await renderCard(owner({ pending: IG }));
    await screen.findByTestId("video-pending");
    expect(screen.getByText(V.pending_hint)).toBeTruthy();
  });

  it("live + pending → both, and the 'previous stays' hint", async () => {
    await renderCard(owner({ live: YT, pending: IG }));
    await screen.findByText(V.pending_hint_with_live);
    expect(screen.getByText(YT.url)).toBeTruthy();
    expect(screen.getByText(IG.url)).toBeTruthy();
  });

  it("rejected → the reason", async () => {
    await renderCard(owner({ rejection_reason: "לא של העסק" }));
    const box = await screen.findByTestId("video-rejected");
    expect(box.textContent).toContain("לא של העסק");
  });

  it("broken → the broken notice instead of the live link", async () => {
    await renderCard(owner({ live: YT, status: "broken" }));
    await screen.findByTestId("video-broken");
    expect(screen.queryByText(YT.url)).toBeNull();
  });

  it("submit saves the link and shows it as the one in the shop", async () => {
    await renderCard(owner());
    api.put.mockResolvedValue({ data: owner({ live: IG }) });
    const input = await screen.findByTestId("video-input");
    fireEvent.change(input, { target: { value: IG.url } });
    fireEvent.click(screen.getByTestId("video-submit"));
    await screen.findByText(V.sent);
    expect(api.put).toHaveBeenCalledWith("/producers/me/video", { url: IG.url });
    expect(screen.getByText(IG.url)).toBeTruthy();
    expect(screen.queryByTestId("video-pending")).toBeNull();
  });

  it("remove asks once more, and only the confirm deletes", async () => {
    await renderCard(owner({ live: YT }));
    api.delete.mockResolvedValue({ data: owner() });
    fireEvent.click(await screen.findByTestId("video-remove"));
    expect(api.delete).not.toHaveBeenCalled();
    expect(screen.getByText(V.remove_confirm_live)).toBeTruthy();
    fireEvent.click(screen.getByTestId("video-remove-confirm"));
    await screen.findByText(V.removed);
    expect(api.delete).toHaveBeenCalledWith("/producers/me/video");
  });

  it("broken + a new link waiting → the plain hint, not 'the previous one stays'", async () => {
    await renderCard(owner({ live: YT, pending: IG, status: "broken" }));
    await screen.findByTestId("video-pending");
    expect(screen.getByText(V.pending_hint)).toBeTruthy();
    expect(screen.queryByText(V.pending_hint_with_live)).toBeNull();
  });
});
