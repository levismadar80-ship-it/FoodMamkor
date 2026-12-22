import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import ImportOpener from "@/app/[locale]/register/producer/steps/ImportOpener";
import api from "@/lib/api";
import {
  PENDING_KEY, savePendingImport, readPendingImport, clearPendingImport, formFromScan, scanFoundSomething,
} from "@/lib/signup-import";

/**
 * MEH-297 + MEH-3457 — the signup import opener.
 * The ownership box gates every read (no request leaves before the tick),
 * a scan shows the page preview, and «נראה טוב, ממשיכים» hands the scan,
 * the rows and the time of the tick to the signup form.
 */

vi.mock("next-intl", () => ({
  useTranslations: (scope) => {
    const t = (key, values) => {
      const p = scope ? `${scope}.${key}` : key;
      return values ? `${p} ${Object.values(values).join(" ")}` : p;
    };
    t.rich = (key) => (scope ? `${scope}.${key}` : key);
    return t;
  },
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <span data-href={href} {...props}>{children}</span>,
}));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));
// The shrink needs a canvas; the file goes through as it is.
vi.mock("@/lib/menu-image", () => ({ shrinkMenuImage: async (f) => f }));

const SCAN = {
  ok: true, reason: null, url: "https://bakery.example.com", name: "מאפיית הדוגמה",
  phone: "0541234567", city: "חיפה", address: "הרצל 1", description: "לחם מחמצת",
  instagram: null, facebook: null, opening_hours: [],
  products: [{ name: "חלה", price: "22.00", description: null, sizes: [], uncertain: [] }],
};

// ui/Checkbox puts the test id on the native input itself.
const tickOwner = () => fireEvent.click(screen.getByTestId("import-owner-confirm"));

describe("ImportOpener", () => {
  beforeEach(() => { api.post.mockReset(); localStorage.clear(); });

  it("reads nothing until the ownership box is ticked", () => {
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    fireEvent.click(screen.getByTestId("import-way-link"));
    fireEvent.change(screen.getByTestId("import-url"), { target: { value: "bakery.example.com" } });
    fireEvent.click(screen.getByTestId("import-scan"));
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByTestId("import-error").textContent).toContain("signup_import_not_confirmed");
  });

  it("shows the preview after a scan, and hands scan, rows and the tick time on", async () => {
    api.post.mockResolvedValue({ data: SCAN });
    const onApply = vi.fn();
    render(<ImportOpener onApply={onApply} onSkip={vi.fn()} />);
    fireEvent.click(screen.getByTestId("import-way-link"));
    tickOwner();
    fireEvent.change(screen.getByTestId("import-url"), { target: { value: "bakery.example.com" } });
    fireEvent.click(screen.getByTestId("import-scan"));
    expect(api.post).toHaveBeenCalledWith("/register/producer/import/scan", { url: "bakery.example.com", owner_confirmed: true });
    expect((await screen.findByTestId("import-preview-name")).textContent).toContain("מאפיית הדוגמה");
    expect(screen.getByTestId("import-preview-products").textContent).toContain("חלה");
    fireEvent.click(screen.getByTestId("import-continue"));
    expect(onApply).toHaveBeenCalledTimes(1);
    const arg = onApply.mock.calls[0][0];
    expect(arg.scan.name).toBe("מאפיית הדוגמה");
    expect(arg.rows.map((r) => r.name)).toEqual(["חלה"]);
    expect(Number.isNaN(Date.parse(arg.consentedAt))).toBe(false);
  });

  it("says so when the site gave nothing to import", async () => {
    api.post.mockResolvedValue({ data: { ...SCAN, name: null, phone: null, city: null, address: null, description: null, products: [] } });
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    fireEvent.click(screen.getByTestId("import-way-link"));
    tickOwner();
    fireEvent.change(screen.getByTestId("import-url"), { target: { value: "empty.example.com" } });
    fireEvent.click(screen.getByTestId("import-scan"));
    expect((await screen.findByTestId("import-error")).textContent).toContain("scan_empty");
  });

  it("«הרשמה רגילה» skips, and the draft way goes to the one draft request", () => {
    const onSkip = vi.fn();
    render(<ImportOpener onApply={vi.fn()} onSkip={onSkip} />);
    expect(screen.getByTestId("import-way-draft").getAttribute("data-href")).toBe("/recommend?mine=1");
    fireEvent.click(screen.getByTestId("import-skip"));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});

describe("ImportOpener — the Wolt way (MEH-4590)", () => {
  beforeEach(() => { api.post.mockReset(); localStorage.clear(); });
  const shots = (n) => Array.from({ length: n }, (_, i) => new File(["x"], `s${i}.png`, { type: "image/png" }));
  const pick = (files) => fireEvent.change(screen.getByTestId("import-wolt-file"), { target: { files } });

  it("is the fourth way, after the menu and before the draft request", () => {
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    const ways = screen.getAllByTestId(/^import-way-/).map((el) => el.dataset.testid);
    expect(ways).toEqual(["import-way-link", "import-way-menu", "import-way-wolt", "import-way-draft"]);
    expect(screen.getByTestId("import-way-wolt").textContent).toContain("auth.register.producer.import.wolt_title");
  });

  it("reads nothing until the ownership box is ticked", () => {
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    fireEvent.click(screen.getByTestId("import-way-wolt"));
    expect(screen.getByTestId("import-wolt").textContent).toContain("screenshot_import.wolt_how");
    pick(shots(3));
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByTestId("import-error").textContent).toContain("signup_import_not_confirmed");
  });

  it("reads 7 screenshots in two reads marked as Wolt, keeps a product seen twice once, and hands source wolt on", async () => {
    api.post
      .mockResolvedValueOnce({ data: { rows: [{ name: "חלה", price_min: "22.00" }, { name: "בורקס", price_min: "8.00" }] } })
      .mockResolvedValueOnce({ data: { rows: [{ name: "חלה", price_min: "22.00" }, { name: "עוגת שמרים", price_min: "45.00" }] } });
    const onApply = vi.fn();
    render(<ImportOpener onApply={onApply} onSkip={vi.fn()} />);
    fireEvent.click(screen.getByTestId("import-way-wolt"));
    tickOwner();
    pick(shots(7));
    expect((await screen.findByTestId("import-preview-products")).textContent).toContain("עוגת שמרים");
    expect(api.post).toHaveBeenCalledTimes(2);
    const forms = api.post.mock.calls.map(([url, fd]) => [url, fd.get("source"), fd.getAll("files").length]);
    expect(forms).toEqual([
      ["/register/producer/import/read", "wolt", 5],
      ["/register/producer/import/read", "wolt", 2],
    ]);
    fireEvent.click(screen.getByTestId("import-continue"));
    const arg = onApply.mock.calls[0][0];
    expect(arg.source).toBe("wolt");
    expect(arg.rows.map((r) => r.name)).toEqual(["חלה", "בורקס", "עוגת שמרים"]);
    expect(arg.readInfo).toEqual({ merged: 1, failed: false, capped: false });
  });

  it("a batch that fails still shows the rest, and says the read was partial", async () => {
    api.post
      .mockResolvedValueOnce({ data: { rows: [{ name: "חלה", price_min: "22.00" }] } })
      .mockRejectedValueOnce({ response: { status: 429, data: { detail: "x" } } });
    const onApply = vi.fn();
    render(<ImportOpener onApply={onApply} onSkip={vi.fn()} />);
    fireEvent.click(screen.getByTestId("import-way-wolt"));
    tickOwner();
    pick(shots(7));
    await screen.findByTestId("import-preview-products");
    fireEvent.click(screen.getByTestId("import-continue"));
    expect(onApply.mock.calls[0][0].readInfo).toEqual({ merged: 0, failed: true, capped: false });
  });

  it("«חזרה» during a read: the answer that comes back later is dropped", async () => {
    let answer;
    api.post.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    fireEvent.click(screen.getByTestId("import-way-wolt"));
    tickOwner();
    pick(shots(2));
    await vi.waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "auth.register.producer.import.back" }));
    answer({ data: { rows: [{ name: "חלה" }] } });
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.getByTestId("import-opener")).toBeInTheDocument();
    expect(screen.queryByTestId("import-preview-products")).toBeNull();
  });

  it("says so when no screenshot gave a product", async () => {
    api.post.mockRejectedValue({ response: { status: 503, data: { detail: "x" } } });
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    fireEvent.click(screen.getByTestId("import-way-wolt"));
    tickOwner();
    pick(shots(2));
    expect((await screen.findByTestId("import-error")).textContent).toBe("x");
  });
});

describe("lib/signup-import", () => {
  beforeEach(() => localStorage.clear());

  it("keeps rows for the dashboard review, and drops them after 14 days", () => {
    const now = Date.UTC(2026, 11, 21);
    savePendingImport({ rows: [{ name: "חלה" }], sourceUrl: "https://a.example.com", consentedAt: "2026-12-21T08:00:00Z" }, now);
    expect(readPendingImport(now)?.rows.map((r) => r.name)).toEqual(["חלה"]);
    expect(readPendingImport(now + 15 * 24 * 3600 * 1000)).toBeNull();
    // eslint-disable-next-line no-restricted-syntax -- a test reading what the helper stored, nothing on screen
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it("remembers rows read from Wolt screenshots, so the dashboard review shows the Wolt notes", () => {
    savePendingImport({ rows: [{ name: "חלה" }], consentedAt: "2026-12-22T08:00:00Z", source: "wolt" });
    expect(readPendingImport()?.source).toBe("wolt");
    savePendingImport({ rows: [{ name: "חלה" }], consentedAt: "2026-12-22T08:00:00Z" });
    expect(readPendingImport()?.source).toBeNull();
  });

  it("keeps how a batched read went, and only booleans and a count of it", () => {
    savePendingImport({ rows: [{ name: "חלה" }], consentedAt: "2026-12-22T08:00:00Z", source: "wolt", readInfo: { merged: 2, failed: true, capped: false } });
    expect(readPendingImport()?.readInfo).toEqual({ merged: 2, failed: true, capped: false });
    savePendingImport({ rows: [{ name: "חלה" }], consentedAt: "2026-12-22T08:00:00Z", readInfo: /** @type {any} */ ({ merged: "<b>", failed: "yes" }) });
    expect(readPendingImport()?.readInfo).toEqual({ merged: 0, failed: false, capped: false });
  });

  it("clears the rows once the review is done", () => {
    savePendingImport({ rows: [{ name: "חלה" }], consentedAt: "2026-12-21T08:00:00Z" });
    clearPendingImport();
    expect(readPendingImport()).toBeNull();
  });

  it("fills only what the scan found, and never erases what she typed", () => {
    const prev = { producer_name: "שלי", phone: "", city: "", city_known: true, address: "", website: "", instagram: "" };
    const next = formFromScan(prev, { ...SCAN, name: null, instagram: null });
    expect(next.producer_name).toBe("שלי");
    expect(next.phone).toBe("0541234567");
    expect(next.city).toBe("חיפה");
    expect(next.website).toBe("https://bakery.example.com");
    expect(scanFoundSomething({ ...SCAN, products: [] })).toBe(true);
    expect(scanFoundSomething({ ok: true, products: [] })).toBe(false);
  });
});
