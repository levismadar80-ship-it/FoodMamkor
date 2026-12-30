import { describe, it, expect, vi } from "vitest";
import { cleanup, render, screen, within, fireEvent, waitFor } from "@testing-library/react";

// MEH-3659: the card has two modes. Draft = the submit-gate checklist (only
// what blocks «שליחה לבדיקה»). Anything else = «לשפר את החנות» (the full
// step list, recommended items included). Both: «N מתוך M», one open row.

vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars = {}) => {
    const flat = {
      green_headline: "החנות שלכם מלאה",
      improve_headline: "לשפר את החנות שלכם",
      draft_ready: "הכול מוכן",
      draft_headline: "עוד {count} צעדים לשליחה לבדיקה",
      counter: "{done} מתוך {total}",
      open_cta: "להשלמה",
      license_note: "בלי מספר רישיון העמוד יעלה בלי התג ״מאומת״",
      checklist_aria: "התקדמות השלמת החנות שלכם",
      checklist_done: "הושלם",
      checklist_todo: "עדיין חסר",
      "steps.image": "תמונות",
      "steps.location": "קטגוריות ומיקום",
      "steps.contact": "פרטי קשר",
      "steps.phone_verified": "אימות וואטסאפ",
      "steps.hours": "שעות פתיחה",
      "steps.owner_photo": "תמונה שלך",
      "draft_steps.details": "פרטי העסק",
      "draft_steps.image": "תמונה של העסק או המוצרים",
      email_resend: "שלחו לי שוב",
      // dashboard.producer.draft.missing (shared with the banner, MEH-3657)
      product: "מוצר ראשון או סדנה",
      phone_verified: "אימות מספר הוואטסאפ",
      location: "מיקום או אזורי משלוח",
      email_verified: "אישור כתובת האימייל",
      // auth.verify (the site's own resend wording, MEH-3657)
      sent: "✓ נשלח",
    };
    const raw = flat[key] ?? key;
    return raw.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
  },
}));

const post = vi.fn();
const put = vi.fn();
vi.mock("@/lib/api", () => ({ default: { post: (...a) => post(...a), put: (...a) => put(...a) } }));

vi.mock("@/components/PhoneVerifyCard", () => ({
  default: ({ onVerified, secondary = false }) => (
    <button type="button" data-testid="phone-verify-card" data-secondary={String(secondary)} onClick={onVerified}>
      otp
    </button>
  ),
}));

import ProfileCompletenessCard from "@/components/ProfileCompletenessCard";

const base = {
  city: "תל אביב",
  lat: 32.07,
  lng: 34.78,
  locations: [{ kind: "branch", is_primary: true, lat: 32.07, lng: 34.78, precision: "exact" }],
  phone: "0500000000",
  categories: ["dairy"],
  images: ["img1"],
  has_physical_location: true,
  short_description: "גבינות עיזים מהחווה",
  opening_hours: "א׳-ה׳ 9:00-17:00",
  phone_verified: true,
  owner_photo_url: "https://res.cloudinary.com/x/owner.jpg",
  products: [{ id: "p1" }],
  owner_email_verified: true,
  status: "approved",
};
const draft = { ...base, status: "draft" };

const EDIT = "/producer/dashboard/edit";
const list = () => screen.getByRole("list", { name: "התקדמות השלמת החנות שלכם" });
const counter = () => screen.getByTestId("completeness-counter").textContent;
const openRows = () => screen.queryAllByTestId(/^completeness-open-(?!cta)/);

describe("ProfileCompletenessCard — improve mode (after submission)", () => {
  it("renders nothing when producer is null", () => {
    const { container } = render(<ProfileCompletenessCard producer={null} />);
    expect(container.firstChild).toBeNull();
  });

  it("all steps done → collapses to «החנות מלאה», no list, no counter", () => {
    render(<ProfileCompletenessCard producer={base} />);
    expect(screen.getByText("החנות שלכם מלאה")).toBeInTheDocument();
    expect(screen.queryByTestId("completeness-list")).toBeNull();
    expect(screen.queryByTestId("completeness-counter")).toBeNull();
  });

  it("one missing (photo) → «לשפר את החנות», 6 מתוך 7, the photo row is the open one", () => {
    render(<ProfileCompletenessCard producer={{ ...base, images: [] }} />);
    expect(screen.getByText("לשפר את החנות שלכם")).toBeInTheDocument();
    expect(counter()).toBe("6 מתוך 7");
    expect(openRows().map((r) => r.dataset.testid)).toEqual(["completeness-open-image"]);
    expect(screen.getByTestId("completeness-open-cta-image").getAttribute("href")).toBe(
      `${EDIT}#profile-images`,
    );
  });

  it("many missing → exactly ONE open row (the first), the rest are plain rows", () => {
    render(
      <ProfileCompletenessCard
        producer={{ ...base, images: [], opening_hours: "", owner_photo_url: null }}
      />,
    );
    expect(counter()).toBe("4 מתוך 7");
    expect(openRows()).toHaveLength(1);
    expect(screen.getByTestId("completeness-open-image")).toBeInTheDocument();
    expect(screen.getByTestId("completeness-row-hours").dataset.done).toBe("false");
    expect(screen.getByTestId("completeness-row-owner_photo").dataset.done).toBe("false");
  });

  // MEH-3745: on a phone there is no hover, so a link row carries a caret.
  // A row that is not a link (phone_verified, done) carries none.
  it("a link row has a caret; a row that is not a link has none", () => {
    render(<ProfileCompletenessCard producer={{ ...base, images: [], opening_hours: "" }} />);
    const hours = screen.getByTestId("completeness-row-hours");
    expect(hours.querySelector("a [data-testid='row-caret']")).not.toBeNull();
    // An undone link row is in the link colour; a done one stays plain, caret grey.
    expect(hours.querySelector("a > span:not([data-testid])")?.className ?? "").toMatch(/\btext-primary\b/);
    const image = screen.getByTestId("completeness-row-location");
    expect(image.querySelector("[data-testid='row-caret']")?.getAttribute("class")).toMatch(/\btext-fg-muted\b/);
    cleanup();
    // Draft mode: a done phone row is plain text (its OTP card opens in place).
    render(<ProfileCompletenessCard producer={{ ...draft, images: [] }} />);
    const phone = screen.getByTestId("completeness-row-phone_verified");
    expect(phone.querySelector("a")).toBeNull();
    expect(phone.querySelector("[data-testid='row-caret']")).toBeNull();
  });

  it("step order is stable: image, location, products, contact, WhatsApp, hours, owner photo", () => {
    render(<ProfileCompletenessCard producer={{ ...base, images: [] }} />);
    const keys = within(list())
      .getAllByRole("listitem")
      .map((li) => li.dataset.testid.replace(/^completeness-(open|row)-/, ""));
    expect(keys).toEqual(["image", "location", "products", "contact", "phone_verified", "hours", "owner_photo"]);
  });

  it("no chips and no «השלב הבא» box any more", () => {
    render(<ProfileCompletenessCard producer={{ ...base, images: [] }} />);
    expect(screen.queryByTestId(/^completeness-chip-/)).toBeNull();
    expect(screen.queryByTestId("completeness-next-step")).toBeNull();
  });

  it("products signal: array length first, products_count scalar as fallback", () => {
    const { rerender } = render(<ProfileCompletenessCard producer={{ ...base, products: [] }} />);
    expect(screen.getByTestId("completeness-open-products")).toBeInTheDocument();
    const { products: _p, ...noArray } = base;
    rerender(<ProfileCompletenessCard producer={{ ...noArray, products_count: 2 }} />);
    expect(screen.getByText("החנות שלכם מלאה")).toBeInTheDocument();
  });

  it("delivery-only: areas set → location done; no areas → location open", () => {
    const deliveryOnly = {
      ...base, has_physical_location: false, offers_delivery: true,
      lat: null, lng: null, locations: [],
    };
    const { rerender } = render(
      <ProfileCompletenessCard producer={{ ...deliveryOnly, delivery_areas: [{ city: "חיפה" }] }} />,
    );
    expect(screen.getByText("החנות שלכם מלאה")).toBeInTheDocument();
    rerender(<ProfileCompletenessCard producer={{ ...deliveryOnly, delivery_areas: [] }} />);
    expect(screen.getByTestId("completeness-open-location")).toBeInTheDocument();
  });

  it("whitespace-only hours count as missing (same trim as the heuristic)", () => {
    render(<ProfileCompletenessCard producer={{ ...base, opening_hours: "   " }} />);
    expect(screen.getByTestId("completeness-open-hours")).toBeInTheDocument();
  });

  // MEH-3790: hours have one card again («שעות»), so the step links to it.
  it("missing hours → the step opens the «שעות» card", () => {
    render(<ProfileCompletenessCard producer={{ ...base, opening_hours: "" }} />);
    expect(screen.getByTestId("completeness-open-cta-hours").getAttribute("href")).toBe(`${EDIT}#hours`);
  });

  it.each([["null", null], ["empty", ""], ["whitespace", "   "]])(
    "owner_photo_url %s → owner-photo row open, links to the owner-story card",
    (_l, value) => {
      render(<ProfileCompletenessCard producer={{ ...base, owner_photo_url: value }} />);
      expect(screen.getByTestId("completeness-open-cta-owner_photo").getAttribute("href")).toBe(
        `${EDIT}#owner-story`,
      );
    },
  );

  it("contact ✓ and WhatsApp ✗ can hold at the same time (the MEH-2100 split)", () => {
    render(<ProfileCompletenessCard producer={{ ...base, phone_verified: false }} />);
    expect(screen.getByTestId("completeness-row-contact").dataset.done).toBe("true");
    expect(screen.getByTestId("completeness-open-cta-phone_verified").getAttribute("href")).toBe("#phone-verify");
    // the anchor must reach the dashboard's reverify card, not this row itself
    expect(screen.getByTestId("completeness-open-phone_verified").id).toBe("");
  });
});

describe("ProfileCompletenessCard — draft mode (MEH-3659: only what blocks submission)", () => {
  it("every step has a sign: a full tick when done, an empty circle when not, open rows too", () => {
    render(<ProfileCompletenessCard producer={{ ...base, status: "draft", image_url: null, images: [], phone_verified: false }} />);
    const list = within(screen.getByTestId("completeness-list"));
    const steps = list.getAllByRole("listitem").length;
    const left = list.getAllByTestId("step-left").length;
    expect(left).toBeGreaterThan(0);
    expect(list.getAllByTestId("step-done").length + left).toBe(steps);
    expect(within(list.getByTestId("completeness-open-phone_verified")).getByTestId("step-left")).toBeTruthy();
  });

  it("nothing missing → «הכול מוכן», 4 מתוך 4, footer (the submit button) shown, no open row", () => {
    render(<ProfileCompletenessCard producer={draft} footer={<button type="button">send</button>} />);
    expect(screen.getByText("הכול מוכן")).toBeInTheDocument();
    expect(counter()).toBe("4 מתוך 4");
    expect(openRows()).toHaveLength(0);
    expect(screen.getByTestId("completeness-footer")).toBeInTheDocument();
  });

  it("recommended items never appear in draft — hours / owner photo / contact are not rows", () => {
    render(
      <ProfileCompletenessCard
        producer={{ ...draft, by_arrangement: true, opening_hours: "", owner_photo_url: null, phone: null, short_description: "" }}
      />,
    );
    expect(screen.getByText("הכול מוכן")).toBeInTheDocument();
    const keys = within(list()).getAllByRole("listitem").map((li) => li.dataset.testid);
    expect(keys).toEqual([
      "completeness-row-details",
      "completeness-row-image",
      "completeness-row-product",
      "completeness-row-phone_verified",
    ]);
  });

  it("one missing (product) → headline counts 1, the product row is open, footer hidden", () => {
    render(
      <ProfileCompletenessCard producer={{ ...draft, products: [] }} footer={<button type="button">send</button>} />,
    );
    expect(screen.getByText("עוד 1 צעדים לשליחה לבדיקה")).toBeInTheDocument();
    expect(counter()).toBe("3 מתוך 4");
    expect(screen.getByTestId("completeness-open-cta-product").getAttribute("href")).toBe(`${EDIT}#profile-products`);
    expect(screen.queryByTestId("completeness-footer")).toBeNull();
  });

  // MEH-3886: the photo is the next step, and the WhatsApp row is open too, so
  // the code button is never hidden behind other steps (Farmerim, 26/11).
  it("many missing (fresh signup: no photo, no product, phone not verified) → the photo row and the WhatsApp row are open", () => {
    render(<ProfileCompletenessCard producer={{ ...draft, images: [], products: [], phone_verified: false }} />);
    expect(counter()).toBe("1 מתוך 4");
    expect(openRows().map((r) => r.dataset.testid)).toEqual([
      "completeness-open-image",
      "completeness-open-phone_verified",
    ]);
    expect(screen.getByTestId("completeness-row-details").dataset.done).toBe("true");
    expect(screen.getByTestId("completeness-row-product").dataset.done).toBe("false");
    const phone = screen.getByTestId("completeness-open-phone_verified");
    expect(phone.id).toBe("phone-verify");
    expect(within(phone).getByTestId("phone-verify-card")).toBeInTheDocument();
  });

  it("product missing, phone verified → only the product row is open, no OTP card", () => {
    render(<ProfileCompletenessCard producer={{ ...draft, products: [], phone_verified: true }} />);
    expect(openRows().map((r) => r.dataset.testid)).toEqual(["completeness-open-product"]);
    expect(screen.getByTestId("completeness-row-phone_verified").dataset.done).toBe("true");
    expect(screen.queryByTestId("phone-verify-card")).toBeNull();
  });

  it("WhatsApp is the open row → the OTP card opens inside it, under #phone-verify; verifying calls back", () => {
    const onPhoneVerified = vi.fn();
    render(
      <ProfileCompletenessCard producer={{ ...draft, phone_verified: false }} onPhoneVerified={onPhoneVerified} />,
    );
    const row = screen.getByTestId("completeness-open-phone_verified");
    expect(row.id).toBe("phone-verify");
    fireEvent.click(within(row).getByTestId("phone-verify-card"));
    expect(onPhoneVerified).toHaveBeenCalledTimes(1);
  });

  it("category missing → «פרטי העסק» opens on the categories card; location missing → on locations", () => {
    const { rerender } = render(<ProfileCompletenessCard producer={{ ...draft, categories: [] }} />);
    expect(screen.getByTestId("completeness-open-cta-details").getAttribute("href")).toBe(`${EDIT}#profile-categories`);
    rerender(<ProfileCompletenessCard producer={{ ...draft, locations: [], lat: null, lng: null }} />);
    expect(screen.getByTestId("completeness-open-cta-details").getAttribute("href")).toBe(`${EDIT}#locations`);
  });

  // MEH-3697: signup sends no delivery cities (MEH-2640), so a delivery-only
  // business reaches the dashboard with the location missing. The row must say
  // so, not «פרטי העסק», which she has just filled in.
  it("only the location missing (a delivery-only signup) → the row reads «מיקום או אזורי משלוח», not «פרטי העסק»", () => {
    render(<ProfileCompletenessCard producer={{ ...draft, locations: [], lat: null, lng: null }} />);
    const row = screen.getByTestId("completeness-open-details");
    expect(row).toHaveTextContent("מיקום או אזורי משלוח");
    expect(row).not.toHaveTextContent("פרטי העסק");
  });

  it("category missing (with or without location) → the row keeps «פרטי העסק»", () => {
    const { rerender } = render(<ProfileCompletenessCard producer={{ ...draft, categories: [] }} />);
    expect(screen.getByTestId("completeness-open-details")).toHaveTextContent("פרטי העסק");
    rerender(<ProfileCompletenessCard producer={{ ...draft, categories: [], locations: [], lat: null, lng: null }} />);
    expect(screen.getByTestId("completeness-open-details")).toHaveTextContent("פרטי העסק");
  });

  it("email not confirmed (MEH-3660) → a 5th row, last and open, with a resend button", async () => {
    post.mockResolvedValue({});
    render(<ProfileCompletenessCard producer={{ ...draft, owner_email_verified: false }} />);
    expect(counter()).toBe("4 מתוך 5");
    const keys = within(list()).getAllByRole("listitem").map((li) => li.dataset.testid);
    expect(keys.at(-1)).toBe("completeness-open-email_verified");
    fireEvent.click(screen.getByTestId("completeness-email-resend"));
    expect(post).toHaveBeenCalledWith("/auth/resend-verify");
    expect(await screen.findByTestId("completeness-email-sent")).toHaveTextContent("✓ נשלח");
  });

  it("a failed resend shows why and keeps the button, so a second try sends again", async () => {
    post.mockReset();
    post.mockRejectedValueOnce({ response: { status: 500 } }).mockResolvedValueOnce({});
    render(<ProfileCompletenessCard producer={{ ...draft, owner_email_verified: false }} />);
    fireEvent.click(screen.getByTestId("completeness-email-resend"));
    expect(await screen.findByTestId("completeness-email-error")).toBeInTheDocument();
    const again = await screen.findByTestId("completeness-email-resend");
    await waitFor(() => expect(again).not.toBeDisabled());
    fireEvent.click(again);
    expect(await screen.findByTestId("completeness-email-sent")).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("email row with other rows missing → open too: right after sign-up it is where the email is sent again", () => {
    render(<ProfileCompletenessCard producer={{ ...draft, images: [], owner_email_verified: false }} />);
    expect(counter()).toBe("3 מתוך 5");
    expect(openRows().map((r) => r.dataset.testid)).toEqual(["completeness-open-image", "completeness-open-email_verified"]);
    expect(screen.getByTestId("completeness-email-resend")).toBeInTheDocument();
  });

  it("email confirmed (or Google signup) → no email row at all", () => {
    render(<ProfileCompletenessCard producer={draft} />);
    expect(screen.queryByTestId(/email_verified/)).toBeNull();
  });

  it("licence-required category without a number → a licence note linking to #license; with a number → none", () => {
    const cats = [{ id: 7, name: "מאפים", requires_license: true }];
    const { rerender } = render(<ProfileCompletenessCard producer={{ ...draft, categories: cats }} />);
    expect(screen.getByTestId("completeness-license-note").getAttribute("href")).toBe(`${EDIT}#license`);
    rerender(
      <ProfileCompletenessCard producer={{ ...draft, categories: cats, producer_license_number: "12345" }} />,
    );
    expect(screen.queryByTestId("completeness-license-note")).toBeNull();
  });
});


// MEH-4463: a recommended row that is not true of every business (hours,
// owner photo) can be marked «לא רלוונטי לעסק שלנו»; it leaves the list and
// the count. A required row never offers it.
const dismissRow = (/** @type {string} */ key) => {
  fireEvent.click(within(screen.getByTestId(`completeness-dismiss-${key}`)).getByRole("button"));
  fireEvent.click(screen.getByRole("menuitem", { name: "not_relevant" }));
};

describe("ProfileCompletenessCard — one filled button on a draft (visual review on #8046, 27/12)", () => {
  it("an earlier step and an unverified phone: the step holds the filled button, the WhatsApp code is secondary and still there", () => {
    render(<ProfileCompletenessCard producer={{ ...draft, images: [], phone_verified: false }} />);
    expect(screen.getByTestId("completeness-open-image").dataset.first).toBe("true");
    expect(screen.getByTestId("completeness-open-phone_verified").dataset.first).toBe("false");
    expect(screen.getByTestId("phone-verify-card").dataset.secondary).toBe("true");
    expect(screen.getByTestId("completeness-open-cta-image")).toBeInTheDocument();
  });

  it("only the phone left: its code button is the filled one", () => {
    render(<ProfileCompletenessCard producer={{ ...draft, phone_verified: false }} />);
    expect(screen.getByTestId("completeness-open-phone_verified").dataset.first).toBe("true");
    expect(screen.getByTestId("phone-verify-card").dataset.secondary).toBe("false");
  });

  it("the assistant line sits inside the card while steps are left, and not once it is ready", () => {
    const line = <p data-testid="assistant-line">line</p>;
    const { unmount } = render(<ProfileCompletenessCard producer={{ ...draft, images: [] }} assistant={line} />);
    expect(within(screen.getByTestId("profile-completeness-card")).getByTestId("assistant-line")).toBeInTheDocument();
    unmount();
    render(<ProfileCompletenessCard producer={draft} assistant={line} />);
    expect(screen.queryByTestId("assistant-line")).toBeNull();
  });
});

describe("ProfileCompletenessCard — not relevant", () => {
  it("hours: the button saves on the server, the row leaves the count, «ביטול» is offered", async () => {
    put.mockReset();
    put.mockResolvedValueOnce({ data: { dismissed_hints: ["checklist:hours"], customer_questions_missing: [] } });
    render(<ProfileCompletenessCard producer={{ ...base, opening_hours: "" }} />);
    expect(counter()).toBe("6 מתוך 7");
    dismissRow("hours");
    expect(await screen.findByTestId("completeness-row-hidden")).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith("/producers/me/dismissed-hints", { key: "checklist:hours", dismissed: true });
    expect(screen.queryByTestId("completeness-open-hours")).toBeNull();
    expect(screen.getByTestId("dismissed-hints-restore")).toBeInTheDocument();
    cleanup();
  });

  it("a stored dismissal hides the row on load; with everything else done the card reads complete", () => {
    render(<ProfileCompletenessCard producer={{ ...base, opening_hours: "", dismissed_hints: ["checklist:hours"] }} />);
    expect(screen.getByText("החנות שלכם מלאה")).toBeInTheDocument();
    expect(screen.getByTestId("dismissed-hints-restore")).toBeInTheDocument();
    cleanup();
  });

  it("row «ביטול» brings the row back", async () => {
    put.mockReset();
    put
      .mockResolvedValueOnce({ data: { dismissed_hints: ["checklist:hours"], customer_questions_missing: [] } })
      .mockResolvedValueOnce({ data: { dismissed_hints: [], customer_questions_missing: [] } });
    render(<ProfileCompletenessCard producer={{ ...base, opening_hours: "" }} />);
    dismissRow("hours");
    const notice = await screen.findByTestId("completeness-row-hidden");
    fireEvent.click(within(notice).getByRole("button"));
    expect(await screen.findByTestId("completeness-open-hours")).toBeInTheDocument();
    expect(put).toHaveBeenLastCalledWith("/producers/me/dismissed-hints", { key: "checklist:hours", dismissed: false });
    expect(screen.queryByTestId("completeness-row-hidden")).toBeNull();
    cleanup();
  });

  it("«להחזיר את מה שהסתרתם» brings back its own rows; a hidden question is the questions card's", async () => {
    put.mockReset();
    put.mockResolvedValueOnce({ data: { dismissed_hints: ["question:payment"], customer_questions_missing: [] } });
    render(
      <ProfileCompletenessCard
        producer={{ ...base, opening_hours: "", dismissed_hints: ["checklist:hours", "question:payment"], customer_questions_missing: [] }}
      />,
    );
    expect(screen.queryByTestId("completeness-open-hours")).toBeNull();
    fireEvent.click(screen.getByTestId("dismissed-hints-restore"));
    expect(await screen.findByTestId("completeness-open-hours")).toBeInTheDocument();
    expect(put.mock.calls).toEqual([["/producers/me/dismissed-hints", { key: "checklist:hours", dismissed: false }]]);
    expect(screen.queryByTestId("dismissed-hints-restore")).toBeNull();
    cleanup();
  });

  it("a failed save says so and keeps the row", async () => {
    put.mockReset();
    put.mockRejectedValueOnce(new Error("500"));
    render(<ProfileCompletenessCard producer={{ ...base, opening_hours: "" }} />);
    dismissRow("hours");
    expect(await screen.findByTestId("dismissed-hints-error")).toBeInTheDocument();
    expect(screen.getByTestId("completeness-open-hours")).toBeInTheDocument();
    cleanup();
  });

  it("required rows have no «not relevant» button", () => {
    render(<ProfileCompletenessCard producer={{ ...base, images: [], opening_hours: "" }} />);
    expect(screen.queryByTestId("completeness-dismiss-image")).toBeNull();
    expect(screen.getByTestId("completeness-dismiss-hours")).toBeInTheDocument();
    cleanup();
  });
});
