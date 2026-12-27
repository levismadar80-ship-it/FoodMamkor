/**
 * MEH-4467: «הסתרה» on the suggestion rows of «מה ממתין לטיפול». Only the
 * menu and allergens rows carry the ⋮ «לא רלוונטי לעסק שלנו»; orders,
 * reviews and the rest are someone waiting for an answer and never hide.
 * The allergens row is hidden with its count and comes back when more
 * products are left unmarked. After a hide, a «ביטול» line stays even when
 * the card has no row left.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));
const put = vi.fn();
vi.mock("@/lib/api", () => ({ default: { put: (...a) => put(...a) } }));

import OwnerAttentionCard from "@/components/producer/OwnerAttentionCard";

const A = he.dashboard.producer.attention;
const Q = he.dashboard.producer.questions;
const UNDO = he.common.undo;

const none = { unreplied_reviews: 0, new_signups: [], funded_group_buys: 0 };
const renderCard = (attention, hints = []) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OwnerAttentionCard attention={attention} producer={{ id: 7, dismissed_hints: hints }} />
    </NextIntlClientProvider>,
  );
const hideRow = (testId) => {
  fireEvent.click(within(screen.getByTestId(testId)).getByRole("button", { name: /^אפשרויות עבור: / }));
  fireEvent.click(screen.getByRole("menuitem", { name: Q.not_relevant }));
};
const ok = (hints) => ({ data: { dismissed_hints: hints, customer_questions_missing: [] } });

beforeEach(() => put.mockReset());

describe("OwnerAttentionCard «הסתרה» (MEH-4467)", () => {
  it("only the menu and allergens rows have the ⋮; orders and reviews do not", () => {
    renderCard({ ...none, pending_orders: 2, unreplied_reviews: 1, products: 0, products_no_allergens: 0 });
    expect(within(screen.getByTestId("owner-attention-menu")).getAllByRole("button")).toHaveLength(1);
    expect(within(screen.getByTestId("owner-attention-orders")).queryByRole("button")).toBeNull();
    expect(within(screen.getByTestId("owner-attention-reviews")).queryByRole("button")).toBeNull();
  });

  it("hiding the allergens row saves its count; «ביטול» brings it back", async () => {
    renderCard({ ...none, unreplied_reviews: 1, products: 4, products_no_allergens: 3 });
    put.mockResolvedValueOnce(ok(["attention:allergens:3"]));
    hideRow("owner-attention-allergens");
    expect(put).toHaveBeenCalledWith("/producers/me/dismissed-hints", { key: "attention:allergens:3", dismissed: true });
    expect(await screen.findByText(A.allergens_hidden)).toBeTruthy();
    expect(screen.queryByTestId("owner-attention-allergens")).toBeNull();
    put.mockResolvedValueOnce(ok([]));
    fireEvent.click(screen.getByRole("button", { name: UNDO }));
    expect(put).toHaveBeenLastCalledWith("/producers/me/dismissed-hints", { key: "attention:allergens:3", dismissed: false });
    expect(await screen.findByTestId("owner-attention-allergens")).toBeTruthy();
  });

  it("a hidden allergens row stays hidden at the same or a lower count, and comes back above it", () => {
    const { unmount } = renderCard({ ...none, unreplied_reviews: 1, products: 4, products_no_allergens: 3 }, ["attention:allergens:3"]);
    expect(screen.queryByTestId("owner-attention-allergens")).toBeNull();
    unmount();
    const view = renderCard({ ...none, unreplied_reviews: 1, products: 4, products_no_allergens: 2 }, ["attention:allergens:3"]);
    expect(screen.queryByTestId("owner-attention-allergens")).toBeNull();
    view.unmount();
    renderCard({ ...none, unreplied_reviews: 1, products: 6, products_no_allergens: 5 }, ["attention:allergens:3"]);
    expect(screen.getByTestId("owner-attention-allergens")).toBeTruthy();
  });

  it.each([
    ["all fixed: the hide is forgotten", 0, { key: "attention:allergens:3", dismissed: false }],
    ["some fixed: the hide keeps the new count", 1, { key: "attention:allergens:1", dismissed: true }],
    ["nothing fixed", 3, null],
    ["a count the server could not read", -1, null],
  ])("a hidden row returns when products are added after a fix: %s", async (_name, count, sent) => {
    put.mockReset();
    put.mockResolvedValue(ok([]));
    renderCard({ ...none, unreplied_reviews: 1, products: 4, products_no_allergens: count }, ["attention:allergens:3"]);
    if (sent) await waitFor(() => expect(put).toHaveBeenCalledWith("/producers/me/dismissed-hints", sent));
    else expect(put).not.toHaveBeenCalled();
    expect(put.mock.calls.length).toBe(sent ? 1 : 0);
  });

  it("a hidden menu row stays hidden; with nothing else waiting the card is not rendered", () => {
    const { container } = renderCard({ ...none, products: 0 }, ["attention:menu"]);
    expect(container.innerHTML).toBe("");
  });

  it("hiding the only row keeps the card with its «ביטול» line", async () => {
    renderCard({ ...none, products: 0 });
    put.mockResolvedValueOnce(ok(["attention:menu"]));
    hideRow("owner-attention-menu");
    expect(await screen.findByText(A.menu_hidden)).toBeTruthy();
    expect(screen.queryByTestId("owner-attention-menu")).toBeNull();
    expect(screen.getByRole("button", { name: UNDO })).toBeTruthy();
  });

  it("a failed save leaves the row and says so", async () => {
    renderCard({ ...none, products: 0 });
    put.mockRejectedValueOnce(new Error("500"));
    hideRow("owner-attention-menu");
    expect(await screen.findByText(he.settings.profile.save_error_fallback)).toBeTruthy();
    expect(screen.getByTestId("owner-attention-menu")).toBeTruthy();
  });

  // MEH-4823: products with no photo, the same counted hide.
  it("the photos row: none at 0, one / two / many, hidden by its count and back when it grows", () => {
    const att = (n) => ({ ...none, products: 9, products_no_photo: n });
    const { unmount } = renderCard(att(0));
    expect(screen.queryByTestId("owner-attention-photos")).toBeNull();
    unmount();
    for (const [n, words] of [[1, "למוצר אחד אין תמונה"], [2, "ל-2 מוצרים אין תמונה"], [9, "ל-9 מוצרים אין תמונה"]]) {
      const view = renderCard(att(n), ["attention:allergens:50"]);
      expect(screen.getByTestId("owner-attention-photos").textContent).toContain(words);
      view.unmount();
    }
    const view = renderCard(att(3), ["attention:photos:3"]);
    expect(screen.queryByTestId("owner-attention-photos")).toBeNull();
    view.unmount();
    renderCard(att(4), ["attention:photos:3"]);
    expect(screen.getByTestId("owner-attention-photos")).toBeTruthy();
  });

  it("hiding the photos row saves its count and says when it comes back", async () => {
    put.mockResolvedValue(ok(["attention:photos:3"]));
    renderCard({ ...none, products: 4, products_no_photo: 3 });
    hideRow("owner-attention-photos");
    expect(await screen.findByText(A.photos_hidden)).toBeTruthy();
    expect(put.mock.calls[0][1]).toEqual({ key: "attention:photos:3", dismissed: true });
  });
});

// MEH-4467: the page contradicts itself (backend page_contradictions.py).
const price = { kind: "price", key: "attention:check:price:aaaaaaaa", quote: "52", product: "חלה", price: 15 };
const delivery = { kind: "delivery_on", key: "attention:check:delivery_on:bbbbbbbb", quote: "משלוחים לכל הארץ", product: null, price: null };
const checkRow = (kind) => screen.queryByTestId(`owner-attention-check-${kind}`);

describe("OwnerAttentionCard page checks (MEH-4467)", () => {
  it("none, one and all four, each with a link to its own field", () => {
    let view = renderCard({ ...none, page_checks: [], kashrut_ends_on: null });
    expect(view.container.innerHTML).toBe("");
    view.unmount();
    view = renderCard({ ...none, page_checks: [price] });
    expect(checkRow("price").textContent).toContain("«52\u00A0₪»");
    expect(checkRow("price").textContent).toContain("חלה");
    expect(checkRow("price").textContent).toContain("15");
    view.unmount();
    view = renderCard({ ...none, page_checks: [{ ...price, quote: "החל מ-52 ₪" }] });
    expect(checkRow("price").textContent).toContain("«החל מ-52\u00A0₪»");
    view.unmount();
    renderCard({
      ...none,
      page_checks: [price, delivery, { ...delivery, kind: "delivery_off", key: "c" }, { ...delivery, kind: "pickup", key: "d" }],
    });
    const hrefs = ["price", "delivery_on", "delivery_off", "pickup"].map((k) => within(checkRow(k)).getByRole("link").getAttribute("href"));
    expect(hrefs).toEqual(["pricing", "delivery", "delivery", "locations"].map((a) => `/producer/dashboard/edit#${a}`));
  });

  it("«אין כאן טעות» hides the row under its key, says so, and «ביטול» brings it back", async () => {
    renderCard({ ...none, page_checks: [price, delivery] });
    put.mockResolvedValueOnce(ok([price.key]));
    fireEvent.click(within(checkRow("price")).getByRole("button"));
    fireEvent.click(screen.getByRole("menuitem", { name: A.check_ok }));
    expect(put).toHaveBeenCalledWith("/producers/me/dismissed-hints", { key: price.key, dismissed: true });
    expect(await screen.findByText(A.check_hidden)).toBeTruthy();
    expect(checkRow("price")).toBeNull();
    expect(checkRow("delivery_on")).not.toBeNull();
    put.mockResolvedValueOnce(ok([]));
    fireEvent.click(screen.getByRole("button", { name: UNDO }));
    expect(await screen.findByTestId("owner-attention-check-price")).toBeTruthy();
  });

  it("comes back when the numbers change, and a kind this screen does not know shows nothing", () => {
    const again = { ...price, key: "attention:check:price:cccccccc", price: 12 };
    renderCard({ ...none, page_checks: [again, { ...price, kind: "new_kind", key: "e" }] }, [price.key]);
    expect(checkRow("price")).not.toBeNull();
    expect(checkRow("new_kind")).toBeNull();
  });

  it("a kashrut certificate about to end has a date and no ⋮", () => {
    renderCard({ ...none, kashrut_ends_on: "2026-12-31" });
    const row = screen.getByTestId("owner-attention-kashrut");
    expect(row.textContent).toContain("31");
    expect(within(row).getByRole("link").getAttribute("href")).toBe("/producer/dashboard/edit#kashrut");
    expect(within(row).queryByRole("button")).toBeNull();
  });
});
