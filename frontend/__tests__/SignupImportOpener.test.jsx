import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Activity, useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Pressable from "@/components/ui/Pressable";
import { useHistoryStep } from "@/lib/use-history-step";
import Opener, { NOTHING_TYPED } from "@/app/[locale]/register/producer/steps/ImportOpener";
import api from "@/lib/api";
import en from "@/messages/en.json";
import he from "@/messages/he.json";
import { SITE_SCAN_TIMEOUT_MS } from "@/lib/presence-read";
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
const { humanCheck } = vi.hoisted(() => ({ humanCheck: vi.fn(async () => []) }));
vi.mock("@/lib/human-check", async (original) => ({ startHumanCheck: () => {}, ...(await original()), humanCheck }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));
// The shrink needs a canvas; the file goes through as it is.
vi.mock("@/lib/menu-image", () => ({ shrinkMenuImage: async (f) => f }));

const SCAN = {
  ok: true, reason: null, url: "https://bakery.example.com", name: "מאפיית הדוגמה",
  phone: "0541234567", city: "חיפה", address: "הרצל 1", description: "לחם מחמצת",
  instagram: null, facebook: null, opening_hours: [],
  products: [{ name: "חלה", price: "22.00", description: null, sizes: [], uncertain: [] }],
};

// The page owns which screen shows and what was read (RegisterProducerClient).
function ImportOpener({ onApply, onSkip, start = "choose" }) {
  const [at, setAt] = useState(start);
  const [read, setRead] = useState(null);
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const goTo = useHistoryStep({ key: "way", step: at, setStep: setAt, parse: (raw) => raw });
  if (at === "form") return <Pressable data-testid="the-form" onClick={() => goTo("choose")}>form</Pressable>;
  return <Opener screen={at} goTo={goTo} typed={typed} setTyped={setTyped} read={read} setRead={setRead} onApply={(r) => { onApply(r); goTo("form"); }} onSkip={() => { onSkip(); goTo("form"); }} />;
}
const HOME = "/he/register/producer";
beforeEach(() => window.history.replaceState(null, "", HOME));
afterEach(() => window.history.replaceState(null, "", HOME));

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
    expect((await screen.findByTestId("import-preview-name")).textContent).toContain("מאפיית הדוגמה");
    expect(api.post).toHaveBeenCalledWith("/register/producer/import/scan", { url: "bakery.example.com", owner_confirmed: true }, { timeout: SITE_SCAN_TIMEOUT_MS });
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

  it("«אמלא בעצמי» opens the form, and the draft way goes to the one draft request", () => {
    const onSkip = vi.fn();
    render(<ImportOpener onApply={vi.fn()} onSkip={onSkip} />);
    expect(screen.getByTestId("import-way-draft").getAttribute("data-href")).toBe("/recommend?mine=1");
    fireEvent.click(screen.getByTestId("import-way-self"));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});

describe("ImportOpener — an Instagram or Facebook address (Sapir 31/12)", () => {
  beforeEach(() => { api.post.mockReset(); });

  it.each(["https://www.instagram.com/bakery", "facebook.com/bakery"])("%s is not sent to the reader; the draft request is offered", (address) => {
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    fireEvent.click(screen.getByTestId("import-way-link"));
    fireEvent.change(screen.getByTestId("import-url"), { target: { value: address } });
    fireEvent.click(screen.getByTestId("import-scan"));
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByTestId("import-social").textContent).toContain("social_link");
    // The hint says the same thing, so it gives way to the message.
    expect(screen.queryByText(/url_hint/)).toBeNull();
    fireEvent.change(screen.getByTestId("import-url"), { target: { value: "bakery.example.com" } });
    expect(screen.queryByTestId("import-social")).toBeNull();
  });
});

describe("ImportOpener — an address inside an ordering app (Sapir 31/12)", () => {
  beforeEach(() => { api.post.mockReset(); });

  it.each(["https://wolt.com/he/isr/haifa/restaurant/x", "www.10bis.co.il/next/x", "mypips.app/some-business"])("%s is not sent to the reader; the screenshots screen opens", (address) => {
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    fireEvent.click(screen.getByTestId("import-way-link"));
    fireEvent.change(screen.getByTestId("import-url"), { target: { value: address } });
    fireEvent.click(screen.getByTestId("import-scan"));
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByTestId("import-wolt")).toBeInTheDocument();
  });

  it("no ordering company is named in any text of the site, this screen included (Sapir 01/01/2027)", () => {
    const names = /mypips|Wolt|10bis|Mishloha|וולט|תן ?ביס|סיבוס|משלוחה\.?קום/i;
    const named = (/** @type {object} */ node, path = "") => Object.entries(node).flatMap(([k, v]) =>
      typeof v === "object" ? named(v, `${path}.${k}`) : names.test(v) ? [`${path}.${k}`] : []);
    for (const site of [he, en]) expect(named({ ...site, admin: {} })).toEqual([]); // admin is staff only
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    expect(screen.queryByTestId("import-wolt-apps")).toBeNull();
    fireEvent.click(screen.getByTestId("import-way-wolt"));
    expect(screen.getByTestId("import-wolt-apps")).toBeInTheDocument();
  });
});

describe("ImportOpener — the Wolt way (MEH-4590)", () => {
  beforeEach(() => { api.post.mockReset(); localStorage.clear(); });
  const shots = (n) => Array.from({ length: n }, (_, i) => new File(["x"], `s${i}.png`, { type: "image/png" }));
  const pick = (files) => fireEvent.change(screen.getByTestId("import-wolt-file"), { target: { files } });

  it("sits after the menu and before the draft request, and the form is the last way", () => {
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    const ways = screen.getAllByTestId(/^import-way-/).map((el) => el.dataset.testid);
    expect(ways).toEqual(["import-way-link", "import-way-menu", "import-way-wolt", "import-way-draft", "import-way-self"]);
    expect(screen.getByTestId("import-way-wolt").textContent).toContain("screenshot_import.ways.wolt_title");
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
    for (const token of ["t1", "t2"]) humanCheck.mockResolvedValueOnce([{ headers: { "X-Human-Check": token } }]);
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
    // MEH-4467: a token is good for one read, so each read asks for its own.
    expect(api.post.mock.calls.map((c) => c[2].headers["X-Human-Check"])).toEqual(["t1", "t2"]);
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

// Sapir 22/12: the phone's own Back returns one screen here too.
describe("ImportOpener — the phone's Back", () => {
  beforeEach(() => { api.post.mockReset(); localStorage.clear(); });
  const phoneBack = async (testId) => {
    window.history.back();
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
  };
  const toPreview = async () => {
    api.post.mockResolvedValue({ data: SCAN });
    fireEvent.click(screen.getByTestId("import-way-link"));
    tickOwner();
    fireEvent.change(screen.getByTestId("import-url"), { target: { value: "bakery.example.com" } });
    fireEvent.click(screen.getByTestId("import-scan"));
    await screen.findByTestId("import-preview-name");
  };

  it.each([["link", "import-link"], ["menu", "import-menu"], ["wolt", "import-wolt"]])(
    "%s → the four ways → the form",
    async (way, testId) => {
      render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} start="form" />);
      fireEvent.click(screen.getByTestId("the-form"));
      fireEvent.click(screen.getByTestId(`import-way-${way}`));
      expect(screen.getByTestId(testId)).toBeInTheDocument();
      await phoneBack("import-opener");
      await phoneBack("the-form");
    },
  );

  it("from the filled form: the preview with what was read, then the link with its address, then the ways", async () => {
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} start="form" />);
    fireEvent.click(screen.getByTestId("the-form"));
    await toPreview();
    fireEvent.click(screen.getByTestId("import-continue"));
    expect(screen.getByTestId("the-form")).toBeInTheDocument();
    await phoneBack("import-preview-name");
    expect(screen.getByTestId("import-preview-products").textContent).toContain("חלה");
    await phoneBack("import-link");
    expect(screen.getByTestId("import-url").value).toBe("bakery.example.com");
    expect(screen.getByTestId("import-owner-confirm")).toBeChecked();
    await phoneBack("import-opener");
  });

  it("a header link in the middle of a read, then Back: the button is not left spinning", async () => {
    let answer;
    api.post.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const page = (mode) => <Activity mode={mode}><ImportOpener onApply={vi.fn()} onSkip={vi.fn()} /></Activity>;
    const { rerender } = render(page("visible"));
    fireEvent.click(screen.getByTestId("import-way-link"));
    tickOwner();
    fireEvent.change(screen.getByTestId("import-url"), { target: { value: "bakery.example.com" } });
    fireEvent.click(screen.getByTestId("import-scan"));
    expect(screen.getByTestId("import-scan")).toBeDisabled();
    rerender(page("hidden"));
    answer({ data: SCAN });
    await new Promise((r) => { setTimeout(r, 20); });
    rerender(page("visible"));
    await waitFor(() => expect(screen.getByTestId("import-scan")).not.toBeDisabled());
  });

  it("the preview's own «חזרה» returns to the link with the address still typed", async () => {
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    await toPreview();
    fireEvent.click(screen.getByRole("button", { name: "auth.register.producer.import.back" }));
    expect(screen.getByTestId("import-url").value).toBe("bakery.example.com");
  });

  it.each([["link", "import-scan"], ["menu", null], ["wolt", null]])(
    "Back in the middle of a %s read: the late answer opens nothing, and the button is free again",
    async (way, submit) => {
      let answer;
      api.post.mockReturnValueOnce(new Promise((r) => { answer = r; }));
      render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
      fireEvent.click(screen.getByTestId(`import-way-${way}`));
      tickOwner();
      if (submit) {
        fireEvent.change(screen.getByTestId("import-url"), { target: { value: "bakery.example.com" } });
        fireEvent.click(screen.getByTestId(submit));
      } else {
        fireEvent.change(screen.getByTestId(way === "wolt" ? "import-wolt-file" : "import-file"), { target: { files: [new File(["x"], "m.png", { type: "image/png" })] } });
      }
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
      await phoneBack("import-opener");
      answer({ data: submit ? SCAN : { rows: [{ name: "חלה", price_min: "22.00" }] } });
      await new Promise((r) => { setTimeout(r, 20); });
      expect(screen.getByTestId("import-opener")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("import-way-menu"));
      expect(screen.getByTestId("import-pick")).not.toBeDisabled();
    },
  );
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

describe("ImportOpener — the robot check (MEH-4467)", () => {
  const TOKEN = { headers: { "X-Human-Check": "token-1" } };
  beforeEach(() => {
    api.post.mockReset();
    api.post.mockResolvedValue({ data: { ok: false, rows: [] } });
    humanCheck.mockResolvedValueOnce([TOKEN]);
  });
  const openWay = (way) => {
    render(<ImportOpener onApply={vi.fn()} onSkip={vi.fn()} />);
    fireEvent.click(screen.getByTestId(`import-way-${way}`));
  };

  it("reading the business's own site sends the token", async () => {
    openWay("link");
    tickOwner();
    fireEvent.change(screen.getByTestId("import-url"), { target: { value: "bakery.example.com" } });
    fireEvent.click(screen.getByTestId("import-scan"));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/register/producer/import/scan", expect.any(Object), { timeout: SITE_SCAN_TIMEOUT_MS, ...TOKEN }));
    expect(humanCheck).toHaveBeenLastCalledWith("signup_import", expect.any(HTMLElement));
  });

  it("reading a menu photo sends the token", async () => {
    openWay("menu");
    tickOwner();
    fireEvent.change(screen.getByTestId("import-file"), { target: { files: [new File(["x"], "m.png", { type: "image/png" })] } });
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/register/producer/import/read", expect.any(FormData), TOKEN));
    expect(humanCheck).toHaveBeenLastCalledWith("signup_import", expect.any(HTMLElement));
  });
});
