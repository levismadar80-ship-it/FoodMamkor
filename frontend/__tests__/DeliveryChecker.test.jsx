import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// MEH-1536: "בדיקת משלוח לפי עיר" delivery checker. The five answer states are
// covered here (not only in Playwright) because e2e runs unmocked against real
// staging data (e2e/CLAUDE.md, MEH-417) — which cannot guarantee a producer
// exists in every state. These assertions are deterministic and run in the
// required CI gate; the e2e spec covers real rendering on a live page.

vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars) => {
    const city = vars?.city ?? "";
    if (key === "checker.yes_nationwide") return `כן, יש משלוחים לכל הארץ, כולל ${city}`;
    if (key === "checker.yes") return `כן, יש משלוח ל${city}`;
    if (key === "checker.no") return `עדיין לא מגיעים ל${city}`;
    const map = {
      "checker.label": "בדיקת משלוח לפי עיר",
      "checker.placeholder": "הקלידי עיר",
      "min_order": "מינימום",
      // search.city_search.* — consumed by the real CitySearch underneath.
      "placeholder": "עיר",
      "clear_aria": "ניקוי",
    };
    return map[key] ?? key;
  },
}));

vi.mock("@phosphor-icons/react", () => {
  const Stub = () => <span />;
  return { CheckCircle: Stub, XCircle: Stub, Crosshair: Stub };
});

// CitySearch hydrates its list from GET /cities; keep the unit test offline.
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })) },
}));

import DeliveryChecker, { matchDeliveryCity } from "@/components/DeliveryChecker";

const AREAS = [
  { id: 1, city: "חיפה", min_order: 150, delivery_day: "חמישי" },
  { id: 2, city: "עתלית" },
];

function setup(props) {
  render(<DeliveryChecker offersDelivery nationwide={false} excluded={[]} areas={[]} {...props} />);
}

// The verdict is committed, not live (DeliveryChecker.jsx:78) — type, then pick
// the suggestion, exactly as a visitor does. Every city used here is in
// ISRAEL_CITIES, so the option is always offered.
const check = (value) => {
  fireEvent.change(screen.getByRole("combobox"), { target: { value } });
  fireEvent.mouseDown(screen.getByRole("option", { name: value }));
};

const type = (value) =>
  fireEvent.change(screen.getByRole("combobox"), { target: { value } });

const result = () => screen.getByTestId("delivery-checker-result");

describe("DeliveryChecker — visibility gates (MEH-1536)", () => {
  it("hidden when the producer does not offer delivery", () => {
    setup({ offersDelivery: false, areas: AREAS });
    expect(screen.queryByTestId("delivery-checker")).not.toBeInTheDocument();
  });

  it("hidden when nationwide with NO exclusions — the answer is trivially yes", () => {
    setup({ nationwide: true, excluded: [] });
    expect(screen.queryByTestId("delivery-checker")).not.toBeInTheDocument();
  });

  it("hidden when there is nothing to check against (no areas, not nationwide)", () => {
    setup({ areas: [] });
    expect(screen.queryByTestId("delivery-checker")).not.toBeInTheDocument();
  });

  it("visible when nationwide WITH exclusions, and when explicit areas exist", () => {
    setup({ nationwide: true, excluded: ["אילת"] });
    expect(screen.getByTestId("delivery-checker")).toBeInTheDocument();
  });
});

describe("DeliveryChecker — answer states (MEH-1536)", () => {
  it("state 1 — yes, nationwide: city outside the exclusion list", () => {
    setup({ nationwide: true, excluded: ["אילת"] });
    check("חיפה");
    expect(result()).toHaveAttribute("data-result", "yes_nationwide");
    expect(screen.getByText("כן, יש משלוחים לכל הארץ, כולל חיפה")).toBeInTheDocument();
  });

  it("state 2 — no: city IS on the exclusion list (MEH-1255)", () => {
    setup({ nationwide: true, excluded: ["אילת"] });
    check("אילת");
    expect(result()).toHaveAttribute("data-result", "no");
    expect(screen.getByText("עדיין לא מגיעים לאילת")).toBeInTheDocument();
  });

  it("state 3 — yes with details: day + minimum on the secondary line", () => {
    setup({ areas: AREAS });
    check("חיפה");
    expect(result()).toHaveAttribute("data-result", "yes");
    expect(screen.getByText("כן, יש משלוח לחיפה")).toBeInTheDocument();
    // One day: the dated line names it, once (Sapir 27/12).
    expect(screen.getByTestId("next-delivery")).toBeInTheDocument();
    expect(screen.getByTestId("checker-day-min")).not.toHaveTextContent("חמישי");
    // formatPrice canonical shekel format (MEH-1140), dir=ltr isolated.
    expect(screen.getByText("150 ₪")).toBeInTheDocument();
  });

  it("state 4 — yes without details: no secondary line invented", () => {
    setup({ areas: AREAS });
    check("עתלית");
    expect(result()).toHaveAttribute("data-result", "yes");
    expect(screen.getByText("כן, יש משלוח לעתלית")).toBeInTheDocument();
    expect(screen.queryByText("מינימום", { exact: false })).not.toBeInTheDocument();
  });

  it("a 0 minimum reads as NO minimum — same as the list row (DeliveryBlock.jsx:41)", () => {
    setup({ areas: [{ id: 9, city: "חיפה", min_order: 0, delivery_day: "חמישי" }] });
    check("חיפה");
    expect(result()).toHaveAttribute("data-result", "yes");
    expect(screen.getByTestId("next-delivery")).toBeInTheDocument();
    expect(screen.queryByText("מינימום", { exact: false })).not.toBeInTheDocument();
    expect(screen.queryByText("0₪")).not.toBeInTheDocument();
  });

  it("state 5 — no: city matches no delivery area", () => {
    setup({ areas: AREAS });
    check("אילת");
    expect(result()).toHaveAttribute("data-result", "no");
    expect(screen.getByText("עדיין לא מגיעים לאילת")).toBeInTheDocument();
  });

  it("renders no verdict while the field is empty, and the region is aria-live", () => {
    setup({ areas: AREAS });
    expect(result()).toHaveAttribute("data-result", "none");
    expect(result()).toHaveAttribute("aria-live", "polite");
  });

  it("holds the verdict until the city is committed — no mid-typing false negative", () => {
    setup({ areas: AREAS });
    // "חיפ" is a prefix of a SERVED city; a live verdict would read
    // "עדיין לא מגיעים" to someone who is in fact covered.
    type("חיפ");
    expect(result()).toHaveAttribute("data-result", "none");
    check("חיפה");
    expect(result()).toHaveAttribute("data-result", "yes");
  });

  it("editing the field clears a stale verdict", () => {
    setup({ areas: AREAS });
    check("חיפה");
    expect(result()).toHaveAttribute("data-result", "yes");
    type("עתל");
    expect(result()).toHaveAttribute("data-result", "none");
  });
});

it("keeps a named Haifa neighborhood distinct from citywide coverage", () => {
  const city = "חיפה - כרמל";
  const areas = [{ city }];
  expect(matchDeliveryCity({ city: "חיפה", areas })).toEqual({ status: "no", city: "חיפה" });
  expect(matchDeliveryCity({ city, areas })).toMatchObject({ status: "yes", city });
});

describe("matchDeliveryCity — city aliases (MEH-2797)", () => {
  // THE BUG, as observed on staging 07/11: מאפיית רוח השדה held a
  // pre-MEH-2602 delivery row spelled «בנימינה», the autocomplete offers only
  // the official «בנימינה-גבעת עדה», and the checker answered «עדיין לא
  // מגיעים» to a customer it does deliver to.
  const STALE = [{ city: "בנימינה", min_order: 80, delivery_day: "שלישי" }];
  const CANON = [{ city: "בנימינה-גבעת עדה", min_order: 80, delivery_day: "שלישי" }];

  it("the official name matches a row stored under the short one", () => {
    const r = matchDeliveryCity({ city: "בנימינה-גבעת עדה", areas: STALE });
    expect(r.status).toBe("yes");
    expect(r.minOrder).toBe(80);
    // The verdict echoes the PRODUCER's spelling, not the visitor's — the
    // function's own contract, and worth pinning on the aliased path too.
    expect(r.city).toBe("בנימינה");
  });

  it("the short name matches a row stored under the official one", () => {
    // The other direction: a visitor who types the everyday name against a
    // business that saved the official one. Folding only one way would pass
    // the case above and still fail real users.
    const r = matchDeliveryCity({ city: "בנימינה", areas: CANON });
    expect(r.status).toBe("yes");
    expect(r.city).toBe("בנימינה-גבעת עדה");
  });

  it("a city with no alias is unaffected — «זכרון יעקב» still matches exactly", () => {
    // The control. «זכרון יעקב» worked before this change and must still, so
    // a green above cannot be a canonicaliser that matches everything.
    const r = matchDeliveryCity({
      city: "זכרון יעקב",
      areas: [{ city: "זכרון יעקב", min_order: 60 }],
    });
    expect(r.status).toBe("yes");
  });

  it("still answers NO for a town the business does not serve", () => {
    // The regression that would matter most: an over-eager fold answering
    // "yes" everywhere is worse than the bug it replaces.
    expect(matchDeliveryCity({ city: "אילת", areas: STALE }).status).toBe("no");
    expect(matchDeliveryCity({ city: "חיפה", areas: CANON }).status).toBe("no");
  });

  it("folds aliases on the nationwide EXCLUSION list too", () => {
    // MEH-1255's model is "everywhere except these", so a stale spelling in
    // the exclusion list would wrongly answer "yes" — the inverse failure,
    // and the one that promises delivery the business cannot make.
    const r = matchDeliveryCity({
      city: "בנימינה-גבעת עדה",
      nationwide: true,
      excluded: ["בנימינה"],
    });
    expect(r.status).toBe("no");
  });
});

describe("matchDeliveryCity — pure logic (MEH-1536)", () => {
  it("returns null for empty / whitespace input", () => {
    expect(matchDeliveryCity({ city: "", areas: AREAS })).toBeNull();
    expect(matchDeliveryCity({ city: "   ", areas: AREAS })).toBeNull();
  });

  it("is trimmed and case-insensitive, and echoes the canonical spelling", () => {
    const r = matchDeliveryCity({ city: "  חיפה  ", areas: AREAS });
    expect(r.status).toBe("yes");
    expect(r.city).toBe("חיפה");
    const en = matchDeliveryCity({ city: " haifa ", areas: [{ city: "Haifa" }] });
    // MEH-3511: the matched row rides along (its zone time and cutoff).
    expect(en).toEqual({
      status: "yes",
      city: "Haifa",
      days: [],
      minOrder: null,
      area: { city: "Haifa" },
    });
  });

  it("exclusion match is case-insensitive too, and echoes the producer spelling", () => {
    const r = matchDeliveryCity({ city: " eilat", nationwide: true, excluded: ["Eilat"] });
    expect(r).toEqual({ status: "no", city: "Eilat" });
  });

  it("does no fuzzy matching — a partial city name is not a match", () => {
    expect(matchDeliveryCity({ city: "חיפ", areas: AREAS }).status).toBe("no");
  });
});

describe("matchDeliveryCity — several days per city (MEH-3484)", () => {
  it("names every day of the city", () => {
    const areas = [
      { city: "קריית ביאליק", delivery_day: "שני", delivery_days: ["שני", "חמישי"], min_order: 120 },
    ];
    const r = matchDeliveryCity({ city: "קריית ביאליק", areas });
    expect(r).toMatchObject({ status: "yes", days: ["שני", "חמישי"], minOrder: 120 });
  });

  it("a row with one day answers as before", () => {
    const one = matchDeliveryCity({ city: "חיפה", areas: [{ city: "חיפה", delivery_day: "שלישי" }] });
    expect(one.days).toEqual(["שלישי"]);
    const none = matchDeliveryCity({ city: "חיפה", areas: [{ city: "חיפה", delivery_days: [] }] });
    expect(none.days).toEqual([]);
  });
});

describe("matchDeliveryCity reads the town as the order does (Refs MEH-4467)", () => {
  it.each(["הרצלייה", "הרצליה."])("«%s» reaches a business that delivers to «הרצליה»", (city) => {
    expect(matchDeliveryCity({ city, areas: [{ city: "הרצליה" }] })).toMatchObject({ status: "yes", city: "הרצליה" });
  });
  it("«יפו» is reached, and excluded, with its town", () => {
    expect(matchDeliveryCity({ city: "יפו", areas: [{ city: "תל אביב-יפו" }] }).status).toBe("yes");
    expect(matchDeliveryCity({ city: "יפו", nationwide: true, excluded: ["תל אביב"] }).status).toBe("no");
    const zone = [{ city: "תל אביב-יפו", zone_name: "מרכז" }];
    expect(matchDeliveryCity({ city: "יפו", nationwide: true, excluded: ["יפו"], areas: zone }).status).toBe("no");
    expect(matchDeliveryCity({ city: "יפו", nationwide: true, excluded: [], areas: zone }).status).toBe("yes");
  });
});
