// MEH-4783: «שיתוף» on /favorites. The cells: 0 / 1 / many businesses, with the
// link off or on, the panel closed or open, and a share state that failed to load.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";

import he from "@/messages/he.json";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import FavoritesShare from "@/app/[locale]/favorites/FavoritesShare";

const user = { id: "u1" };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user, loading: false }) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/use-back-closes", () => ({ default: () => {} }));

const TOKEN = "t".repeat(22);
const URL = `${window.location.origin}/favorites/shared/${TOKEN}`;
const share = he.favorites.share;
const PATH = "/users/me/favorites-share";

const draw = (count) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <SWRConfig value={{ provider: () => new Map() }}>
        <FavoritesShare count={count} />
      </SWRConfig>
    </NextIntlClientProvider>,
  );
const opener = () => screen.queryByTestId("favorites-share-open");
const openPanel = async () => {
  fireEvent.click(await screen.findByTestId("favorites-share-open"));
  return screen.findByRole("dialog", { name: share.title });
};
const setSheet = (fn) => Object.defineProperty(navigator, "share", { value: fn, configurable: true });

beforeEach(() => {
  vi.clearAllMocks();
  setSheet(undefined);
  api.get.mockResolvedValue({ data: { token: null } });
});

describe("the button", () => {
  it("is not drawn with nothing saved and no link", async () => {
    draw(0);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    // Given time after the answer, not only right after the question.
    await expect(screen.findByTestId("favorites-share-open", {}, { timeout: 200 })).rejects.toThrow();
  });

  it("stays when the link's state failed to load, so a live link can still be stopped", async () => {
    api.get.mockRejectedValue(new Error("down"));
    draw(0);
    await openPanel();
    expect(await screen.findByTestId("favorites-share-retry")).toBeTruthy();
  });

  it.each([1, 5])("is drawn with %i saved, and the panel starts closed", (count) => {
    draw(count);
    expect(opener()).not.toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stays with nothing saved while a link is live, so it can be stopped", async () => {
    api.get.mockResolvedValue({ data: { token: TOKEN } });
    draw(0);
    await openPanel();
    expect(await screen.findByTestId("favorites-share-stop")).toBeTruthy();
  });
});

describe("the panel", () => {
  it("says who sees what before a link exists, and makes one only on the tap", async () => {
    api.post.mockResolvedValue({ data: { token: TOKEN } });
    draw(1);
    await openPanel();
    expect(await screen.findByText(share.intro)).toBeTruthy();
    expect(screen.getByText(share.scope)).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("favorites-share-create"));
    expect(await screen.findByText(URL)).toBeTruthy();
    expect(screen.getByTestId("favorites-share-live")).toHaveFocus();
    expect(api.post).toHaveBeenCalledWith(PATH);
  });

  it("with no share sheet offers the copy only", async () => {
    api.get.mockResolvedValue({ data: { token: TOKEN } });
    draw(5);
    await openPanel();
    expect(await screen.findByTestId("favorites-share-copy")).toBeTruthy();
    expect(screen.queryByTestId("favorites-share-send")).toBeNull();
  });

  it("sends the link through the phone's own sheet", async () => {
    const sheet = vi.fn().mockResolvedValue(undefined);
    setSheet(sheet);
    api.get.mockResolvedValue({ data: { token: TOKEN } });
    draw(5);
    await openPanel();
    fireEvent.click(await screen.findByTestId("favorites-share-send"));
    expect(sheet).toHaveBeenCalledWith({ text: he.favorites.shared.og_title, url: URL });
  });

  it("asks once before stopping, then closes and says so", async () => {
    api.get.mockResolvedValue({ data: { token: TOKEN } });
    api.delete.mockResolvedValue({});
    draw(5);
    await openPanel();
    fireEvent.click(await screen.findByTestId("favorites-share-stop"));
    expect(screen.getByText(share.stop_note)).toBeTruthy();
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("favorites-share-stop-confirm"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.delete).toHaveBeenCalledWith(PATH);
    expect(showToast.success).toHaveBeenCalledWith(share.stopped);
    await openPanel();
    expect(screen.getByTestId("favorites-share-create")).toBeTruthy();
  });

  it("a stop that failed keeps the link on screen and says so", async () => {
    api.get.mockResolvedValue({ data: { token: TOKEN } });
    api.delete.mockRejectedValue({ response: { status: 500 } });
    draw(5);
    await openPanel();
    fireEvent.click(await screen.findByTestId("favorites-share-stop"));
    fireEvent.click(screen.getByTestId("favorites-share-stop-confirm"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(URL)).toBeTruthy();
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it("says a stop failed even when the panel was closed meanwhile", async () => {
    let fail;
    api.get.mockResolvedValue({ data: { token: TOKEN } });
    api.delete.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    draw(5);
    await openPanel();
    fireEvent.click(await screen.findByTestId("favorites-share-stop"));
    fireEvent.click(screen.getByTestId("favorites-share-stop-confirm"));
    fireEvent.click(screen.getByRole("button", { name: he.common.aria.close }));
    await act(async () => fail({ response: { status: 500 } }));
    expect(showToast.error).toHaveBeenCalled();
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it("puts «keep sharing» where the stop button was, so a double tap keeps the link", async () => {
    api.get.mockResolvedValue({ data: { token: TOKEN } });
    draw(5);
    await openPanel();
    fireEvent.click(await screen.findByTestId("favorites-share-stop"));
    const [first] = within(screen.getByRole("group", { name: share.stop_note })).getAllByRole("button");
    expect(first).toHaveTextContent(share.cancel);
    expect(first).toHaveFocus();
    fireEvent.click(first);
    expect(screen.getByTestId("favorites-share-stop")).toHaveFocus();
  });

  it("a state that failed to load is an error with a retry, never «create»", async () => {
    api.get.mockRejectedValueOnce(new Error("down")).mockResolvedValue({ data: { token: TOKEN } });
    draw(5);
    await openPanel();
    fireEvent.click(await screen.findByTestId("favorites-share-retry"));
    expect(screen.queryByTestId("favorites-share-create")).toBeNull();
    expect(await screen.findByText(URL)).toBeTruthy();
  });
});
