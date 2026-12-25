/**
 * MEH-1261 F3 — the edit-form product image auto-persists after upload.
 *
 * Same upload≠save trap MEH-1236 fixed in ImagesCard, on a different surface:
 * a product image uploaded in the EDIT form used to land only in local form
 * state — persisted only on the explicit Save, so closing via X orphaned the
 * upload and the change looked lost.
 *
 * Locked behavior under test:
 *   - edit-form upload → POST /upload/image then an immediate partial
 *     PUT /producers/me/products/{id} with ONLY {image_url} (name/price edits
 *     stay behind the explicit Save)
 *   - PUT failure → visible image_autosave_failed error (never silent); the
 *     form keeps the image so the explicit Save can retry
 *   - ADD-form upload does NOT auto-persist (no product exists yet)
 *
 *   - MEH-4467: an answer that lands after the owner moved to another product
 *     is saved on the first one and touches nothing in the second one's form
 *
 * REUSES: __tests__/EditTabProductsSection.test.jsx harness (real
 * NextIntlClientProvider + he.json, api mocked).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import { showToast } from "@/lib/toast";

// MEH-4281: the reach line reads its own API under AuthProvider; its own test is AlertReachLine.test.jsx.
vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const P = he.settings.products;
const PRODUCT = {
  id: 7,
  name: "לחם מחמצת",
  price_min: 18,
  price_max: 24,
  image_url: null,
};

function renderSection() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection />
    </NextIntlClientProvider>,
  );
}

function uploadFile(input) {
  const file = new File(["png-bytes"], "product.png", { type: "image/png" });
  fireEvent.change(input, { target: { files: [file] } });
}

async function openEditForm() {
  api.get.mockResolvedValue({ data: [PRODUCT] });
  renderSection();
  fireEvent.click(
    await screen.findByRole("button", {
      name: P.card.edit_aria_template.replace("{name}", "לחם מחמצת"),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ProductsSection edit-form image auto-persist (MEH-1261 F3)", () => {
  it("upload in the edit form auto-persists ONLY the image via partial PUT", async () => {
    await openEditForm();
    api.post.mockResolvedValueOnce({ data: { url: "https://cdn.example/new.png" } });
    api.put.mockResolvedValueOnce({
      data: { ...PRODUCT, image_url: "https://cdn.example/new.png" },
    });

    uploadFile(document.querySelector('input[type="file"]'));

    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me/products/7", {
        image_url: "https://cdn.example/new.png",
        seen: expect.any(Object),
      }),
    );
    // No stray error shown on the happy path.
    expect(screen.queryByText(P.errors.image_autosave_failed)).not.toBeInTheDocument();
  });

  it("upload OK but PUT fails → visible autosave error, image kept in the form", async () => {
    await openEditForm();
    api.post.mockResolvedValueOnce({ data: { url: "https://cdn.example/new.png" } });
    api.put.mockRejectedValueOnce(new Error("boom"));

    uploadFile(document.querySelector('input[type="file"]'));

    expect(
      await screen.findByText(P.errors.image_autosave_failed),
    ).toBeInTheDocument();
    // The uploaded image is still in the form (remove button renders for it),
    // so the explicit Save can retry the persist.
    expect(
      screen.getByRole("button", { name: P.form.image_remove }),
    ).toBeInTheDocument();
  });

  it("ADD-form upload does not auto-persist (no product exists yet)", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderSection();
    await screen.findByText(P.empty.title);
    fireEvent.click(screen.getByText(P.empty.cta));

    api.post.mockResolvedValueOnce({ data: { url: "https://cdn.example/new.png" } });
    uploadFile(document.querySelector('input[type="file"]'));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        "/upload/image",
        expect.any(FormData),
      ),
    );
    expect(api.put).not.toHaveBeenCalled();
  });
});

describe("ProductsSection: the owner moves to another product during an upload (MEH-4467)", () => {
  const A = { ...PRODUCT, image_url: "https://cdn.example/a.png" };
  const B = { ...PRODUCT, id: 8, name: "חלה", image_url: "https://cdn.example/b.png" };
  const NEW_URL = "https://cdn.example/new.png";
  const edit = (name) => fireEvent.click(screen.getByRole("button", { name: P.card.edit_aria_template.replace("{name}", name) }));
  const fileInput = () => document.querySelector('input[type="file"]');

  /** Starts an upload in A's form, moves to B, and hands back how to end it. */
  async function moveToBWhileAUploads() {
    api.get.mockResolvedValue({ data: [A, B] });
    renderSection();
    await screen.findByRole("button", { name: P.card.edit_aria_template.replace("{name}", A.name) });
    edit(A.name);
    let answer, fail;
    api.post.mockReturnValueOnce(new Promise((resolve, reject) => { answer = resolve; fail = reject; }));
    uploadFile(fileInput());
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    edit(B.name);
    return { answer, fail };
  }

  it("saves the photo on the first product and leaves the second one's form alone", async () => {
    const { answer } = await moveToBWhileAUploads();
    expect(fileInput()).toBeEnabled(); // B does not wait for A's photo
    api.put.mockResolvedValue({ data: { ...A, image_url: NEW_URL } });
    await act(async () => answer({ data: { url: NEW_URL } }));

    // A's own opening value travels along, not B's.
    expect(api.put).toHaveBeenCalledExactlyOnceWith("/producers/me/products/7", { image_url: NEW_URL, seen: { image_url: A.image_url } });

    api.put.mockClear();
    api.put.mockResolvedValue({ data: B });
    fireEvent.submit(fileInput().closest("form"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const [path, body] = api.put.mock.calls[0];
    expect(path).toBe("/producers/me/products/8");
    expect(body.image_url).toBe(B.image_url);
    expect(body.seen.image_url).toBe(B.image_url);
  });

  it("back on the first product, its wait is still there after the second one's photo ended", async () => {
    const { answer } = await moveToBWhileAUploads();
    api.put.mockResolvedValue({ data: B });
    api.post.mockResolvedValueOnce({ data: { url: "https://cdn.example/b2.png" } });
    uploadFile(fileInput());
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/producers/me/products/8", expect.anything()));
    edit(A.name);
    expect(fileInput()).toBeDisabled();
    expect(fileInput().closest("form").querySelector('button[type="submit"][disabled]')).not.toBeNull();

    api.put.mockResolvedValue({ data: { ...A, image_url: NEW_URL } });
    await act(async () => answer({ data: { url: NEW_URL } }));
    expect(fileInput()).toBeEnabled();
  });

  it("a stamp photo that lands late does not reach the second product", async () => {
    const stamped = (p) => ({ ...p, packaging_supervisor: "רבנות", packaging_stamp_url: null }); // opens «more details»
    api.get.mockResolvedValue({ data: [stamped(A), stamped(B)] });
    renderSection();
    await screen.findByRole("button", { name: P.card.edit_aria_template.replace("{name}", A.name) });
    edit(A.name);
    let answer;
    api.post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    uploadFile(await screen.findByTestId("product-stamp-upload"));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    edit(B.name);
    await act(async () => answer({ data: { url: NEW_URL } }));
    expect(await screen.findByTestId("product-stamp-upload")).toBeInTheDocument();
    expect(screen.queryByTestId("product-stamp-remove")).not.toBeInTheDocument();
  });

  it("a failed upload is told in a toast, not on the second product's form", async () => {
    const { fail } = await moveToBWhileAUploads();
    await act(async () => fail(new Error("boom")));
    expect(showToast.error).toHaveBeenCalledWith(P.errors.upload_failed_fallback);
    expect(screen.queryByText(P.errors.upload_failed_fallback)).not.toBeInTheDocument();
  });

  it("the add form closed and opened again keeps its draft, late photo included", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderSection();
    fireEvent.click(await screen.findByText(P.empty.cta));
    let answer;
    api.post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    uploadFile(fileInput());
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: P.cancel_aria }));
    await act(async () => answer({ data: { url: NEW_URL } }));
    fireEvent.click(await screen.findByText(P.empty.cta));
    expect(screen.getByRole("button", { name: P.form.image_remove })).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });
});
