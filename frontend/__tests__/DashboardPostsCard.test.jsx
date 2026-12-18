/**
 * MEH-4569 — «עדכונים» on the «עדכונים והטבות» page: the owner writes a short
 * update, it lists with its end date, and she can delete it. Real he.json copy.
 *
 * Cells: 0 live (empty line) · 1 live (listed) · 10 live (form gives way to the
 * cap note) · publish (sends body, image, days; clears the form) · delete
 * (asks once, then removes) · too long (publish disabled) · pending business
 * (a line says it shows after approval) · failed load (retry).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

import { PostsCard } from "@/app/[locale]/producer/dashboard/offer/PostsCard";

const T = he.producer.posts;
const post = (id, body = `עדכון ${id}`) => ({
  id: String(id),
  body,
  image_url: null,
  created_at: "2026-12-11T10:00:00",
  expires_at: "2027-01-10T10:00:00",
});
const renderCard = (props = {}) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
      <PostsCard approved reportDirty={vi.fn()} {...props} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.delete.mockReset();
});

describe("PostsCard (MEH-4569)", () => {
  it("no live updates: the form and the empty line", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderCard();
    expect(await screen.findByTestId("posts-empty")).toBeTruthy();
    expect(screen.getByTestId("posts-body")).toBeTruthy();
    expect(screen.queryByTestId("posts-not-approved")).toBeNull();
  });

  it("one live update is listed with its end date", async () => {
    api.get.mockResolvedValue({ data: [post(1, "יצאה גבינה חדשה")] });
    renderCard();
    const items = await screen.findAllByTestId("posts-item");
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toContain("יצאה גבינה חדשה");
    expect(items[0].textContent).toContain("מוצג עד");
  });

  it("ten live updates: the form gives way to the cap note", async () => {
    api.get.mockResolvedValue({ data: Array.from({ length: 10 }, (_, i) => post(i)) });
    renderCard();
    expect(await screen.findByTestId("posts-full")).toBeTruthy();
    expect(screen.queryByTestId("posts-body")).toBeNull();
    expect(screen.getByTestId("posts-full").textContent).toContain("10");
  });

  it("publishing sends the text and the length, then clears the form", async () => {
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: post(9, "פתחנו דוכן בשוק") });
    const reportDirty = vi.fn();
    renderCard({ reportDirty });
    const box = await screen.findByTestId("posts-body");
    fireEvent.change(box, { target: { value: "  פתחנו דוכן בשוק " } });
    expect(reportDirty).toHaveBeenLastCalledWith("posts", true);
    fireEvent.click(screen.getByRole("radio", { name: T.days_7 }));
    fireEvent.click(screen.getByTestId("posts-publish"));
    await screen.findByTestId("posts-published");
    expect(api.post).toHaveBeenCalledWith("/producers/me/posts", { body: "פתחנו דוכן בשוק", image_url: null, days: 7 });
    expect(screen.getByTestId("posts-body").value).toBe("");
    expect(screen.getAllByTestId("posts-item")).toHaveLength(1);
    // The clean report comes from a passive effect, which React runs in its
    // own scheduler task after the commit that showed «posts-published». The
    // findBy above returns once that DOM is there, with only a setTimeout(0)
    // in between, so a loaded runner can read reportDirty before the effect
    // (PR 6456, vitest 3/3, 13/12: last call was still ("posts", true)).
    // Reproduced here by delaying React's scheduler 30 ms: red before, green now.
    await waitFor(() => expect(reportDirty).toHaveBeenLastCalledWith("posts", false));
  });

  it("over 300 characters: publish is disabled", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderCard();
    fireEvent.change(await screen.findByTestId("posts-body"), { target: { value: "א".repeat(301) } });
    expect(screen.getByTestId("posts-publish").disabled).toBe(true);
  });

  it("delete asks once, then removes the update", async () => {
    api.get.mockResolvedValue({ data: [post(1), post(2)] });
    api.delete.mockResolvedValue({ data: null });
    renderCard();
    const first = (await screen.findAllByTestId("posts-delete"))[0];
    fireEvent.click(first);
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("posts-delete-confirm"));
    await waitFor(() => expect(screen.getAllByTestId("posts-item")).toHaveLength(1));
    expect(api.delete).toHaveBeenCalledWith("/producers/me/posts/1");
  });

  it("a business not approved yet sees that updates show after approval", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderCard({ approved: false });
    expect((await screen.findByTestId("posts-not-approved")).textContent).toBe(T.not_approved_note);
    // The vacation switch is not on the dashboard yet, so no hint links to it.
    expect(screen.queryByTestId("posts-closed-hint")).toBeNull();
  });

  it("a failed load offers a retry that loads the list", async () => {
    api.get.mockRejectedValueOnce(new Error("network")).mockResolvedValue({ data: [post(3)] });
    renderCard();
    const box = await screen.findByTestId("posts-load-error");
    fireEvent.click(box.querySelector("button"));
    expect(await screen.findAllByTestId("posts-item")).toHaveLength(1);
  });
});
