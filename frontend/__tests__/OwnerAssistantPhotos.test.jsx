/**
 * MEH-4013 — product photos attached in the dashboard assistant. 0 photos: the
 * camera button is there and nothing is sent; 1 photo: the suggested name and
 * an empty price, «הוספה» stays off until a price is typed, then her own
 * add-product route gets the photo; many: one row per photo, a photo without
 * a name says so; more than 5: only 5 go and she is told; a menu photo opens
 * the menu upload; every upload failing says so with no card; no AI key says
 * the suggestion is not available.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { contractRow } from "./helpers/contract-row";
import { GetMyProducerProducersMeGetResponse } from "@/lib/generated/api.zod";
import { photoReply } from "@/lib/owner-photos";

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/producer/dashboard/edit",
  Link: ({ href, children, onClick, ...rest }) => <a href={href} onClick={onClick} {...rest}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: 7, role: "producer", producer_id: 3 } }) }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/menu-image", () => ({ shrinkMenuImage: async (f) => f }));
const { default: OwnerAssistant } = await import("@/components/owner-assistant/OwnerAssistant");

const P = he.owner_assistant.photo;
const PROFILE = contractRow(GetMyProducerProducersMeGetResponse, { products: [] });
const IMG = (n) => `https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/abc/${n}.jpg`;
const file = (n) => new File([new Uint8Array([0xff, 0xd8, 0xff])], `${n}.jpg`, { type: "image/jpeg" });

/** answers: what each photo POST returns, in order (an Error = a failed upload). */
function serve(answers) {
  let i = 0;
  api.post.mockImplementation((url) => {
    if (url === "/chat/owner/product-photo") {
      const a = answers[i++];
      return a instanceof Error ? Promise.reject(a) : Promise.resolve({ data: a });
    }
    return Promise.resolve({ data: { id: "x" } });
  });
}

const open = () => {
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OwnerAssistant />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByTestId("owner-assistant-open"));
};
const attach = (files) => fireEvent.change(screen.getByTestId("owner-assistant-photo-input"), { target: { files } });
const photoPosts = () => api.post.mock.calls.filter(([url]) => url === "/chat/owner/product-photo");
const assistantSays = async (text) => expect(await screen.findByText(text)).toBeTruthy();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.get.mockResolvedValue({ data: PROFILE });
});

describe("photoReply", () => {
  it("names the first reason a photo has no name, and sends a menu to the menu upload", () => {
    const ok = { image_url: IMG(1), status: "ok", kind: "product", name: "עוגה", description: null };
    expect(photoReply([ok]).line).toBe("ready");
    expect(photoReply([ok, { image_url: IMG(2), status: "limit" }]).line).toBe("limit");
    expect(photoReply([{ image_url: IMG(2), status: "failed" }, { image_url: IMG(3), status: "offline" }]).line).toBe("offline");
    expect(photoReply([{ image_url: IMG(3), status: "ok", kind: "other", name: null }]).line).toBe("failed");
    expect(photoReply([{ image_url: IMG(4), status: "ok", kind: "menu" }])).toEqual({ line: "menu", count: 1, rows: [], action: "add_products" });
    expect(photoReply([null, null])).toEqual({ line: "upload_failed", count: 2, rows: [] });
  });
});

describe("attaching photos", () => {
  it("0 photos: the camera button is named and picking nothing sends nothing", () => {
    open();
    expect(screen.getByRole("button", { name: P.attach })).toBeTruthy();
    attach([]);
    expect(photoPosts()).toHaveLength(0);
    expect(screen.queryByTestId("owner-photo-card")).toBeNull();
  });

  it("1 photo: the suggested name, a price she must type, then her own add route gets the photo", async () => {
    serve([{ image_url: IMG(1), status: "ok", kind: "product", name: "עוגת שוקולד", description: "עוגה עגולה" }]);
    open();
    attach([file(1)]);
    await screen.findByTestId("owner-photo-card");
    const [[, body]] = photoPosts();
    expect(body.get("locale")).toBe("he");
    expect(screen.getByText("צירפתי תמונה של מוצר")).toBeTruthy();
    expect(screen.getByDisplayValue("עוגת שוקולד")).toBeTruthy();
    const add = screen.getByTestId("owner-photo-add");
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getAllByRole("spinbutton")[0], { target: { value: "45" } });
    expect(add.disabled).toBe(false);
    fireEvent.click(add);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/producers/me/products", {
      name: "עוגת שוקולד", description: "עוגה עגולה", price_min: 45, price_max: null, price_unit: "unit", image_url: IMG(1),
    }));
    expect((await screen.findByTestId("owner-assistant-saved")).textContent).toBe(he.owner_assistant.done.products);
  });

  it("many photos: one row each; a photo the model could not name says so and needs a name", async () => {
    serve([
      { image_url: IMG(1), status: "ok", kind: "product", name: "ריבת תות", description: null },
      { image_url: IMG(2), status: "failed" },
      { image_url: IMG(3), status: "ok", kind: "product", name: "עוגיות", description: null },
    ]);
    open();
    attach([file(1), file(2), file(3)]);
    expect(await screen.findAllByTestId("owner-photo-row")).toHaveLength(3);
    expect(screen.getByText("צירפתי 3 תמונות של מוצרים")).toBeTruthy();
    await assistantSays("התמונות נשמרו, אבל לא הצלחתי להציע שם לכולן. כתבו שם ומחיר ולחצו «הוספה».");
    screen.getAllByRole("spinbutton").filter((_, i) => i % 2 === 0)
      .forEach((el) => fireEvent.change(el, { target: { value: "20" } }));
    expect(screen.getByTestId("owner-photo-add").disabled).toBe(true); // the unnamed row
  });

  it("more than 5: only 5 are sent and she is told", async () => {
    serve(Array.from({ length: 5 }, (_, i) => ({ image_url: IMG(i), status: "ok", kind: "product", name: `מוצר ${i}` })));
    open();
    attach(Array.from({ length: 7 }, (_, i) => file(i)));
    expect(await screen.findAllByTestId("owner-photo-row")).toHaveLength(5);
    expect(photoPosts()).toHaveLength(5);
    expect(screen.getByText("אפשר לצרף עד 5 תמונות בכל פעם. לקחתי את 5 הראשונות.")).toBeTruthy();
  });

  it("a menu photo opens the menu upload, not a product card", async () => {
    serve([{ image_url: IMG(1), status: "ok", kind: "menu" }]);
    open();
    attach([file(1)]);
    await assistantSays(P.menu);
    expect(await screen.findByTestId("menu-strip")).toBeTruthy();
    expect(screen.queryByTestId("owner-photo-card")).toBeNull();
  });

  it("every upload failing says so, with no card", async () => {
    serve([new Error("413")]);
    open();
    attach([file(1)]);
    await assistantSays(P.upload_failed);
    expect(screen.queryByTestId("owner-photo-card")).toBeNull();
  });

  it("no AI key: the photo is kept and the line says the suggestion is not available", async () => {
    serve([{ image_url: IMG(1), status: "offline" }]);
    open();
    attach([file(1)]);
    await assistantSays("הצעת שם מתמונה לא זמינה כרגע. התמונה נשמרה, כתבו שם ומחיר ולחצו «הוספה».");
    expect(screen.getAllByTestId("owner-photo-row")).toHaveLength(1);
  });
});
