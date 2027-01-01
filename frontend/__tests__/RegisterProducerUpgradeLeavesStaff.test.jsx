// MEH-4138: a staff member who registers a business sees, before submit, that
// it ends her membership. Setup below is copied from RegisterProducerClient-02
// (vi.mock applies per file); only the describe at the end is new.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import RegisterProducerClient from "@/app/[locale]/register/producer/RegisterProducerClient";
import { FreshSwr } from "./helpers/fresh-swr";
import { iconPaths } from "./helpers/icon-paths";
import { UserCircle } from "@phosphor-icons/react";
import api from "@/lib/api";

// MEH-866: wizard coverage for the B/C/D wirings that shipped with zero tests —
// 5-frame nav (MEH-847), city/address payload (MEH-853), short_description
// tagline payload + char-count (MEH-860). Layer 1 of 2 (vitest, runs green
// locally). The rendered flow is covered by 18-producer-register-wizard.spec.ts
// (Playwright, verify-on-preview — MEH-360). NO overlap with MEH-830's
// CategorySelector.test.jsx (the selector is mocked here, not under test).

// next-intl: no scope is used by the component (useTranslations()), so t(key)
// returns the literal key path — assertions key off the i18n KEY, not copy.
// MEH-1808: interpolation values are appended to the key so a test can assert
// WHAT was substituted, not merely that some string rendered. Keys called
// without values are byte-identical to before, so every pre-existing assertion
// is untouched — verified: no test in this file asserts on a value-carrying key.
// MEH-2200: the collection notice calls t.rich(), which this mock did not
// expose — 30 tests here crashed on `t.rich is not a function` the moment the
// notice landed on the STORY frame. `.rich` renders the key path AND invokes
// every tag callback, so key-based assertions below are byte-identical while
// the real <Link>/<a> nodes still mount.
vi.mock("next-intl", () => ({
  useTranslations: (scope) => {
    const t = (key, values) => {
      const path = scope ? `${scope}.${key}` : key;
      return values ? `${path} ${Object.values(values).join(" ")}` : path;
    };
    t.rich = (key, tags = {}) => {
      const path = scope ? `${scope}.${key}` : key;
      return [
        path,
        ...Object.entries(tags).map(([name, render]) => (
          <span key={name}>{render(name)}</span>
        )),
      ];
    };
    return t;
  },
}));

const search = vi.hoisted(() => ({ now: "" }));
// The component reads useRouter + useSearchParams (Suspense-wrapped body).
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  // way=form: past the list of ways (openerStart.js)
  useSearchParams: () => new URLSearchParams(search.now || "way=form"),
}));

// MEH-1285: terms/privacy links now use Link from @/i18n/navigation
// (locale-aware); stub it so next-intl's createNavigation isn't loaded
// under jsdom.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));

// Anonymous (non-upgrade) flow by default: user null, auth resolved.
// MEH-994: authState is a mutable ref so the pre-flight upgrade-variant test
// can flip `user` without a second mock module (reset in beforeEach).
const refreshUser = vi.fn();
const authState = { user: null, loading: false };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: authState.user, loading: authState.loading, refreshUser }),
}));

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

// CitySearch stub — emits a string via onChange (MEH-853 contract), so the test
// can set `city` without the real /cities fetch. Mirrors ModalFocusReturn:62.
// MEH-2241 chunk B: the real component also emits `{ known }` (chunk A
// contract) and the wizard now gates on it, so the stub carries the verdict:
// every town is known EXCEPT the one sentinel below, which stands in for
// "typed, 0 suggestions, never picked" — the case C the card measured.
// Tests that fill "תל אביב" are therefore unaffected.
const FREE_TEXT_TOWN = "עיירה שאינה ברשימה";
vi.mock("@/components/CitySearch", () => ({
  default: ({ value, onChange, onKnownChange, id, "aria-invalid": ariaInvalid }) => (
    <input
      data-testid="city"
      id={id}
      aria-invalid={ariaInvalid}
      value={value || ""}
      // Literal, not the constant: vi.mock() is hoisted above `const
      // FREE_TEXT_TOWN`, so the factory cannot reference it. MUST MATCH
      // FREE_TEXT_TOWN — the guard test below fails if the two drift.
      onChange={(e) => onChange(e.target.value, { known: e.target.value !== "עיירה שאינה ברשימה" })}
      // The async half: a test can flip the verdict for the current value
      // without re-emitting it (the real component fires this after a late
      // /cities response). Exposed as a button so no fetch is simulated.
      data-has-known-change={onKnownChange ? "1" : "0"}
      onBlur={() => onKnownChange && onKnownChange(true)}
      // …and the reverse flip (a late response REVOKING a match) rides
      // double-click, so both directions of the async verdict are drivable.
      onDoubleClick={() => onKnownChange && onKnownChange(false)}
    />
  ),
}));

// CategorySelector stub — clicking selects id 1 (non-agricultural name below →
// no farmer declaration). Not under test (MEH-830 owns the real component).
vi.mock("@/components/CategorySelector", () => ({
  default: ({ onChange }) => (
    <button type="button" data-testid="pick-category" onClick={() => onChange(1)}>
      category
    </button>
  ),
}));

// MEH-3074: the STORY-step preview mounts the real ProducerCard. Its own
// behaviour is covered in ProducerCard.test.jsx; here only the producer object
// the wizard hands it crosses the boundary.
vi.mock("@/components/ProducerCard", () => ({
  default: ({ producer }) => (
    <div data-testid="preview-card" data-producer={JSON.stringify(producer)} />
  ),
}));

// OAuth widget has GSI side effects + is frozen — stub it out.
vi.mock("@/components/ProducerOAuthButtons", () => ({ default: () => <div data-testid="oauth" /> }));

// MEH-1808: MiniMap pulls in Leaflet, which needs a real window/canvas. The
// component under test here is the register step's STATE MACHINE — which of the
// three address states renders — so the map is stubbed down to the two props
// that carry meaning across the boundary. MiniMap's own behaviour (including
// that these two props exist and default correctly) is pinned separately in
// MiniMap.test.jsx.
vi.mock("@/components/MiniMap", () => ({
  // MEH-2182: the stub surfaces `draggableMarker` and exposes a button that
  // fires `onMarkerDragEnd`, so a test can drive the drag deterministically.
  // Leaflet's real drag is not the subject here — what the wizard DOES with the
  // resulting coordinates is. The prop passthrough itself is asserted against
  // the real component in MiniMap.test.jsx.
  default: ({ lat, lng, zoom, showNavigation, draggableMarker, onMarkerDragEnd }) => (
    <div
      data-testid="mini-map"
      data-lat={String(lat)}
      data-lng={String(lng)}
      data-zoom={String(zoom)}
      data-show-navigation={String(showNavigation)}
      data-draggable-marker={String(draggableMarker)}
    >
      {/* MEH-2182: mirrors the real component, which binds `dragend` ONLY when
          `draggableMarker` is set — so a consumer that stops opting in loses
          the affordance here too, and every test that drags goes red instead of
          quietly clicking a no-op button. */}
      {draggableMarker && onMarkerDragEnd ? (
        <button
          type="button"
          data-testid="mini-map-drag-pin"
          onClick={() => onMarkerDragEnd({ lat: 32.1111, lng: 34.2222 })}
        >
          drag
        </button>
      ) : null}
    </div>
  ),
}));

// AddressSearch is stubbed so a test can drive BOTH paths deterministically:
// free typing (onChange only — no coordinates) and picking a suggestion
// (onSelect with a full payload). The real component's network debounce is not
// under test here; its contract is AddressSearch.jsx:39.
vi.mock("@/components/AddressSearch", () => ({
  // MEH-2181: `city` is surfaced as a data attribute so a test can assert the
  // wizard opts into city-scoped lookup. The real scoping is proven at the
  // provider boundary in places.test.js; this only pins the wiring.
  default: ({ value, onChange, onSelect, inputTestId, id, placeholder, city }) => (
    <div data-testid="address-search-mock" data-city={city ?? ""}>
      <input
        id={id}
        data-testid={inputTestId}
        placeholder={placeholder}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        data-testid="address-pick"
        onClick={() =>
          onSelect({
            street: "דרך שרה",
            city: "זכרון יעקב",
            displayName: "דרך שרה, זכרון יעקב",
            lat: 32.5731,
            lng: 34.9512,
          })
        }
      >
        pick
      </button>
      {/* A second suggestion in a DIFFERENT town — the case self-QA caught. */}
      <button
        type="button"
        data-testid="address-pick-other-town"
        onClick={() =>
          onSelect({
            street: "דרך שרה אהרונסון",
            city: "חיפה",
            displayName: "דרך שרה אהרונסון, חיפה",
            lat: 32.794,
            lng: 34.9896,
          })
        }
      >
        pick other
      </button>
    </div>
  ),
}));

const K = "auth.register.producer";

// MEH-2138 chunk F: jsdom DEFINES `window.scrollTo`, but its body only logs
// "Not implemented: Window's scrollTo() method" — so once STEP.CONFIRM scrolls
// to the top, EVERY test in this file that reaches CONFIRM prints that error
// (measured: 0 before the effect, 14 after). Replaced once, at module scope, so
// no test stacks a spy on a spy; `vi.clearAllMocks()` in beforeEach resets its
// history between tests. Environment shim, not a behavioural mock — the
// MEH-729 class already established in __tests__/setup.js. Scoped to this file
// rather than added to that setup because this is the only component that
// calls it, and a global override could mask a future assertion elsewhere.
const scrollToSpy = vi.fn();
window.scrollTo = scrollToSpy;
// The email and the phone have no example inside them (MEH-4821).
const BY_ID = { email: "register-account-email", phone: "register-details-phone" };
const ph = (key) => (BY_ID[key] ? screen.getByTestId(BY_ID[key]) : screen.getByPlaceholderText(`${K}.fields.${key}`));
const nextBtn = () => screen.getByText(`${K}.actions.next`);

beforeEach(() => {
  vi.clearAllMocks();
  // GET /categories — one license-neutral, non-agricultural category (no farmer
  // declaration, and not in LICENSE_REQUIRED_CATEGORIES) so the shared walk
  // reaches STORY without tripping the MEH-952 license gate. The license-required
  // path is exercised in its own describe block below with an overriding mock.
  api.get.mockResolvedValue({ data: [{ id: 1, name: "ביצים" }] });
  // Non-upgrade ack: no access_token in the response → CONFIRM (non-upgrade).
  api.post.mockResolvedValue({ data: {} });
  search.now = "";
  authState.user = null; // MEH-994: upgrade-variant test mutates this
  // MEH-1814: clearAllMocks() clears call history but NOT implementations, so
  // the role-flipping refreshUser below would leak into every later test in
  // this file. Reset restores the inert default (returns undefined).
  refreshUser.mockReset();
  try { localStorage.clear(); } catch { /* jsdom */ }
});

// MEH-994: the wizard now opens on the pre-flight screen. Real click-through
// of "מתחילים" (not an auto-skip-under-test flag) so every walk exercises the
// production entry path before reaching frame 01.
async function renderWizard() {
  render(<RegisterProducerClient />, { wrapper: FreshSwr });
  await screen.findByTestId("register-hero-heading"); // MEH-3656: no pre-flight screen any more
}

// Fill ACCOUNT and walk to a target frame. Returns once the target marker shows.
async function fillAccountToDetails() {
  fireEvent.change(ph("name"), { target: { value: "טסט" } });
  fireEvent.change(ph("email"), { target: { value: "t@example.com" } });
  fireEvent.change(screen.getByTestId("register-account-password"), { target: { value: "Abcdefgh1234" } }); // ≥12 (passwordValid)
  fireEvent.click(nextBtn());
  await screen.findByText(`${K}.steps.business.title`); // DETAILS marker
}

async function fillDetailsToStory() {
  fireEvent.change(ph("producer_name"), { target: { value: "העסק שלי" } });
  fireEvent.change(ph("phone"), { target: { value: "0501234567" } }); // valid IL
  fireEvent.change(screen.getByTestId("city"), { target: { value: "תל אביב" } });
  // MEH-2640: step 2's one question is required and starts unanswered, so a
  // traversal that does not answer it no longer leaves DETAILS.
  fireEvent.click(screen.getByTestId("register-fulfilment-onsite"));
  fireEvent.click(nextBtn()); // → CATEGORY
  fireEvent.click(await screen.findByTestId("pick-category")); // select category id 1
  // MEH-3656: a business submits from CATEGORY — the story step left its path.
  await screen.findByTestId("register-category-submit"); // submitting-frame marker
}

// MEH-1471: the attribution dropdown on the STORY step. MEH-2183 made it
// OPTIONAL (no submit gate), but the flows below still pick a key so they keep
// asserting the populated payload. The <select> stores English keys (labels
// come from i18n, mocked to key paths), so change the value directly.
function selectReferral(value = "instagram") {
  fireEvent.change(screen.getByTestId("register-referral-source"), {
    target: { value },
  });
}

// MEH-1489 chunk A — early auth-state gate. A logged-in producer/admin can never
// complete the wizard (409 already_has_producer / 403 admin at submit), so they
// see a terminal screen instead of the preflight+wizard. Guests + logged-in
// consumers (MEH-143 upgrade path) are unchanged — the two upgrade-path tests
// above (user without a role) already pin that the preflight still renders.
describe("MEH-4138 upgrade banner: registering leaves the team", () => {
  it("a staff member is told which team she leaves", async () => {
    authState.user = { email: "dana@example.com", staff_of: { producer_id: "p-1", name: "מאפיית הגבעה" } };
    render(<RegisterProducerClient />, { wrapper: FreshSwr });
    const line = await screen.findByTestId("register-upgrade-leaves-staff");
    expect(line).toHaveTextContent("auth.register.producer.upgrade_banner.leaves_staff מאפיית הגבעה");
  });

  it("an account with no team shows no such line", async () => {
    authState.user = { email: "dana@example.com", staff_of: null };
    render(<RegisterProducerClient />, { wrapper: FreshSwr });
    await screen.findByText(/upgrade_banner\.attached_to_account/);
    expect(screen.queryByTestId("register-upgrade-leaves-staff")).toBeNull();
  });

  // Sapir 30/12: a leaf beside words it has nothing to do with.
  it("the account line has the account icon", async () => {
    authState.user = { email: "dana@example.com", staff_of: null };
    render(<RegisterProducerClient />, { wrapper: FreshSwr });
    const notice = await screen.findByTestId("register-account-notice");
    expect(notice.innerHTML).toContain(iconPaths(UserCircle));
  });
});

// MEH-4467: the jump past the account step when the sign-in resolves late now
// happens during render (it was an effect keyed on isUpgrade). A sign-out and
// a second sign-in mid-wizard must not move her back or skip anything.
describe("MEH-4467 late sign-in jumps past the account step", () => {
  it("guest → signed in → signed out → signed in keeps the details step", () => {
    authState.user = null;
    const { rerender } = render(<RegisterProducerClient />, { wrapper: FreshSwr });
    expect(screen.getByTestId("oauth")).toBeInTheDocument();
    expect(screen.queryByTestId("city")).toBeNull();

    authState.user = { email: "dana@example.com", staff_of: null };
    rerender(<RegisterProducerClient />);
    expect(screen.getByTestId("city")).toBeInTheDocument();
    expect(screen.queryByTestId("oauth")).toBeNull();

    authState.user = null;
    rerender(<RegisterProducerClient />);
    authState.user = { email: "dana@example.com", staff_of: null };
    rerender(<RegisterProducerClient />);
    expect(screen.getByTestId("city")).toBeInTheDocument();
  });
});

// Sapir 30/12: «כדאי ש2 ההודעות האלו לא יהיו אחת אחרי השנייה».
describe("a personal link that filled in the business (MEH-4467)", () => {
  const FILLED = "auth.register.producer.prefill_notice";
  const link = (answer) => {
    search.now = "prefill=abc";
    api.get.mockImplementation((url) => (url.includes("/prefill/") ? answer() : Promise.resolve({ data: [] })));
    render(<RegisterProducerClient />, { wrapper: FreshSwr });
  };

  it("signed in: the account and the filled form are one box", async () => {
    authState.user = { email: "dana@example.com", staff_of: null };
    link(() => Promise.resolve({ data: { name: "מאפיית הגבעה" } }));
    await screen.findByText(FILLED);
    const notice = within(screen.getByTestId("register-account-notice"));
    expect(notice.getByText(/upgrade_banner\.attached_to_account/)).toBeInTheDocument();
    expect(notice.getByText(FILLED)).toBeInTheDocument();
    expect(screen.getAllByText(FILLED)).toHaveLength(1);
  });

  it("a guest gets the filled notice in a box of its own", async () => {
    link(() => Promise.resolve({ data: { name: "מאפיית הגבעה" } }));
    expect(await screen.findByTestId("register-prefill-notice")).toHaveTextContent(FILLED);
    expect(screen.queryByText(/upgrade_banner/)).toBeNull();
  });

  it("an unknown link does not say the details were filled in", async () => {
    link(() => Promise.reject(new Error("404")));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/register/producer/prefill/abc"));
    await screen.findByTestId("register-hero-heading");
    expect(screen.queryByText(FILLED)).toBeNull();
  });
});
