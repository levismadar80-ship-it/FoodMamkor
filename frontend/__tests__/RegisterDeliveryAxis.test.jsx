import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import RegisterProducerClient from "@/app/[locale]/register/producer/RegisterProducerClient";
import { FreshSwr } from "./helpers/fresh-swr";
import api from "@/lib/api";
import { registerPosts } from "./helpers/register-post";

/**
 * MEH-1838 chunk B — the delivery axis on producer registration,
 * as MEH-2640 reshaped it.
 *
 * MEH-2640 REPLACED the four controls (two checkboxes, a nationwide toggle and
 * a city picker) with ONE required question; MEH-2939 made it two checkboxes
 * (מגיעים אלינו / משלוחים, at least one) instead of three radios. The
 * nationwide flag and the city list are no longer collected at registration at
 * all — the dashboard owns delivery areas (dashboard/edit/cards.jsx:1572,
 * covered by EditTabDeliveryCard.test.jsx), and ProducerRegister defaults both
 * (schemas.py:959-960).
 *
 * So the cells that asserted nationwide/city-list payload shapes and the
 * "delivery with neither nationwide nor cities" gate are gone with the
 * controls they drove. What survives, and is what this file now pins, is the
 * part that still exists and still matters: the ONE question maps to the right
 * pair of booleans in the POST body, and it is required.
 *
 * Chunk A (#2959) added the four fields to `ProducerRegister`
 * (schemas.py:701-704). The form never sent them, and **Pydantic drops unknown
 * fields silently** — so the request returned 200, the seller saw success, and
 * every business landed on the same default shape. That is the failure mode
 * this file is built against: a green happy-path test proves nothing here,
 * because the happy path was already green while the feature did not exist.
 *
 * So the load-bearing assertions read the **POST body** (`api.post.mock.calls`)
 * rather than the rendered form or the response. Delete the payload block in
 * `handleSubmit` and every one of them goes red; delete the UI and the gate
 * tests go red. Neither can pass against a form that captures nothing.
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

vi.mock("@/components/CitySearch", () => ({
  // MEH-2241 chunk B: the wizard gates DETAILS→CATEGORY on CitySearch's
  // `{ known }` verdict (chunk A contract), so a one-argument emit now reads
  // as an unknown town and blocks the advance. This file's subject is not
  // the city gate — every town it types is vouched for.
  default: ({ value, onChange, id }) => (
    <input data-testid="city" id={id} value={value || ""} onChange={(e) => onChange(e.target.value, { known: true })} />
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
  refreshUser.mockReset();
  try {
    localStorage.clear();
  } catch {
    /* jsdom */
  }
});

async function renderWizard() {
  render(<RegisterProducerClient />, { wrapper: FreshSwr });
  await screen.findByTestId("register-hero-heading"); // MEH-3656: no pre-flight screen any more
}

async function fillAccountToDetails() {
  fireEvent.change(ph("name"), { target: { value: "טסט" } });
  fireEvent.change(ph("email"), { target: { value: "t@example.com" } });
  fireEvent.change(screen.getByTestId("register-account-password"), { target: { value: "Abcdefgh1234" } });
  fireEvent.click(nextBtn());
  await screen.findByText(`${K}.steps.business.title`);
}

// Fills the DETAILS required fields but does NOT advance — so each test below
// can set the axis itself and then decide whether the advance should succeed.
function fillDetailsFields() {
  fireEvent.change(ph("producer_name"), { target: { value: "העסק שלי" } });
  fireEvent.change(ph("phone"), { target: { value: "0501234567" } });
  fireEvent.change(screen.getByTestId("city"), { target: { value: "תל אביב" } });
}

// DETAILS → CATEGORY → submit (MEH-3656: CATEGORY is the last business frame).
// Assumes the axis is already valid.
async function advanceAndSubmit() {
  fireEvent.click(nextBtn()); // → CATEGORY
  fireEvent.click(await screen.findByTestId("pick-category"));
  screen.getAllByRole("checkbox").forEach((cb) => fireEvent.click(cb));
  fireEvent.click(screen.getByText(`${K}.actions.submit`));
  await waitFor(() => expect(registerPosts(api.post)).toHaveLength(1));
  return registerPosts(api.post)[0][1];
}

describe("MEH-2640 — one question, the right two booleans in the POST body", () => {
  // Still reading the POST body rather than the form, for MEH-1838's original
  // reason: Pydantic drops unknown fields silently, so a form that captures
  // nothing still returns 200. A rendered radio proves nothing on its own.
  // MEH-2939: two checkboxes, not three radios. Every allowed combination
  // maps 1:1 onto the two booleans; «neither» is the fourth cell, blocked below.
  it.each([
    [["onsite"], { has_physical_location: true, offers_delivery: false }],
    [["delivery"], { has_physical_location: false, offers_delivery: true }],
    [["onsite", "delivery"], { has_physical_location: true, offers_delivery: true }],
  ])("«%s» posts the matching pair", async (boxes, expected) => {
    await renderWizard();
    await fillAccountToDetails();
    fillDetailsFields();
    for (const box of boxes) fireEvent.click(screen.getByTestId(`register-fulfilment-${box}`));
    const body = await advanceAndSubmit();
    expect(body).toMatchObject(expected);
  });

  it("posts no delivery_nationwide and no delivery_cities — the dashboard owns those", async () => {
    await renderWizard();
    await fillAccountToDetails();
    fillDetailsFields();
    fireEvent.click(screen.getByTestId("register-fulfilment-delivery"));
    const body = await advanceAndSubmit();
    // Explicitly absent, not merely falsy: sending `false`/`[]` from here
    // would re-create the registration-time ownership this ticket removed.
    expect(body).not.toHaveProperty("delivery_nationwide");
    expect(body).not.toHaveProperty("delivery_cities");
  });

  it("unticking a box takes it back out (MEH-2939)", async () => {
    await renderWizard();
    await fillAccountToDetails();
    fillDetailsFields();
    fireEvent.click(screen.getByTestId("register-fulfilment-delivery"));
    fireEvent.click(screen.getByTestId("register-fulfilment-onsite"));
    fireEvent.click(screen.getByTestId("register-fulfilment-delivery"));
    const body = await advanceAndSubmit();
    expect(body).toMatchObject({ has_physical_location: true, offers_delivery: false });
  });

  it("they are checkboxes, and «גם וגם» is gone (MEH-2939)", async () => {
    await renderWizard();
    await fillAccountToDetails();
    for (const box of ["onsite", "delivery"]) {
      expect(screen.getByTestId(`register-fulfilment-${box}`)).toHaveAttribute("type", "checkbox");
    }
    expect(screen.queryByTestId("register-fulfilment-both")).toBeNull();
  });
});

describe("MEH-2640 — the question is required, and the gate can actually fire", () => {
  it("neither ticked → the advance is BLOCKED before any registration request (MEH-2939)", async () => {
    await renderWizard();
    await fillAccountToDetails();
    fillDetailsFields();
    fireEvent.click(nextBtn());
    // This is the cell the first implementation could never have failed: the
    // form's defaults (has_physical_location:true + offers_delivery:false)
    // already spell "onsite", so a value DERIVED from them is never empty and
    // the radio arrives pre-lit. The answer is stored separately for exactly
    // this reason.
    expect(screen.getByTestId("register-frame-details")).toBeInTheDocument();
    expect(screen.queryByTestId("register-frame-category")).not.toBeInTheDocument();
    expect(registerPosts(api.post)).toHaveLength(0);
    expect(screen.getByTestId("register-fulfilment-error")).toHaveTextContent(
      `${K}.fields.fulfilment.required`,
    );
  });

  it("no radio is pre-selected before she answers", async () => {
    await renderWizard();
    await fillAccountToDetails();
    fillDetailsFields();
    for (const option of ["onsite", "delivery"]) {
      expect(screen.getByTestId(`register-fulfilment-${option}`)).not.toBeChecked();
    }
  });

  it("answering clears the error and lets her through", async () => {
    await renderWizard();
    await fillAccountToDetails();
    fillDetailsFields();
    fireEvent.click(nextBtn());
    expect(screen.getByTestId("register-fulfilment-error")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("register-fulfilment-delivery"));
    expect(screen.queryByTestId("register-fulfilment-error")).toBeNull();
    fireEvent.click(nextBtn());
    expect(await screen.findByTestId("register-frame-category")).toBeInTheDocument();
  });

  it("step 2 no longer renders the four controls it replaced", async () => {
    await renderWizard();
    await fillAccountToDetails();
    for (const gone of [
      "register-delivery-axis",
      "register-has-physical-location",
      "register-offers-delivery",
      "register-delivery-nationwide",
      "register-delivery-cities",
      "register-multi-location-toggle",
      "register-organizer-option",
      "register-details-address",
    ]) {
      expect(screen.queryByTestId(gone), gone).toBeNull();
    }
    // MEH-3656: the helper notes under the question left with the rest of the
    // step-2 helper text — delivery areas, hours and WhatsApp orders are
    // explained where they are edited, in the dashboard.
    for (const gone of [
      "register-delivery-note",
      "register-fulfilment-whatsapp-note",
      "register-fulfilment-hint",
    ]) {
      expect(screen.queryByTestId(gone), gone).toBeNull();
    }
    // Those testids exist nowhere now; the keys are what t() renders here, so
    // this is the line that reddens if the copy returns under another testid.
    expect(document.body.textContent).not.toMatch(/fields\.(areas_note|whatsapp_note|multi_hint|free_hint)/);
  });

  // MEH-3656: the MEH-2447 hours hint is gone with the other step-2 notes —
  // no choice shows it any more.
  it.each([
    ["none picked", []],
    ["onsite", ["onsite"]],
    ["delivery", ["delivery"]],
    ["both boxes", ["onsite", "delivery"]],
  ])("no hours hint with %s", async (_label, boxes) => {
    await renderWizard();
    await fillAccountToDetails();
    for (const box of boxes) fireEvent.click(screen.getByTestId(`register-fulfilment-${box}`));
    expect(screen.queryByTestId("register-fulfilment-hours-hint")).toBeNull();
    expect(document.body.textContent).not.toMatch(/fields\.hours_hint/);
  });
});

// MEH-3656: the MEH-2938 store link is no longer asked at signup; the
// dashboard's contact card edits the same column (ContactChannelsCard).
describe("MEH-3656 — the online-store link is not asked at signup", () => {
  it("step 2 has no store-link field, and the body posts null", async () => {
    await renderWizard();
    await fillAccountToDetails();
    fillDetailsFields();
    fireEvent.click(screen.getByTestId("register-fulfilment-onsite"));
    expect(screen.queryByTestId("register-external-order")).toBeNull();
    expect(document.body.textContent).not.toMatch(/external_order_form/);
    const body = await advanceAndSubmit();
    expect(body.external_order_form).toBeNull();
  });
});

// MEH-4006: the place box opens «מתי אפשר להגיע?» (fixed hours / by
// arrangement, one pick of two). Closed before the tick, closed again after it.
describe("MEH-4006 — «when» opens only under a ticked place box", () => {
  const when = () => screen.queryByTestId("register-fulfilment-when");
  const pick = (v) => when().querySelector(`[data-value="${v}"]`);

  it("closed before the tick, open after it with fixed hours picked", async () => {
    await renderWizard();
    await fillAccountToDetails();
    expect(when()).toBeNull();
    fireEvent.click(screen.getByTestId("register-fulfilment-onsite"));
    expect(when()).not.toBeNull();
    expect(pick("onsite")).toHaveAttribute("aria-checked", "true");
    expect(pick("arranged")).toHaveAttribute("aria-checked", "false");
  });

  it("«בתיאום מראש» + delivery posts by_arrangement with the place and delivery", async () => {
    await renderWizard();
    await fillAccountToDetails();
    fillDetailsFields();
    fireEvent.click(screen.getByTestId("register-fulfilment-onsite"));
    fireEvent.click(pick("arranged"));
    fireEvent.click(screen.getByTestId("register-fulfilment-delivery"));
    const body = await advanceAndSubmit();
    expect(body).toMatchObject({ has_physical_location: true, by_arrangement: true, offers_delivery: true });
  });

  it("unticking the place after «בתיאום מראש» closes «when» and drops the place", async () => {
    await renderWizard();
    await fillAccountToDetails();
    fillDetailsFields();
    fireEvent.click(screen.getByTestId("register-fulfilment-onsite"));
    fireEvent.click(pick("arranged"));
    fireEvent.click(screen.getByTestId("register-fulfilment-onsite"));
    expect(when()).toBeNull();
    fireEvent.click(screen.getByTestId("register-fulfilment-delivery"));
    const body = await advanceAndSubmit();
    expect(body).toMatchObject({ has_physical_location: false, by_arrangement: false, offers_delivery: true });
  });
});

// MEH-4006 review: a draft saved with «בתיאום מראש» comes back with the box
// ticked and the pick on «בתיאום מראש»; switching back and re-picking.
describe("MEH-4006 — «when» from a saved draft, and switching back", () => {
  const when = () => screen.queryByTestId("register-fulfilment-when");
  const pick = (v) => when().querySelector(`[data-value="${v}"]`);

  it("a draft with arranged+delivery loads the box ticked and «בתיאום מראש» picked", async () => {
    localStorage.setItem("token", "tok-123");
    authState.user = { role: "user" };
    localStorage.setItem(
      "producer_registration_draft",
      JSON.stringify({ v: 2, savedAt: Date.now() - 60_000, step: 2, form: { producer_name: "העסק שלי", fulfilment: "arranged+delivery" } }),
    );
    render(<RegisterProducerClient />, { wrapper: FreshSwr });
    fireEvent.click(await screen.findByTestId("register-draft-continue"));
    await waitFor(() => expect(screen.getByTestId("register-fulfilment-onsite")).toBeChecked());
    expect(screen.getByTestId("register-fulfilment-delivery")).toBeChecked();
    expect(pick("arranged")).toHaveAttribute("aria-checked", "true");
  });

  it("arranged → fixed hours posts by_arrangement false; re-picking changes nothing", async () => {
    await renderWizard();
    await fillAccountToDetails();
    fillDetailsFields();
    fireEvent.click(screen.getByTestId("register-fulfilment-onsite"));
    fireEvent.click(pick("arranged"));
    fireEvent.click(pick("onsite"));
    fireEvent.click(pick("onsite"));
    expect(pick("onsite")).toHaveAttribute("aria-checked", "true");
    const body = await advanceAndSubmit();
    expect(body).toMatchObject({ has_physical_location: true, by_arrangement: false, offers_delivery: false });
  });
});
