import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { pickDate } from "./helpers/pick-date";

// MEH-2453 (MEH-2435 chunk 5) — "מתי ואיך מקבלים" is required on the create
// form. MEH-2651 split it into two boxes, pickup and delivery; at least one is
// required, and a filled one needs real words. A participant from another city reads it before she joins; without it
// she cannot tell whether the product reaches her. The server refuses a blank
// note too (GroupBuyCreate._require_fulfillment_note); this is the client half,
// so the owner sees the reason next to the field instead of a raw 422.

vi.mock("next-intl", () => ({
  useTranslations: (ns) => {
    const t = (key) => `${ns}.${key}`;
    t.rich = (key) => `${ns}.${key}`;
    t.raw = (key) => `${ns}.${key}`;
    return t;
  },
  useLocale: () => "he",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));
const stableUser = { id: "u1", role: "producer" };
vi.mock("@/lib/auth-context", () => {
  const useAuth = () => ({ user: stableUser, loading: false });
  return { useAuth, useOptionalAuth: useAuth };
});
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const post = vi.fn();
// MEH-3438: the products the «מילוי ממוצר קיים» picker reads; empty by default.
const productsData = vi.hoisted(() => ({ list: [] }));
vi.mock("@/lib/api", () => ({
  default: {
    get: (url) =>
      Promise.resolve({
        data:
          url === "/producers/me/dashboard"
            ? { producer: { id: "p1", city: "חדרה", status: "approved" } }
            : url === "/producers/me/products"
              ? productsData.list
              : [],
      }),
    post: (...a) => post(...a),
    patch: vi.fn(),
  },
}));

import ProducerGroupBuysPage from "@/app/[locale]/producer/dashboard/group-buys/page";
import { setTime } from "./helpers/time-of-day";

const F = "group_buys.dashboard.form";

async function openForm() {
  render(<ProducerGroupBuysPage />);
  fireEvent.click(await screen.findByRole("button", { name: "group_buys.dashboard.empty_cta" }));
  const pickup = screen.getByLabelText(`${F}.pickup_label`);
  const delivery = screen.getByLabelText(`${F}.delivery_label`);
  // The submit handler builds an ISO deadline, so the date must be a real one.
  // MEH-3955: a date field and 24-hour selects, not one datetime-local.
  const deadline = screen.getByTestId("gb-deadline");
  pickDate(deadline.querySelector('button[data-value]'), "2099-01-01");
  setTime(deadline.querySelector("[data-time-value]"), "12:00");
  return { pickup, delivery, form: pickup.closest("form") };
}

beforeEach(() => {
  productsData.list = [];
  post.mockReset();
  post.mockResolvedValue({ data: { id: "new" } });
});

describe("the regular price on the create form", () => {
  it("says which price it is, tied to the field (MEH-4467)", async () => {
    await openForm();
    expect(screen.getByLabelText(new RegExp(`${F}.price_regular_label`))).toHaveAccessibleDescription(expect.stringContaining(`${F}.price_regular_helper`));
  });
});

describe("pickup and delivery on the create form", () => {
  it("shows two boxes under one marked group, with the helper tied to both", async () => {
    const { pickup, delivery } = await openForm();
    const group = screen.getByTestId("gb-fulfillment-fields");
    expect(group.tagName).toBe("FIELDSET");
    expect(group.querySelector("legend").textContent).toContain(`${F}.fulfillment_legend`);
    expect(group.querySelector("legend").textContent).toContain("*");
    const helper = screen.getByText(`${F}.fulfillment_helper`);
    for (const box of [pickup, delivery]) {
      // Either may be blank on its own — the pair is what is required.
      expect(box).not.toBeRequired();
      // Same cap as the server (GroupBuyCreate max_length=1000), counted in
      // code points as Pydantic counts them, so no HTML maxlength (MEH-4443).
      expect(box).not.toHaveAttribute("maxLength");
      fireEvent.input(box, { target: { value: "🍎".repeat(1000) + "א" } });
      expect(Array.from(box.value)).toHaveLength(1000);
      expect(box.getAttribute("aria-describedby")).toContain(helper.id);
    }
    expect(pickup).toHaveAttribute("placeholder", `${F}.pickup_placeholder`);
    expect(delivery).toHaveAttribute("placeholder", `${F}.delivery_placeholder`);
  });

  it("shows no error before a submit", async () => {
    const { pickup, delivery } = await openForm();
    expect(screen.queryByText(`${F}.fulfillment_required`)).toBeNull();
    expect(pickup).not.toHaveAttribute("aria-invalid");
    expect(delivery).not.toHaveAttribute("aria-invalid");
  });

  for (const [label, value] of [
    ["empty", ""],
    ["spaces", "   "],
    ["newlines", " \n \n"],
  ]) {
    it(`both boxes ${label}: nothing is sent, both are marked, focus goes to pickup`, async () => {
      const { pickup, delivery, form } = await openForm();
      fireEvent.change(pickup, { target: { value } });
      fireEvent.change(delivery, { target: { value } });
      fireEvent.submit(form);
      const err = await screen.findByText(`${F}.fulfillment_required`);
      expect(post).not.toHaveBeenCalled();
      for (const box of [pickup, delivery]) {
        expect(box).toHaveAttribute("aria-invalid", "true");
        expect(box.getAttribute("aria-describedby")).toContain(err.id);
      }
      expect(pickup).toHaveFocus();
    });
  }

  // Not blank, still no answer: the server's 3-letter floor (MEH-555).
  for (const [label, value] of [
    ["punctuation", ". - ?"],
    ["two-letter", "כן"],
  ]) {
    it(`a ${label} delivery next to a real pickup marks only delivery`, async () => {
      const { pickup, delivery, form } = await openForm();
      fireEvent.change(pickup, { target: { value: "מהמשק ביום שישי" } });
      fireEvent.change(delivery, { target: { value } });
      fireEvent.submit(form);
      await screen.findByText(`${F}.fulfillment_required`);
      expect(post).not.toHaveBeenCalled();
      expect(delivery).toHaveAttribute("aria-invalid", "true");
      expect(pickup).not.toHaveAttribute("aria-invalid");
      expect(delivery).toHaveFocus();
    });

    it(`a ${label} pickup alone does not send`, async () => {
      const { pickup, form } = await openForm();
      fireEvent.change(pickup, { target: { value } });
      fireEvent.submit(form);
      await screen.findByText(`${F}.fulfillment_required`);
      expect(post).not.toHaveBeenCalled();
      expect(pickup).toHaveAttribute("aria-invalid", "true");
    });
  }

  it("typing clears the error", async () => {
    const { pickup, delivery, form } = await openForm();
    fireEvent.submit(form);
    await screen.findByText(`${F}.fulfillment_required`);
    fireEvent.change(delivery, { target: { value: "א" } });
    expect(screen.queryByText(`${F}.fulfillment_required`)).toBeNull();
    expect(pickup).not.toHaveAttribute("aria-invalid");
    expect(delivery).not.toHaveAttribute("aria-invalid");
  });

  for (const [label, p, d, want] of [
    ["pickup only", "  מהמשק ביום שישי \n", "", { pickup_note: "מהמשק ביום שישי", delivery_note: null }],
    ["delivery only", "", " לזכרון יעקב ביום ראשון ", { pickup_note: null, delivery_note: "לזכרון יעקב ביום ראשון" }],
    ["both", "מהמשק", "לחדרה ולפרדס חנה", { pickup_note: "מהמשק", delivery_note: "לחדרה ולפרדס חנה" }],
  ]) {
    it(`${label}: sent trimmed, the blank one as null, no fulfillment_note`, async () => {
      const { pickup, delivery, form } = await openForm();
      fireEvent.change(pickup, { target: { value: p } });
      fireEvent.change(delivery, { target: { value: d } });
      fireEvent.submit(form);
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      const [url, body] = post.mock.calls[0];
      expect(url).toBe("/group-buys");
      expect(body.pickup_note).toBe(want.pickup_note);
      expect(body.delivery_note).toBe(want.delivery_note);
      expect(body).not.toHaveProperty("fulfillment_note");
    });
  }
});

// MEH-3219 B13: the deadline field says «לפי שעון ישראל», so 12:00 typed in
// January is 10:00 UTC whatever zone the device (or this runner) is in. The old
// `new Date(value).toISOString()` read it in the device zone.
describe("deadline is read in Israel time", () => {
  it("2099-01-01 12:00 Israel → 10:00 UTC", async () => {
    const { pickup, form } = await openForm();
    fireEvent.change(pickup, { target: { value: "מהמשק" } });
    fireEvent.submit(form);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1].deadline).toBe("2099-01-01T10:00:00.000Z");
  });
});

// MEH-4446: the quantity discount reaches the request as a pair, or not at all.
describe("quantity discount in the create request", () => {
  it("closed: both halves sent as null", async () => {
    const { pickup, form } = await openForm();
    fireEvent.change(pickup, { target: { value: "מהמשק" } });
    fireEvent.submit(form);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ bulk_min_units: null, bulk_price_per_unit: null });
  });

  it("filled: both halves sent as numbers", async () => {
    const { pickup, form } = await openForm();
    fireEvent.change(pickup, { target: { value: "מהמשק" } });
    fireEvent.click(screen.getByTestId("gb-bulk-open"));
    fireEvent.change(screen.getByTestId("gb-bulk-units"), { target: { value: "10" } });
    fireEvent.change(screen.getByTestId("gb-bulk-price"), { target: { value: "42" } });
    fireEvent.submit(form);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ bulk_min_units: 10, bulk_price_per_unit: 42 });
  });
});

// MEH-3438: a product she already has fills the name and the regular price.
describe("fill from an existing product", () => {
  it("0 products: no picker on the form", async () => {
    await openForm();
    expect(screen.queryByTestId("group-buy-product-picker")).toBeNull();
  });

  it("a pick fills name + regular price, and both stay editable", async () => {
    productsData.list = [{ id: "p9", name: "גבינת עיזים", price_min: "38.50" }];
    await openForm();
    fireEvent.change(await screen.findByTestId("group-buy-product-picker"), { target: { value: "p9" } });
    const name = screen.getByLabelText(new RegExp(`${F}.product_name_label`));
    const regular = screen.getByLabelText(new RegExp(`${F}.price_regular_label`));
    expect(name).toHaveValue("גבינת עיזים");
    expect(regular).toHaveValue(38.5);
    fireEvent.change(name, { target: { value: "גבינת עיזים קטנה" } });
    expect(name).toHaveValue("גבינת עיזים קטנה");
  });
});

// MEH-3610: the create form carries the allergens and the pickup branch.
describe("allergens on create", () => {
  it("nothing ticked: allergens null (not declared), no branch", async () => {
    const { pickup, form } = await openForm();
    fireEvent.change(pickup, { target: { value: "מהמשק" } });
    fireEvent.submit(form);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1].allergens).toBeNull();
    expect(post.mock.calls[0][1].pickup_location_id).toBeNull();
  });

  it("two ticked: sent in the canonical order", async () => {
    const { pickup, form } = await openForm();
    fireEvent.change(pickup, { target: { value: "מהמשק" } });
    fireEvent.click(screen.getByTestId("gb-new-allergen-sesame"));
    fireEvent.click(screen.getByTestId("gb-new-allergen-gluten"));
    fireEvent.submit(form);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1].allergens).toEqual(["gluten", "sesame"]);
  });
});

// MEH-4467 — a cap below the goal: the group could only fail at its deadline.
describe("a cap below the goal on the create form", () => {
  it.each(["group-buy-max-participants", "group-buy-max-units"])("%s: says so by the field and sends nothing", async (id) => {
    const { pickup, form } = await openForm();
    fireEvent.change(pickup, { target: { value: "איסוף ביום שישי" } });
    const goal = within(form).getByPlaceholderText(/min_placeholder$/);
    const cap = document.getElementById(id);
    fireEvent.change(goal, { target: { value: "10" } });
    fireEvent.change(cap, { target: { value: "9" } });
    fireEvent.submit(form);
    expect(cap).toHaveFocus();
    expect(cap).toHaveAccessibleDescription(expect.stringContaining("error_min_above_max"));
    expect(post).not.toHaveBeenCalled();
    // The goal itself is allowed.
    fireEvent.change(cap, { target: { value: "10" } });
    fireEvent.submit(form);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  });
});
