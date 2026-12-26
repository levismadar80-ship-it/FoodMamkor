/** Deleting a recipe asks nothing: it can be brought back (lib/use-undo-rows.js, OwnerListsUndo.test.jsx). */
import { it, expect, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { FreshSwr } from "./helpers/fresh-swr";

const auth = { user: { id: "u1", role: "producer", email_verified: true }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth, useOptionalAuth: () => auth }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("./helpers/plain-link")).PlainLink, useRouter: () => ({ push: vi.fn() }) }));
// Leaving the screen sends the delete; its answer would reach a cache that closed with the test.
const api = vi.hoisted(() => ({ get: vi.fn(), delete: vi.fn(() => new Promise(() => {})) }));
vi.mock("@/lib/api", () => ({ default: api }));

const { default: RecipesPage } = await import("@/app/[locale]/producer/dashboard/recipes/page");

it("asks nothing: the row goes, and nothing is sent while «ביטול המחיקה» is still open", async () => {
  api.get.mockResolvedValue({ data: [{ id: "r1", title: "עוגת שמרים", status: "approved", created_at: "2026-12-01T10:00:00Z" }] });
  render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}><RecipesPage /></NextIntlClientProvider>, { wrapper: FreshSwr });
  await screen.findByText("עוגת שמרים");
  fireEvent.click(screen.getByRole("button", { name: "אפשרויות עבור: עוגת שמרים" }));
  fireEvent.click(screen.getByRole("menuitem", { name: he.dashboard.producer.manage_experiences.action_delete }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(screen.queryByText("עוגת שמרים")).toBeNull());
  expect(api.delete).not.toHaveBeenCalled();
});

it("a published recipe says so once, on its badge (MEH-4467)", async () => {
  api.get.mockResolvedValue({ data: [{ id: "r2", title: "לחם שיפון", moderation_status: "approved", published: true, created_at: "2026-12-01T10:00:00Z" }] });
  render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}><RecipesPage /></NextIntlClientProvider>, { wrapper: FreshSwr });
  await screen.findByText("לחם שיפון");
  expect(screen.getAllByText(/פורסם/)).toHaveLength(1);
});
