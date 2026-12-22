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
