import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import he from "../messages/he.json";

/**
 * MEH-4254 — «חותמות על אריזות מוצרים» on /admin/kashrut. Cells: 0 rows
 * (empty line) · 1 row approved with the name as edited · many rows, one
 * rejected and leaves the list · a payload that fails the contract → error.
 */
const lookup = (full) => full.split(".").reduce((o, k) => (o == null ? undefined : o[k]), he);
vi.mock("next-intl", () => ({ useTranslations: (ns) => (k) => lookup(`${ns}.${k}`) ?? `${ns}.${k}` }));
vi.mock("next/image", () => ({ default: (props) => <img src={props.src} alt={props.alt} /> }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn() } }));
const get = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a), post: (...a) => post(...a) } }));

import AdminPackagingStamps from "@/components/admin/AdminPackagingStamps";

const row = (n) => ({
  product_id: `00000000-0000-4000-8000-00000000000${n}`,
  product_name: `מוצר ${n}`,
  producer_id: "00000000-0000-4000-8000-0000000000aa",
  producer_name: "משק",
  supervisor: "בד״ץ בת חפר",
  stamp_url: `https://res.cloudinary.com/demo/image/upload/v1/s${n}.jpg`,
  status: "pending",
});

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});

describe("AdminPackagingStamps", () => {
  it("0 rows → the empty line", async () => {
    get.mockResolvedValue({ data: [] });
    render(<AdminPackagingStamps />);
    expect(await screen.findByText("אין חותמות שמחכות לבדיקה")).toBeTruthy();
    expect(screen.queryByTestId("admin-product-stamp-row")).toBeNull();
  });

  it("1 row → approve sends the name as edited and the row leaves", async () => {
    get.mockResolvedValue({ data: [row(1)] });
    post.mockResolvedValue({ data: {} });
    render(<AdminPackagingStamps />);
    const field = await screen.findByLabelText("הגוף המשגיח, כמו שמודפס");
    fireEvent.change(field, { target: { value: "בד״ץ קהילת חב״ד בת חפר" } });
    fireEvent.click(screen.getByTestId("admin-product-stamp-approve"));
    await waitFor(() => expect(screen.queryByTestId("admin-product-stamp-row")).toBeNull());
    expect(post).toHaveBeenCalledWith(`/admin/product-stamps/${row(1).product_id}/approve`, {
      supervisor: "בד״ץ קהילת חב״ד בת חפר",
      stamp_url: row(1).stamp_url, // what admin saw → 409 if the owner changed it
      product_name: row(1).product_name,
    });
  });

  it("many rows → reject removes only that one", async () => {
    get.mockResolvedValue({ data: [row(1), row(2), row(3)] });
    post.mockResolvedValue({ data: {} });
    render(<AdminPackagingStamps />);
    await screen.findAllByTestId("admin-product-stamp-row");
    fireEvent.click(screen.getAllByTestId("admin-product-stamp-reject")[1]);
    await waitFor(() => expect(screen.getAllByTestId("admin-product-stamp-row")).toHaveLength(2));
    expect(post).toHaveBeenCalledWith(`/admin/product-stamps/${row(2).product_id}/reject`);
    expect(screen.queryByText("מוצר 2")).toBeNull();
  });

  it("a payload off the contract → the load error, no rows", async () => {
    get.mockResolvedValue({ data: [{ product_id: 5 }] });
    render(<AdminPackagingStamps />);
    expect(await screen.findByText("לא הצלחנו לטעון את החותמות.")).toBeTruthy();
    expect(screen.queryByTestId("admin-product-stamp-row")).toBeNull();
  });

  it.each([
    ["rows", () => Promise.resolve({ data: [row(1)] })],
    ["a failed read", () => Promise.reject(new Error("500"))],
  ])("tells the page it answered, with %s", async (_, answer) => {
    get.mockImplementation(answer);
    const onAnswered = vi.fn();
    render(<AdminPackagingStamps onAnswered={onAnswered} />);
    await waitFor(() => expect(onAnswered).toHaveBeenCalledOnce());
  });
});
