/**
 * «פורסם» beside «נדחה» said a rejected recipe is on the site. Only an approved
 * recipe says whether it is published; every other row shows a dash.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import Recipes from "@/app/[locale]/admin/recipes/page";

const recipe = (id, status) => ({ id, title: `מתכון ${id}`, producer_name: "מאפיית הדגמה", moderation_status: status, published: true, created_at: "2026-12-01T09:00:00Z" });
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [recipe("a", "rejected"), recipe("b", "approved"), recipe("c", "pending")] })) } }));

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: "admin-1", role: "admin" }, loading: false }) }));

const R = he.admin.recipes;
const cell = (name) => {
  const at = screen.getAllByRole("columnheader").findIndex((h) => h.textContent.includes(R.columns.published));
  const row = screen.getAllByRole("row").find((r) => within(r).queryByText(name));
  return within(row).getAllByRole("cell")[at];
};

describe("admin recipes: the publication column", () => {
  it("only the approved row says it is published", async () => {
    render(<NextIntlClientProvider locale="he" messages={he}><Recipes /></NextIntlClientProvider>);
    for (const [status, id, says] of [["rejected", "a", "—"], ["approved", "b", R.published_yes]]) {
      fireEvent.click(await screen.findByTestId(`admin-recipes-tab-${status}`));
      await screen.findByText(`מתכון ${id}`);
      expect(cell(`מתכון ${id}`)).toHaveTextContent(says);
    }
  });
});
