import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import RegisterProducerClient from "@/app/[locale]/register/producer/RegisterProducerClient";
import { AXIS_FIELD } from "@/app/[locale]/register/producer/registerProducerShared";
import api from "@/lib/api";
import SHARED from "@/lib/server-constants.json";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { registerPosts } from "./helpers/register-post";

/**
 * MEH-4423 (business types, T9) — «דוכן בשוק» on registration step 2.
 *
 * A business that sells only at a market stand could not register: step 2
 * demanded a place or delivery. The third option opens repeatable rows (the
 * market's name, its town, optional days and hours), at most
 * SHARED.max_market_stands. As in RegisterDeliveryAxis.test.jsx, the
 * load-bearing assertions read the POST body: Pydantic drops unknown fields
 * silently, so a form that captured nothing would still "succeed".
 *
 * States (5-state rule): closed (box unticked → no rows) · open with 0 filled
 * rows (blocked) · 1 row · many rows · the cap (the add button goes away).
 */
// next-intl unscoped in the component, so t(key) returns the literal key path.
// NOTE this is exactly why the i18n block at the bottom of this file reads the
// real JSON instead: under this mock a MISSING key is indistinguishable from a
// present one, so the mock can never catch the wrong-namespace trap.
// MEH-2200: `.rich` added for the collection notice on the STORY frame, which
// this file walks through. Plain-string lookups are unchanged.
// MEH-3074: the STORY-step preview mounts the real ProducerCard, which this
// file's mocks do not feed; its wiring is covered in RegisterProducerClient-01/-02.test.jsx.
vi.mock("next-intl", () => ({
  useTranslations: (scope) => {
    const t = (key, values) => {
      const p = scope ? `${scope}.${key}` : key;
      return values ? `${p} ${Object.values(values).join(" ")}` : p;
    };
    t.rich = (key, tags = {}) => {
      const p = scope ? `${scope}.${key}` : key;
      return [
        p,
        ...Object.entries(tags).map(([name, render]) => (
          <span key={name}>{render(name)}</span>
        )),
      ];
    };
    return t;
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("way=form"), // past the list of ways (openerStart.js)
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));

const refreshUser = vi.fn();
const authState = { user: null, loading: false };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: authState.user, loading: authState.loading, refreshUser }),
}));

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const UNKNOWN_TOWN = "כפר שאינו ברשימה";

vi.mock("@/components/CitySearch", () => ({
  // MEH-2241 chunk B: the wizard gates DETAILS→CATEGORY on CitySearch's
  // `{ known }` verdict (chunk A contract), so a one-argument emit now reads
  // as an unknown town and blocks the advance. This file's subject is not
  // the city gate — every town it types is vouched for.
  // MEH-4423: one CitySearch per stand row too, so the testid follows the id.
  // Review F3: a stand's town is gated on the same verdict — UNKNOWN_TOWN is
  // the one value this stub reports as not on the list.
  default: ({ value, onChange, id, ...rest }) => (
    <input
      data-testid={id === "producer-city" ? "city" : id}
      id={id}
      aria-invalid={rest["aria-invalid"]}
      aria-describedby={rest["aria-describedby"]}
      value={value || ""}
      onChange={(e) => onChange(e.target.value, { known: e.target.value !== UNKNOWN_TOWN })}
    />
  ),
}));

vi.mock("@/components/CategorySelector", () => ({
  default: ({ onChange }) => (
    <button type="button" data-testid="pick-category" onClick={() => onChange(1)}>
      category
    </button>
  ),
}));

vi.mock("@/components/ProducerOAuthButtons", () => ({ default: () => <div data-testid="oauth" /> }));

vi.mock("@/components/MiniMap", () => ({ default: () => <div data-testid="mini-map" /> }));

vi.mock("@/components/AddressSearch", () => ({
  default: ({ value, onChange, inputTestId, id, placeholder }) => (
    <input
      id={id}
      data-testid={inputTestId}
      placeholder={placeholder}
      value={value || ""}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

// CitiesAutocomplete stub — the real component owns its own tests. Two distinct
// buttons so a test can prove the list is carried through as DATA (two cities,
// in order) rather than merely "something non-empty was set".
vi.mock("@/components/CitiesAutocomplete", () => ({
  default: ({ value, onChange }) => (
    <div>
      <span data-testid="cities-value">{(value || []).join("|")}</span>
      <button type="button" data-testid="add-city" onClick={() => onChange(["חיפה"])}>
        add
      </button>
      <button
        type="button"
        data-testid="add-two-cities"
        onClick={() => onChange(["חיפה", "זכרון יעקב"])}
      >
        add two
      </button>
    </div>
  ),
}));

const K = "auth.register.producer";
// The email and the phone have no example inside them (MEH-4821).
const BY_ID = { email: "register-account-email", phone: "register-details-phone" };
const ph = (key) => (BY_ID[key] ? screen.getByTestId(BY_ID[key]) : screen.getByPlaceholderText(`${K}.fields.${key}`));
const nextBtn = () => screen.getByText(`${K}.actions.next`);

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [{ id: 1, name: "ביצים" }] });
  api.post.mockResolvedValue({ data: {} });
  authState.user = null;
  try {
    localStorage.clear();
  } catch {
    /* jsdom */
  }
});

async function toDetails() {
  const view = render(<RegisterProducerClient />);
  await screen.findByTestId("register-hero-heading");
  fireEvent.change(ph("name"), { target: { value: "טסט" } });
  fireEvent.change(ph("email"), { target: { value: "t@example.com" } });
  fireEvent.change(screen.getByTestId("register-account-password"), { target: { value: "Abcdefgh1234" } });
  fireEvent.click(nextBtn());
  await screen.findByText(`${K}.steps.business.title`);
  fireEvent.change(ph("producer_name"), { target: { value: "גבינות השוק" } });
  fireEvent.change(ph("phone"), { target: { value: "0501234567" } });
  fireEvent.change(screen.getByTestId("city"), { target: { value: "חיפה" } });
  return view;
}

function fillStand(i, { label, city, hours }) {
  fireEvent.change(screen.getByTestId(`register-market-stand-label-${i}`), { target: { value: label } });
  fireEvent.change(screen.getByTestId(`register-market-stand-city-${i}`), { target: { value: city } });
  if (hours !== undefined) {
    fireEvent.change(screen.getByTestId(`register-market-stand-hours-${i}`), { target: { value: hours } });
  }
}

async function advanceAndSubmit() {
  fireEvent.click(nextBtn());
  fireEvent.click(await screen.findByTestId("pick-category"));
  screen.getAllByRole("checkbox").forEach((cb) => fireEvent.click(cb));
  fireEvent.click(screen.getByText(`${K}.actions.submit`));
  await waitFor(() => expect(registerPosts(api.post)).toHaveLength(1));
  return registerPosts(api.post)[0][1];
}

describe("MEH-4423 — «דוכן בשוק» on step 2", () => {
  it("closed: the box is unticked and no stand rows render", async () => {
    await toDetails();
    const box = screen.getByTestId("register-fulfilment-market");
    expect(box).toHaveAttribute("type", "checkbox");
    expect(box).not.toBeChecked();
    expect(screen.queryByTestId("register-market-stands")).toBeNull();
  });

  it("open with no filled stand: the advance is blocked before any registration request", async () => {
    await toDetails();
    fireEvent.click(screen.getByTestId("register-fulfilment-market"));
    expect(screen.getByTestId("register-market-stand-label-0")).toBeInTheDocument();
    fireEvent.click(nextBtn());
    expect(screen.queryByTestId("register-frame-category")).toBeNull();
    expect(screen.getByTestId("register-fulfilment-error")).toHaveTextContent(
      "market_stands.required_none",
    );
    expect(registerPosts(api.post)).toHaveLength(0);
  });

  it("a half-filled row: its own message, tied to the row's fields", async () => {
    await toDetails();
    fireEvent.click(screen.getByTestId("register-fulfilment-market"));
    fillStand(0, { label: "שוק האיכרים", city: "חיפה" });
    fireEvent.click(screen.getByTestId("register-market-stand-add"));
    fillStand(1, { label: "שוק", city: "" });
    fireEvent.click(nextBtn());
    expect(screen.queryByTestId("register-frame-category")).toBeNull();
    const error = screen.getByTestId("register-fulfilment-error");
    expect(error).toHaveTextContent("market_stands.required_row");
    // The name is fine; only the town is missing, so only the town is marked.
    expect(screen.getByTestId("register-market-stand-label-1")).not.toHaveAttribute("aria-invalid");
    const bad = screen.getByTestId("register-market-stand-city-1");
    expect(bad).toHaveAttribute("aria-invalid", "true");
    expect(bad).toHaveAttribute("aria-describedby", error.id);
    expect(error.id).toBeTruthy();
    expect(screen.getByTestId("register-market-stand-label-0")).not.toHaveAttribute("aria-invalid");
  });

  it("a town that is not on the list blocks the advance, like the business's town", async () => {
    await toDetails();
    fireEvent.click(screen.getByTestId("register-fulfilment-market"));
    fillStand(0, { label: "שוק האיכרים", city: UNKNOWN_TOWN });
    fireEvent.click(nextBtn());
    expect(screen.queryByTestId("register-frame-category")).toBeNull();
    expect(screen.getByTestId("register-fulfilment-error")).toHaveTextContent(
      `${K}.validation.city_pick_from_list`,
    );
    expect(screen.getByTestId("register-market-stand-city-0")).toHaveAttribute("aria-invalid", "true");
    expect(registerPosts(api.post)).toHaveLength(0);
  });

  it("one stand: posts stand-only booleans and the stand", async () => {
    await toDetails();
    fireEvent.click(screen.getByTestId("register-fulfilment-market"));
    fillStand(0, { label: "שוק האיכרים", city: "חיפה", hours: "שישי 8:00–13:00" });
    const body = await advanceAndSubmit();
    expect(body).toMatchObject({
      has_physical_location: false,
      offers_delivery: false,
      sells_at_markets: true,
      market_stands: [{ label: "שוק האיכרים", city: "חיפה", opening_hours: "שישי 8:00–13:00" }],
    });
  });

  it("many stands: a second row is added, the first removed, in order", async () => {
    await toDetails();
    fireEvent.click(screen.getByTestId("register-fulfilment-market"));
    fillStand(0, { label: "שוק האיכרים", city: "חיפה" });
    fireEvent.click(screen.getByTestId("register-market-stand-add"));
    fillStand(1, { label: "שוק הנמל", city: "תל אביב" });
    fireEvent.click(screen.getByTestId("register-market-stand-add"));
    fillStand(2, { label: "שוק בנימינה", city: "בנימינה" });
    fireEvent.click(screen.getByTestId("register-market-stand-remove-0"));
    const body = await advanceAndSubmit();
    expect(body.market_stands).toEqual([
      { label: "שוק הנמל", city: "תל אביב", opening_hours: null },
      { label: "שוק בנימינה", city: "בנימינה", opening_hours: null },
    ]);
  });

  it("at the cap the add button gives way to a line that says why", async () => {
    await toDetails();
    fireEvent.click(screen.getByTestId("register-fulfilment-market"));
    expect(screen.queryByTestId("register-market-stand-cap")).toBeNull();
    for (let i = 1; i < SHARED.max_market_stands; i++) {
      fireEvent.click(screen.getByTestId("register-market-stand-add"));
    }
    expect(screen.getByTestId(`register-market-stand-label-${SHARED.max_market_stands - 1}`)).toBeInTheDocument();
    expect(screen.queryByTestId("register-market-stand-add")).toBeNull();
    expect(screen.getByTestId("register-market-stand-cap")).toHaveTextContent(
      `market_stands.cap ${SHARED.max_market_stands}`,
    );
  });

  it("a stand beside a place keeps the place, and an unticked box sends no stands", async () => {
    await toDetails();
    fireEvent.click(screen.getByTestId("register-fulfilment-onsite"));
    fireEvent.click(screen.getByTestId("register-fulfilment-market"));
    fillStand(0, { label: "שוק האיכרים", city: "חיפה" });
    fireEvent.click(screen.getByTestId("register-fulfilment-market"));
    const body = await advanceAndSubmit();
    expect(body).toMatchObject({ has_physical_location: true, sells_at_markets: false });
    expect(body).not.toHaveProperty("market_stands");
  });

  it("every new key exists in he.json and en.json", () => {
    const keys = ["field_label", "field_hint", "row_label", "label", "label_placeholder", "city", "hours", "hours_placeholder", "add", "remove", "required_none", "required_row", "cap"];
    for (const msgs of [he, en]) {
      for (const k of keys) expect(msgs.market_stands[k], k).toBeTruthy();
      expect(msgs.market_stands.required, "split into required_none / required_row").toBeUndefined();
      expect(msgs.settings.locations.errors.last_market_stand).toBeTruthy();
      expect(msgs.dashboard.producer.delivery.errors.market_stand_required).toBeTruthy();
    }
    // The approved wording names the dashboard card and the location kind by
    // their real labels (Sapir's table, review F7).
    expect(he.settings.locations.errors.last_market_stand).toContain(`«${he.dashboard.producer.delivery.heading}»`);
    expect(he.market_stands.field_hint).toContain(`«${he.settings.locations.section_heading}»`);
    expect(he.market_stands.field_hint).toContain(`«${he.settings.locations.kind.market_stand}»`);
  });
});

describe("MEH-4467 — «נמכר דרך חנויות אחרות» on step 2", () => {
  const box = () => screen.getByTestId("register-partner-stores-toggle");
  const names = () => screen.getByTestId("register-partner-stores-names");

  it("closed: unticked, no names field; ticked and empty: the advance is blocked at the field", async () => {
    await toDetails();
    expect(box()).not.toBeChecked();
    expect(screen.queryByTestId("register-partner-stores-names")).toBeNull();
    fireEvent.click(box());
    fireEvent.click(nextBtn());
    expect(screen.queryByTestId("register-frame-category")).toBeNull();
    expect(screen.getByText("partner_stores.names_missing")).toBeInTheDocument();
    expect(names()).toHaveAttribute("aria-invalid", "true");
    expect(registerPosts(api.post)).toHaveLength(0);
  });

  it.each([
    ["names_too_many", Array.from({ length: SHARED.max_partner_stores + 1 }, (_, i) => `חנות ${i}`).join(",")],
    ["name_too_long", "א".repeat(SHARED.max_partner_store_name + 1)],
    ["name_letters", "פארמרים, 7"],
  ])("%s: said on this step, not by the server two steps later", async (key, value) => {
    await toDetails();
    fireEvent.click(box());
    fireEvent.change(names(), { target: { value } });
    fireEvent.click(nextBtn());
    expect(screen.queryByTestId("register-frame-category")).toBeNull();
    expect(screen.getByText(`partner_stores.${key}`)).toBeInTheDocument();
  });

  it("many names, nothing else: posts no place, no delivery, and the names", async () => {
    await toDetails();
    fireEvent.click(box());
    fireEvent.change(names(), { target: { value: "פארמרים, עלה הביתה" } });
    const body = await advanceAndSubmit();
    expect(body).toMatchObject({
      has_physical_location: false,
      offers_delivery: false,
      sells_at_markets: false,
      partner_stores: ["פארמרים", "עלה הביתה"],
    });
  });

  it("beside a place, then unticked: the place stays and no names are sent", async () => {
    await toDetails();
    fireEvent.click(screen.getByTestId("register-fulfilment-onsite"));
    fireEvent.click(box());
    fireEvent.change(names(), { target: { value: "פארמרים" } });
    fireEvent.click(box());
    const body = await advanceAndSubmit();
    expect(body.has_physical_location).toBe(true);
    expect(body).not.toHaveProperty("partner_stores");
  });

  it("the form asks about every way the server accepts, and no other", () => {
    expect([...new Set(Object.values(AXIS_FIELD))].sort()).toEqual([...SHARED.location_ways].sort());
  });

  it("a saved draft brings back the tick and the names", async () => {
    const { unmount } = await toDetails();
    fireEvent.click(box());
    fireEvent.change(names(), { target: { value: "פארמרים, " } });
    expect(names()).toHaveValue("פארמרים, ");
    unmount();
    render(<RegisterProducerClient />);
    fireEvent.click(await screen.findByTestId("register-draft-continue"));
    fireEvent.change(screen.getByTestId("register-account-password"), { target: { value: "Abcdefgh1234" } });
    fireEvent.click(nextBtn());
    await waitFor(() => expect(box()).toBeChecked());
    expect(names()).toHaveValue("פארמרים");
  });
});
