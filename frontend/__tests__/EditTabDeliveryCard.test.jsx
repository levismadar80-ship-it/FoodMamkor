/**
 * Edit-tab DeliveryCard isolation tests (MEH-1242 PR 5).
 *
 * Renders each card directly under the real NextIntlClientProvider + he.json
 * (EditTabCategoriesCard harness). Covers the owner location-mode editor's
 * client guards (delivery needs cities-or-nationwide; neither type blocks save)
 * + the save payload.
 *
 * MEH-2142: the HoursCard block that lived here was removed with the card
 * itself. Store hours became a per-location fact — the owner edits them on her
 * ProducerLocation rows — and `Producer.opening_hours` is no longer
 * owner-writable at all, so an editor test here would be asserting a save the
 * API now drops. The replacement coverage is
 * `tests/test_meh2142_hours_owner_path.py` (the write path is closed) and
 * `__tests__/resolve-store-hours.test.js` (the read prefers the primary
 * location).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { DeliveryCard } from "@/app/[locale]/producer/dashboard/edit/cards";
import { shownText } from "./helpers/shown-text";

// MEH-1306: cards.jsx now imports @/i18n/navigation (view-on-page link);
// mock it so createNavigation's next/navigation import never loads in jsdom.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const D = he.dashboard.producer.delivery;

function renderCard(Comp, props = {}) {
  const onSave = vi.fn();
  const utils = render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <Comp profile={{}} onSave={onSave} {...props} />
    </NextIntlClientProvider>,
  );
  return { onSave, ...utils };
}

beforeEach(() => {
  vi.clearAllMocks();
  // CitiesAutocomplete /cities; site ordering is not open for this business.
  api.get.mockImplementation(async (url) => {
    if (url === "/producers/me/order-settings") throw { response: { status: 403, data: { detail: "" } } };
    return { data: [] };
  });
  api.put.mockResolvedValue({ data: {} });
});

// The days and the notice open once the card knows who owns them.
const ordersRead = () => waitFor(() => expect(screen.getByRole("combobox", { name: D.order_lead_label })).toBeEnabled());

describe("Edit-tab DeliveryCard (isolation)", () => {
  it("MEH-3972: delivery with no cities saves (the page reads «בתיאום מראש»)", async () => {
    renderCard(DeliveryCard, {
      profile: {
        has_physical_location: true,
        offers_delivery: false,
        delivery_nationwide: false,
        delivery_areas: [],
      },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: D.offers_delivery }));
    expect(screen.getByText(D.delivery_cities_optional_hint)).toBeInTheDocument();
    const saveBtn = screen.getByRole("button", { name: D.save_cta });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        "/producers/me",
        expect.objectContaining({ offers_delivery: true, delivery_nationwide: false, delivery_areas: [] }),
      ),
    );
  });

  it("enabling delivery then nationwide saves the location mode", async () => {
    const { onSave } = renderCard(DeliveryCard, {
      profile: {
        has_physical_location: true,
        offers_delivery: false,
        delivery_nationwide: false,
        delivery_areas: [],
      },
    });
    // Seeded, not dirty → save disabled.
    expect(screen.getByRole("button", { name: D.save_cta })).toBeDisabled();

    await ordersRead();
    fireEvent.click(screen.getByRole("checkbox", { name: D.offers_delivery }));

    // Mark nationwide → cities cleared, unblocked.
    fireEvent.click(screen.getByRole("checkbox", { name: D.delivery_nationwide }));
    const saveBtn = screen.getByRole("button", { name: D.save_cta });
    expect(saveBtn).not.toBeDisabled();

    fireEvent.click(saveBtn);
    await waitFor(() =>
      // MEH-1644: the card saves structured delivery_areas rows now.
      expect(api.put).toHaveBeenCalledWith("/producers/me", {
        has_physical_location: true,
        by_arrangement: false,
        offers_delivery: true,
        delivery_nationwide: true,
        delivery_areas: [],
        delivery_excluded_cities: [],
        partner_stores: [], // MEH-3977
        sells_at_markets: false, // MEH-4423
        order_lead_days: null, // MEH-4145
        // MEH-1577: the card always sends both cost fields; null = not stated.
        delivery_fee: null,
        free_delivery_above: null,
        delivery_min_order: null,
        delivery_days_min: null,
        delivery_days_max: null,
        delivery_zones: [],
        seen: { delivery_areas: [], delivery_nationwide: false, has_physical_location: true, offers_delivery: false },
      }),
    );
    await waitFor(() => expect(onSave).toHaveBeenCalled());
  });

  it("nationwide reveals the exclusion field and persists delivery_excluded_cities (MEH-1255)", async () => {
    const { onSave } = renderCard(DeliveryCard, {
      profile: {
        has_physical_location: false,
        offers_delivery: true,
        delivery_nationwide: true,
        delivery_areas: [],
        delivery_excluded_cities: ["אילת"],
      },
    });
    // The exclusion label + hint render in nationwide mode; the delivery-cities
    // label does not (that field is hidden when nationwide).
    expect(screen.getByText(D.delivery_excluded_label)).toBeInTheDocument();
    expect(screen.getByText(D.delivery_excluded_hint)).toBeInTheDocument();
    expect(screen.queryByText(D.delivery_cities_label)).not.toBeInTheDocument();

    // Seeded + not dirty → save disabled. Make a real change (add a physical
    // location) so the seeded exclusion list round-trips through the payload.
    expect(screen.getByRole("button", { name: D.save_cta })).toBeDisabled();
    await ordersRead();
    fireEvent.click(screen.getByRole("checkbox", { name: D.place_onsite }));
    const saveBtn = screen.getByRole("button", { name: D.save_cta });
    expect(saveBtn).not.toBeDisabled();

    fireEvent.click(saveBtn);
    await waitFor(() =>
      // MEH-1644: the card saves structured delivery_areas rows now.
      expect(api.put).toHaveBeenCalledWith("/producers/me", {
        has_physical_location: true,
        by_arrangement: false,
        offers_delivery: true,
        delivery_nationwide: true,
        delivery_areas: [],
        delivery_excluded_cities: ["אילת"],
        partner_stores: [], // MEH-3977
        sells_at_markets: false, // MEH-4423
        order_lead_days: null, // MEH-4145
        delivery_fee: null,
        free_delivery_above: null,
        delivery_min_order: null,
        delivery_days_min: null,
        delivery_days_max: null,
        delivery_zones: [],
        seen: { delivery_areas: [], delivery_excluded_cities: ["אילת"], delivery_nationwide: true, has_physical_location: false, offers_delivery: true },
      }),
    );
    await waitFor(() => expect(onSave).toHaveBeenCalled());
  });

  // MEH-1577: the ""-vs-0 mapping. An <input> holds strings, the column holds
  // int-or-null, and the two collapse into each other under any truthiness
  // shortcut — `Number(v) || null` turns a typed 0 into null, downgrading
  // "delivery is free" to "cost not stated" with nothing to show for it.
  it("MEH-1577: a typed 0 saves as 0, an empty field saves as null", async () => {
    const { onSave } = renderCard(DeliveryCard, {
      profile: {
        has_physical_location: true,
        offers_delivery: true,
        delivery_nationwide: true,
      },
    });
    fireEvent.change(screen.getByLabelText(D.fee_label), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        "/producers/me",
        expect.objectContaining({
          delivery_fee: 0, // NOT null — the whole point
          free_delivery_above: null, // untouched field stays unstated
          delivery_min_order: null,
          delivery_days_min: null,
          delivery_days_max: null,
        }),
      ),
    );
    await waitFor(() => expect(onSave).toHaveBeenCalled());
  });

  it("MEH-1577: a stored 0 re-seeds the field as 0, not as blank", () => {
    renderCard(DeliveryCard, {
      profile: {
        has_physical_location: true,
        offers_delivery: true,
        delivery_nationwide: true,
        delivery_fee: 0,
      },
    });
    // `?? ""` keeps the 0; `|| ""` would blank it on every reopen and the
    // owner's free-delivery setting would quietly disappear from the form.
    expect(screen.getByLabelText(D.fee_label)).toHaveValue(0);
  });

  // MEH-1644 — per-city dispatch-day select, saved as structured rows.
  it("MEH-1644: renders a day select per chosen city and saves rows with the canonical day", async () => {
    const { onSave } = renderCard(DeliveryCard, {
      profile: {
        has_physical_location: true,
        offers_delivery: true,
        delivery_nationwide: false,
        delivery_areas: [
          { city: "חיפה", delivery_day: "שישי", min_order: 100 },
          { city: "עכו", delivery_day: null },
        ],
      },
    });
    // Field-standard chrome: label + where-it-appears hint.
    expect(screen.getByText(D.delivery_days_label)).toBeInTheDocument();
    expect(screen.getByText(shownText(D.delivery_days_hint))).toBeInTheDocument();
    // Seeded values: חיפה pre-selected שישי, עכו on the arranged empty option.
    const haifa = screen.getByTestId("delivery-day-select-חיפה");
    const akko = screen.getByTestId("delivery-day-select-עכו");
    expect(haifa.value).toBe("שישי");
    expect(akko.value).toBe("");

    // Change עכו → שלישי and save.
    await ordersRead();
    fireEvent.change(akko, { target: { value: "שלישי" } });
    const saveBtn = screen.getByRole("button", { name: D.save_cta });
    expect(saveBtn).not.toBeDisabled(); // a day change alone is a real edit
    fireEvent.click(saveBtn);
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me", {
        has_physical_location: true,
        by_arrangement: false,
        offers_delivery: true,
        delivery_nationwide: false,
        delivery_areas: [
          // min_order captured at registration survives the save (the flat
          // path used to wipe it); day "" → null = בתיאום מראש.
          // MEH-1772 chunk 3: delivery_fee rides the same row — null here
          // because neither seeded city states an override (= inherit the
          // business-wide rate).
          { city: "חיפה", delivery_day: "שישי", delivery_days: ["שישי"], min_order: 100, delivery_fee: null },
          { city: "עכו", delivery_day: "שלישי", delivery_days: ["שלישי"], min_order: null, delivery_fee: null },
        ],
        delivery_excluded_cities: [],
        partner_stores: [], // MEH-3977
        sells_at_markets: false, // MEH-4423
        order_lead_days: null, // MEH-4145
        // MEH-1577: every save now carries the cost pair; null = not stated.
        delivery_fee: null,
        free_delivery_above: null,
        delivery_min_order: null,
        delivery_days_min: null,
        delivery_days_max: null,
        delivery_zones: [],
        seen: { delivery_areas: [{ city: "חיפה", delivery_day: "שישי", min_order: 100 }, { city: "עכו", delivery_day: null }], delivery_nationwide: false, has_physical_location: true, offers_delivery: true },
      }),
    );
    await waitFor(() => expect(onSave).toHaveBeenCalled());
  });

  // MEH-1772 chunk 3: the per-city fee override. Two separate failure modes,
  // so two assertions in one round-trip — a stored 0 must LOAD as "0" (not
  // blank) and a typed value must SAVE on the right row.
  //
  // The 0 half is the one that matters. `d.delivery_fee || ""` reads as
  // reasonable defaulting and blanks the field on every reopen, so an owner
  // who set "free delivery to עתלית" sees an empty box, saves, and the row
  // silently reverts to inheriting the business rate. Nothing errors.
  it("MEH-1772: a stored per-city fee of 0 loads as 0, and an edit saves on the right row", async () => {
    api.put.mockResolvedValue({ data: {} });
    const { onSave } = renderCard(DeliveryCard, {
      profile: {
        has_physical_location: true,
        offers_delivery: true,
        delivery_nationwide: false,
        delivery_fee: 35,
        delivery_areas: [
          { city: "עתלית", delivery_day: "שישי", delivery_days: ["שישי"], min_order: null, delivery_fee: 0 },
          { city: "חיפה", delivery_day: "שישי", delivery_days: ["שישי"], min_order: 100, delivery_fee: null },
        ],
      },
    });

    // MEH-3475: the label now also captions each row's fee box (2 rows).
    expect(screen.getAllByText(D.area_fee_label)).toHaveLength(2);
    const atlit = screen.getByTestId("delivery-fee-input-עתלית");
    const haifa = screen.getByTestId("delivery-fee-input-חיפה");
    // 0 survives the load; the un-overridden row stays empty (= inherit).
    expect(atlit.value).toBe("0");
    expect(haifa.value).toBe("");

    fireEvent.change(haifa, { target: { value: "40" } });
    const saveBtn = screen.getByRole("button", { name: D.save_cta });
    expect(saveBtn).not.toBeDisabled(); // a fee change alone is a real edit
    fireEvent.click(saveBtn);

    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        "/producers/me",
        expect.objectContaining({
          delivery_areas: [
            // 0 round-trips as 0, NOT null — "free here" is not "inherit".
            { city: "עתלית", delivery_day: "שישי", delivery_days: ["שישי"], min_order: null, delivery_fee: 0 },
            { city: "חיפה", delivery_day: "שישי", delivery_days: ["שישי"], min_order: 100, delivery_fee: 40 },
          ],
        }),
      ),
    );
    await waitFor(() => expect(onSave).toHaveBeenCalled());
  });

  it("MEH-1644: a legacy free-text day loads as the arranged option, never an unstorable value", () => {
    renderCard(DeliveryCard, {
      profile: {
        has_physical_location: true,
        offers_delivery: true,
        delivery_nationwide: false,
        delivery_areas: [{ city: "חיפה", delivery_day: "ימי שישי" }],
      },
    });
    // The select only offers canonical values — the legacy string maps to "".
    expect(screen.getByTestId("delivery-day-select-חיפה").value).toBe("");
    // Loading alone must not mark the card dirty (expand-only: the stored row
    // is rewritten only when the owner actually saves).
    expect(screen.getByRole("button", { name: D.save_cta })).toBeDisabled();
  });

  it("MEH-4006: «מתי» opens under the place box; «בתיאום מראש» saves by_arrangement", async () => {
    renderCard(DeliveryCard, {
      profile: { has_physical_location: true, offers_delivery: false, delivery_areas: [] },
    });
    const place = screen.getByRole("checkbox", { name: D.place_onsite });
    expect(place).toBeChecked();
    expect(screen.getByRole("radio", { name: D.when_onsite })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: D.day_arranged }));
    expect(screen.getByRole("radio", { name: D.day_arranged })).toHaveAttribute("aria-checked", "true");
    expect(place).toBeChecked();
    // Her own answer — the "how to earn a green tag" hint is not for her.
    expect(screen.queryByTestId("delivery-map-preview-hint")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        "/producers/me",
        expect.objectContaining({ has_physical_location: true, by_arrangement: true }),
      ),
    );
  });

  it("MEH-4006: a saved «by arrangement» loads picked; unticking the place closes «מתי»", () => {
    renderCard(DeliveryCard, {
      profile: { has_physical_location: true, by_arrangement: true, offers_delivery: true, delivery_nationwide: true, delivery_areas: [] },
    });
    expect(screen.getByRole("radio", { name: D.day_arranged })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("checkbox", { name: D.place_onsite }));
    expect(screen.queryByRole("radiogroup", { name: D.place_when })).toBeNull();
  });

  it("MEH-4006: no place → no «מתי»", () => {
    renderCard(DeliveryCard, {
      profile: { has_physical_location: false, offers_delivery: true, delivery_nationwide: true, delivery_areas: [] },
    });
    expect(screen.getByRole("checkbox", { name: D.place_onsite })).not.toBeChecked();
    expect(screen.queryByRole("radiogroup", { name: D.place_when })).toBeNull();
  });

  it("clearing both physical + delivery blocks save with the type-validation hint", () => {
    renderCard(DeliveryCard, {
      profile: { has_physical_location: true, offers_delivery: false },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: D.place_onsite }));
    expect(screen.getByText(D.type_validation)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: D.save_cta })).toBeDisabled();
  });
});

// MEH-1821: defaults-first ordering + declared inheritance. The card's field
// order was the bug — the business-level default rendered AFTER the list of
// per-city exceptions that inherit from it, so it read as a repetition of the
// list rather than as its source. These assertions pin the order and the three
// hint states; none of them touch handleSave, which is what makes the
// "payload unchanged" claim in the fourth test meaningful.
describe("MEH-1821 DeliveryCard defaults-first", () => {
  const withCities = {
    has_physical_location: true,
    offers_delivery: true,
    delivery_nationwide: false,
    delivery_fee: 35,
    free_delivery_above: 250,
    delivery_min_order: null,
    delivery_days_min: null,
    delivery_days_max: null,
    delivery_areas: [
      { city: "חיפה", delivery_fee: null }, // inherits
      { city: "עכו", delivery_fee: 0 }, // free for this city
      { city: "נהריה", delivery_fee: 20 }, // own rate
    ],
  };

  it("(a) renders the business-level default block BEFORE the area list", () => {
    renderCard(DeliveryCard, { profile: withCities });
    const block = screen.getByTestId("delivery-default-block");
    const firstAreaRow = screen.getByTestId("delivery-fee-input-חיפה");
    // Node.DOCUMENT_POSITION_FOLLOWING === 4: the area row follows the block.
    expect(
      block.compareDocumentPosition(firstAreaRow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // ...and the block announces itself as the default the rows inherit.
    expect(screen.getByText(D.default_block_title)).toBeInTheDocument();
    expect(screen.getByText(D.default_block_hint)).toBeInTheDocument();
  });

  // Sapir 23/12: an explanation that only teaches waits behind the «?».
  it("each explanation is closed until its «?» is tapped, and closes again", () => {
    renderCard(DeliveryCard, { profile: withCities });
    for (const [mark, text] of [
      ["delivery-default-help", D.default_block_hint],
      ["delivery-min-order-help", D.business_min_hint],
      ["delivery-days-help", D.delivery_days_hint],
      ["delivery-zones-help", D.zones_hint],
    ]) {
      const line = screen.getByText(shownText(text));
      expect(line, mark).not.toBeVisible();
      fireEvent.click(screen.getByTestId(mark));
      expect(line, mark).toBeVisible();
      expect(screen.getByTestId(mark), mark).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(screen.getByTestId(mark));
      expect(line, mark).not.toBeVisible();
    }
  });

  it("(b) a null area fee shows the inherited business-level value", () => {
    renderCard(DeliveryCard, { profile: withCities });
    expect(screen.getByTestId("delivery-fee-hint-חיפה")).toHaveTextContent(
      D.area_fee_inherits.replace("{fee}", "35").replace(/\u00A0/g, " "), // matcher text is not normalized, the DOM is
    );
  });

  it("(c) an area fee of 0 shows free-delivery, never the inheritance hint", () => {
    renderCard(DeliveryCard, { profile: withCities });
    const hint = screen.getByTestId("delivery-fee-hint-עכו");
    expect(hint).toHaveTextContent(D.area_fee_free);
    // The discriminating half: 0 must not be swept into the inherit branch by
    // a truthiness read. A row with its own positive rate declares nothing.
    expect(hint).not.toHaveTextContent("35");
    expect(screen.queryByTestId("delivery-fee-hint-נהריה")).not.toBeInTheDocument();
  });

  it("(d) no inheritance hint at all when the business-level fee is unstated", () => {
    renderCard(DeliveryCard, {
      profile: { ...withCities, delivery_fee: null },
    });
    expect(screen.queryByTestId("delivery-fee-hint-חיפה")).not.toBeInTheDocument();
    // The 0-row still declares itself — it does not depend on the default.
    expect(screen.getByTestId("delivery-fee-hint-עכו")).toHaveTextContent(D.area_fee_free);
  });

  // Both of the following were found by the adversarial pass on this PR, not
  // by the ticket — the ticket's matrix stopped at the per-area fee and never
  // crossed it with the nationwide branch or with a business-level 0.
  it("(f) nationwide mode gets its own copy — it has no area list to point at", () => {
    renderCard(DeliveryCard, {
      profile: { ...withCities, delivery_nationwide: true, delivery_areas: [] },
    });
    // The block still renders (the fee applies country-wide)...
    expect(screen.getByTestId("delivery-default-block")).toBeInTheDocument();
    // ...but must not promise an override list that this branch never renders.
    expect(screen.getByText(D.default_block_hint_nationwide)).toBeInTheDocument();
    expect(screen.queryByText(D.default_block_hint)).not.toBeInTheDocument();
    expect(screen.queryByText(D.delivery_cities_label)).not.toBeInTheDocument();
  });

  it("(g) a business-level fee of 0 is inherited as free delivery, not as '0 ₪'", () => {
    renderCard(DeliveryCard, { profile: { ...withCities, delivery_fee: 0 } });
    const hint = screen.getByTestId("delivery-fee-hint-חיפה");
    expect(hint).toHaveTextContent(D.area_fee_inherits_free);
    // The same value must not render two ways in one list: an inherited 0 and
    // a row's own 0 both mean free delivery.
    expect(hint).not.toHaveTextContent("0 ₪");
  });

  it("(e) the PUT payload is unchanged by the reorder", async () => {
    renderCard(DeliveryCard, { profile: withCities });
    await ordersRead();
    fireEvent.change(screen.getByLabelText(D.fee_label), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/producers/me", {
        has_physical_location: true,
        by_arrangement: false,
        offers_delivery: true,
        delivery_nationwide: false,
        // min_order rides every row (cards.jsx:1745) — registration captures it
        // and the structured save must not wipe it. Spelled out here so the
        // "payload unchanged" claim covers the whole row, not just the fee.
        delivery_areas: [
          { city: "חיפה", delivery_day: null, delivery_days: [], min_order: null, delivery_fee: null },
          { city: "עכו", delivery_day: null, delivery_days: [], min_order: null, delivery_fee: 0 },
          { city: "נהריה", delivery_day: null, delivery_days: [], min_order: null, delivery_fee: 20 },
        ],
        delivery_excluded_cities: [],
        partner_stores: [], // MEH-3977
        sells_at_markets: false, // MEH-4423
        order_lead_days: null, // MEH-4145
        delivery_fee: 40,
        free_delivery_above: 250,
        delivery_min_order: null,
        delivery_days_min: null,
        delivery_days_max: null,
        delivery_zones: [],
        seen: { delivery_areas: [{ city: "חיפה", delivery_fee: null }, { city: "עכו", delivery_fee: 0 }, { city: "נהריה", delivery_fee: 20 }], delivery_days_max: null, delivery_days_min: null, delivery_fee: 35, delivery_min_order: null, delivery_nationwide: false, free_delivery_above: 250, has_physical_location: true, offers_delivery: true },
      }),
    );
  });
});

describe("Edit-tab DeliveryCard — days ahead to order (MEH-4145)", () => {
  // by_arrangement only: no delivery at all, the case the field was missing for.
  const byArrangement = {
    has_physical_location: true,
    by_arrangement: true,
    offers_delivery: false,
    delivery_nationwide: false,
    delivery_areas: [],
  };
  const field = () => screen.getByRole("combobox", { name: D.order_lead_label });
  const saved = () => api.put.mock.calls.at(-1)[1].order_lead_days;

  it("a business with no delivery states 3 days and saves them", async () => {
    renderCard(DeliveryCard, { profile: byArrangement });
    expect(field()).toHaveValue("");
    await ordersRead();
    fireEvent.change(field(), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(saved()).toBe(3);
  });

  it("clearing it back to «לא מציינים» saves null", async () => {
    renderCard(DeliveryCard, { profile: { ...byArrangement, order_lead_days: 3 } });
    expect(field()).toHaveValue("3");
    await ordersRead();
    fireEvent.change(field(), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(saved()).toBeNull();
  });

  it("a stored number outside the usual steps is still shown and does not mark the card dirty", () => {
    renderCard(DeliveryCard, { profile: { ...byArrangement, order_lead_days: 9 } });
    expect(field()).toHaveValue("9");
    expect(screen.getByRole("button", { name: D.save_cta })).toBeDisabled();
  });
});
