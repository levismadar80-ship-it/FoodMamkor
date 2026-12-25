/** Deleting a recipe asks first, by its name; «ביטול» deletes nothing (lib/use-ask-first.jsx). */
import { it, expect, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { confirmAsked } from "./helpers/ask-first";
import { FreshSwr } from "./helpers/fresh-swr";

const auth = { user: { id: "u1", role: "producer", email_verified: true }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth, useOptionalAuth: () => auth }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children, ...rest }) => <a {...rest}>{children}</a>, useRouter: () => ({ push: vi.fn() }) }));
const api = vi.hoisted(() => ({ get: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));

const { default: RecipesPage } = await import("@/app/[locale]/producer/dashboard/recipes/page");

it("asks by the recipe's name, and deletes only on the confirm", async () => {
  api.get.mockResolvedValue({ data: [{ id: "r1", title: "עוגת שמרים", status: "approved", created_at: "2026-12-01T10:00:00Z" }] });
  api.delete.mockResolvedValue({ status: 204 });
  render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}><RecipesPage /></NextIntlClientProvider>, { wrapper: FreshSwr });
  await screen.findByText("עוגת שמרים");
  const trash = screen.getAllByRole("button").find((b) => /מחיק|מחק/.test(b.textContent + b.getAttribute("aria-label")));
  fireEvent.click(trash);
  expect(screen.getByRole("dialog")).toHaveTextContent("עוגת שמרים");
  fireEvent.click(screen.getByTestId("ask-first-cancel"));
  expect(api.delete).not.toHaveBeenCalled();
  fireEvent.click(trash);
  confirmAsked(api.delete);
  await waitFor(() => expect(api.delete).toHaveBeenCalledTimes(1));
});
