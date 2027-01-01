import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// MEH-1675: "לא מגיעים ל{עיר}?" CTA. It lives on ONE state only — the
// DeliveryChecker's negative verdict (MEH-1536) — so these tests drive the
// checker, not the CTA in isolation: the thing worth locking is that the CTA
// and the verdict above it can never disagree.
//
// Covered here rather than only in Playwright because e2e runs unmocked
// against real staging data (e2e/CLAUDE.md, MEH-417) and cannot guarantee a
// producer whose city list excludes a given visitor's city.

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key, vars) => {
    const city = vars?.city ?? "";
    if (ns === "whatsapp.question_chips") {
      return key === "source_line" ? "הגעתי דרך מהמקור" : key;
    }
    if (key === "checker.yes_nationwide") return `כן, יש משלוחים לכל הארץ, כולל ${city}`;
    if (key === "checker.yes") return `כן, מגיעים ל${city}`;
    if (key === "checker.no") return `עדיין לא מגיעים ל${city}`;
    if (key === "coverage_cta.known_city") return "לשאול בוואטסאפ";
    if (key === "coverage_cta.prefill")
      return `שלום, אני מ${city}. יש אפשרות למשלוח לאזור שלי?`;
    const map = {
      "checker.label": "מגיעים אלייך?",
      "checker.placeholder": "הקלידי עיר",
      min_order: "מינימום",
      placeholder: "עיר",
      clear_aria: "ניקוי",
    };
    return map[key] ?? key;
  },
}));

vi.mock("@phosphor-icons/react", () => {
  const Stub = () => <span />;
  return { ArrowLeft: Stub, ArrowRight: Stub, Check: Stub, WhatsappLogo: Stub, CheckCircle: Stub, XCircle: Stub, ChatCircle: Stub, BellRinging: Stub };
});

// CitySearch hydrates its list from GET /cities; keep the unit test offline.
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })) },
}));

const ping = vi.hoisted(() => vi.fn());
vi.mock("@/lib/contact-tracking", () => ({ pingWhatsAppBeacon: ping, markWhatsAppClickedLocal: vi.fn() }));

import DeliveryChecker from "@/components/DeliveryChecker";

const PRODUCER = { id: 7, phone: "050-1234567", coverage_cta_enabled: true };
const AREAS = [
  { id: 1, city: "חיפה", min_order: 150, delivery_day: "חמישי" },
  { id: 2, city: "עתלית" },
];

function setUserCity(value) {
  if (value) localStorage.setItem("user_city", value);
  else localStorage.removeItem("user_city");
}

function setup(props) {
  return render(
    <DeliveryChecker
      offersDelivery
      nationwide={false}
      excluded={[]}
      areas={AREAS}
      producer={PRODUCER}
      {...props}
    />,
  );
}

// The verdict is committed, not live (DeliveryChecker.jsx:78) — type, then
// pick the suggestion, exactly as a visitor does and exactly as
// DeliveryChecker.test.jsx:52 drives it. Every city used here is in
// ISRAEL_CITIES, so the option is always offered.
function commitCity(value) {
  fireEvent.change(screen.getByRole("combobox"), { target: { value } });
  fireEvent.mouseDown(screen.getByRole("option", { name: value }));
}

const field = () => screen.getByRole("combobox");

beforeEach(() => {
  localStorage.clear();
  ping.mockClear();
});

describe("CoverageRequestCta on the checker's negative verdict (MEH-1675)", () => {
  it("appears when a typed city is NOT served", async () => {
    setup();
    commitCity("נתניה");
    expect(await screen.findByTestId("coverage-request-cta")).toBeTruthy();
    expect(screen.getByTestId("coverage-request-cta").textContent).toBe("לשאול בוואטסאפ");
  });

  it("is absent when the typed city IS served", async () => {
    setup();
    commitCity("חיפה");
    expect(await screen.findByText("כן, מגיעים לחיפה")).toBeTruthy();
    expect(screen.queryByTestId("coverage-request-cta")).toBeNull();
  });

  it("is absent before any city is committed", () => {
    setup();
    expect(screen.queryByTestId("coverage-request-cta")).toBeNull();
  });

  // ── MEH-1677 ──────────────────────────────────────────────────────────────
  it("is hidden while the owner has not turned it on (coverage_cta_enabled false)", async () => {
    setup({ producer: { ...PRODUCER, coverage_cta_enabled: false } });
    commitCity("נתניה");
    // The negative verdict still renders — only the CTA is withheld, which is
    // what makes this a switch rather than a broken checker.
    expect(await screen.findByText("עדיין לא מגיעים לנתניה")).toBeTruthy();
    expect(screen.queryByTestId("coverage-request-cta")).toBeNull();
    // The waitlist needs no WhatsApp and stays for everyone.
    expect(screen.getByTestId("delivery-waitlist-cta")).toBeTruthy();
  });

  it("is hidden when the field is ABSENT from the payload", async () => {
    // Sapir 31/12/2026: no business gets these messages without asking for them.
    setup({ producer: { id: 7, phone: "050-1234567" } });
    commitCity("נתניה");
    expect(await screen.findByText("עדיין לא מגיעים לנתניה")).toBeTruthy();
    expect(screen.queryByTestId("coverage-request-cta")).toBeNull();
  });

  it("is absent for a nationwide YES", async () => {
    setup({ nationwide: true, excluded: ["אילת"], areas: [] });
    commitCity("נתניה");
    expect(await screen.findByText(/כן, יש משלוחים לכל הארץ/)).toBeTruthy();
    expect(screen.queryByTestId("coverage-request-cta")).toBeNull();
  });

  it("appears for a city excluded from nationwide delivery", async () => {
    setup({ nationwide: true, excluded: ["אילת"], areas: [] });
    commitCity("אילת");
    expect(await screen.findByTestId("coverage-request-cta")).toBeTruthy();
  });

  // The count assert the card asks for.
  it("renders exactly ONE CTA block in the negative state", async () => {
    setup();
    commitCity("נתניה");
    await waitFor(() => expect(screen.getAllByTestId("coverage-request-cta")).toHaveLength(1));
  });

  it("prefills the city AND the locked attribution marker in the wa.me href", async () => {
    setup();
    commitCity("נתניה");
    expect(await screen.findByTestId("coverage-request-link")).toBeTruthy();
    const href = screen.getByTestId("coverage-request-link").getAttribute("href");
    const text = decodeURIComponent(href.split("text=")[1]);
    // Asserted separately, not with `||`, so losing either one reds the test.
    expect(text).toContain("אני מנתניה");
    expect(text.endsWith("הגעתי דרך מהמקור")).toBe(true);
  });

  // MEH-1677 CHANGED this pre-existing assertion, deliberately. It read
  // `toHaveBeenCalledWith(7)` — the id alone — which pinned the exact
  // behaviour this ticket removes: the city was discarded at click time. The
  // new form is strictly stronger, not weaker: it still requires the beacon to
  // fire, and additionally requires the city to travel with it.
  it("pings the whatsapp-click counter on click, WITH the city", async () => {
    setup();
    commitCity("נתניה");
    expect(await screen.findByTestId("coverage-request-link")).toBeTruthy();
    screen.getByTestId("coverage-request-link").click();
    expect(ping).toHaveBeenCalledWith(7, "נתניה");
  });

  it("is absent when the producer has no WhatsApp channel", async () => {
    setup({ producer: { ...PRODUCER, phone: null } });
    commitCity("נתניה");
    expect(await screen.findByText(/עדיין לא מגיעים/)).toBeTruthy();
    expect(screen.queryByTestId("coverage-request-cta")).toBeNull();
  });
});

// MEH-3857 (Sapir, 25/11): the saved city is OFFERED as the first option of
// the empty field, not filled in and checked after the load — that changed
// the field and added a verdict under the visitor's eyes. One tap on the
// offer gives the same answer the old seed gave with none.
describe("saved user_city is offered, not filled in (MEH-1675 → MEH-3857)", () => {
  const settle = () => new Promise((r) => setTimeout(r, 20));

  it("a saved city leaves the field empty and shows no verdict after the load", async () => {
    setUserCity("נתניה");
    setup();
    await settle();
    expect(field().value).toBe("");
    expect(screen.getByTestId("delivery-checker-result").getAttribute("data-result")).toBe("none");
    expect(screen.queryByTestId("coverage-request-cta")).toBeNull();
  });

  it("focusing the empty field offers the saved city; picking an uncovered one answers and shows the CTA", async () => {
    setUserCity("נתניה");
    setup();
    await settle();
    fireEvent.focus(field());
    fireEvent.mouseDown(screen.getByRole("option", { name: "נתניה" }));
    expect(await screen.findByText("עדיין לא מגיעים לנתניה")).toBeTruthy();
    expect(screen.getByTestId("coverage-request-cta")).toBeTruthy();
  });

  it("picking a saved COVERED city answers yes and shows no CTA", async () => {
    setUserCity("חיפה");
    setup();
    await settle();
    fireEvent.focus(field());
    fireEvent.mouseDown(screen.getByRole("option", { name: "חיפה" }));
    expect(await screen.findByText("כן, מגיעים לחיפה")).toBeTruthy();
    expect(screen.queryByTestId("coverage-request-cta")).toBeNull();
  });

  it("no saved city → focusing offers nothing, no verdict, no CTA", () => {
    setUserCity(null);
    setup();
    fireEvent.focus(field());
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(field().value).toBe("");
    expect(screen.queryByTestId("coverage-request-cta")).toBeNull();
  });
});
