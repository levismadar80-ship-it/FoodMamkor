// @ts-check
/**
 * MEH-4735: the Markdown twin of a business (what ChatGPT-User and Claude-User
 * read instead of the page) carries the page's facts. Each fact in three
 * states: not stated → no line, one, many.
 *
 * DISCRIMINATION: before lib/business-twin-facts.js the twin was the name,
 * short description, city, category and two links, so every case that expects
 * a fact was red; the «bare business» case is the control.
 */
import { describe, it, expect } from "vitest";
import { buildBusinessMd } from "@/lib/agent-twins";
import { factsToConfirm } from "@/lib/business-twin-facts";

const NOW = new Date("2026-12-22T10:00:00Z");
const BASE = { slug: "farm", name: "משק", city: "אומץ", categories: [], availability_state: "accepting_orders" };
/** Non-breaking spaces inside prices, as the page prints them, read as spaces here. */
const md = (/** @type {any} */ extra = {}, /** @type {"he" | "en"} */ locale = "he") =>
  buildBusinessMd({ ...BASE, ...extra }, locale, NOW).replace(/\u00a0/g, " ");

const product = (/** @type {any} */ extra) => ({ name: "שמן זית", price_min: null, price_max: null, price_range: null, ...extra });
const area = (/** @type {string} */ city, /** @type {any} */ extra = {}) => ({ city, delivery_fee: null, ...extra });

describe("a business that stated nothing more", () => {
  it("has no empty section, label or «null»", () => {
    const body = md({ products: [], delivery_areas: [], locations: [], payment_info: null });
    expect(body).toBe(
      "# משק\n\n- אומץ\n- https://mehamakor.co.il/farm\n- MCP: `get_business` (slug `farm`): https://mehamakor.co.il/api/mcp\n",
    );
  });
});

describe("kashrut (MEH-4821)", () => {
  it("names a certificate in force, one or many", () => {
    expect(md({ has_current_kashrut: true, kashrut_badges: ["rabanut"] })).toContain("- כשרות מאומתת: כשר מרבנות\n");
    expect(md({ has_current_kashrut: true, kashrut_badges: ["rabanut", "chalak"] })).toContain(
      "- כשרות מאומתת: כשר מרבנות, בשר חלק (גלאט)\n",
    );
  });
  it("does not name a certificate that lapsed", () => {
    expect(md({ has_current_kashrut: false, kashrut_badges: ["rabanut"] })).not.toMatch(/כשר/);
  });
  it("says there is none only when the owner said so", () => {
    expect(md({ no_kashrut_certificate: true })).toContain("- בלי תעודת כשרות\n");
    expect(md({})).not.toMatch(/כשר/);
  });
});

describe("status and contact", () => {
  it("a vacation is said first, with its return date", () => {
    const body = md({ availability_state: "on_vacation", vacation_until: "2027-01-05" });
    expect(body).toMatch(/^# משק\n\nבחופשה · חוזרים ב־5 בינואר\n/);
  });
  it("a business that has not opened yet says when", () => {
    expect(md({ opening_date: "2027-01-10" })).toContain("נפתח ב־10 בינואר");
    expect(md({ opening_date: "2026-12-22" })).not.toContain("נפתח ב");
  });
  it("lists phone, website and order form", () => {
    const body = md({ phone: "0501234564", website: "https://priteva.co.il", external_order_form: "https://priteva.co.il/shop/" });
    expect(body).toContain("- טלפון: 0501234564\n- אתר: https://priteva.co.il\n- טופס הזמנות: https://priteva.co.il/shop/\n");
  });
  it("leaves out what an agent is not shown", () => {
    const body = md({ contact_email: "a@b.co", secondary_phone: "0501111111", contact_name: "אפרת", organic_certified: true });
    expect(body).not.toMatch(/a@b\.co|0501111111|אפרת|אורגני/);
  });
  it("owner text cannot open a heading or a list of its own", () => {
    expect(md({ description: "# כותרת\n- שורה" })).toContain("\n\\# כותרת - שורה\n");
  });
});

describe("hours", () => {
  it("joins equal days and keeps a day with two ranges", () => {
    const body = md({ opening_hours: "Sun-Thu 08:00-16:00, Fri 08:00-12:00 14:00-16:00" });
    expect(body).toContain("## שעות\n\n- פתוח למבקרים: ראשון–חמישי 08:00–16:00 · שישי 08:00–12:00, 14:00–16:00\n");
  });
  it("prints hours no grammar reads as the owner typed them", () => {
    expect(md({ opening_hours: "כל יום עד שנגמר" })).toContain("- פתוח למבקרים: כל יום עד שנגמר\n");
  });
  it("says «by arrangement» when there are no fixed hours", () => {
    expect(md({ by_arrangement: true, has_physical_location: true })).toContain("- ביקור בתיאום מראש\n");
  });
  it("orders and visits: one line when they match, two when they do not", () => {
    const window = { sunday: [{ open: "08:00", close: "16:00" }] };
    expect(md({ order_window: window, opening_hours: "Sun 08:00-16:00" })).toContain("- הזמנות וביקור במקום: ראשון 08:00–16:00\n");
    const two = md({ order_window: window, opening_hours: "Mon 08:00-16:00" });
    expect(two).toContain("- מקבלים הזמנות: ראשון 08:00–16:00\n- פתוח למבקרים: שני 08:00–16:00\n");
  });
  it("a business that takes orders some days ahead says how many", () => {
    expect(md({ order_lead_days: 3 })).toMatch(/## שעות\n\n- [^\n]*3 ימים/);
    expect(md({ order_lead_days: null })).not.toContain("## שעות");
  });
  it("lists special dates ahead, not past ones", () => {
    const special_hours = { "2026-12-01": { ranges: [] }, "2026-12-25": { ranges: [], note: "חופש" } };
    const body = md({ special_hours });
    expect(body).toContain("- שעות מיוחדות: 25/12/2026: לא מקבלים הזמנות (חופש)\n");
    expect(body).not.toContain("01/12/2026");
  });
});

describe("delivery and pickup", () => {
  it("aliases share a line only when the delivery terms agree", () => {
    const body = md({ offers_delivery: true, delivery_fee: 30, delivery_areas: [
      area("הרצליה"), area("הרצלייה"), area("הרצלייה", { delivery_fee: 0 }),
    ] });
    expect(body).toContain("- הרצליה: משלוח: 30 ₪\n- הרצלייה: משלוח חינם\n");
  });
  it("one fee: said once, the towns on one line", () => {
    const body = md({ offers_delivery: true, delivery_fee: 29, free_delivery_above: 250, delivery_areas: [area("חיפה"), area("עין הוד")] });
    expect(body).toContain("## משלוחים\n\n- משלוח: 29 ₪ · מעל 250 ₪: חינם\n- חיפה, עין הוד\n");
  });
  it("fees that differ: each group of towns carries its own, free included", () => {
    const body = md({ offers_delivery: true, delivery_fee: 30, delivery_areas: [area("חיפה"), area("עכו", { delivery_fee: 0 }), area("יפו")] });
    expect(body).toContain("- חיפה, יפו: משלוח: 30 ₪\n- עכו: משלוח חינם\n");
  });
  it("a fee stated for one town only is not the business's fee", () => {
    const body = md({ offers_delivery: true, delivery_areas: [area("חיפה", { delivery_fee: 0 }), area("עכו")] });
    expect(body).toContain("## משלוחים\n\n- חיפה: משלוח חינם\n- עכו\n");
  });
  it("nationwide, with the towns it skips", () => {
    expect(md({ offers_delivery: true, delivery_nationwide: true, delivery_excluded_cities: ["אילת"] })).toContain(
      "- משלוחים לכל הארץ (למעט אילת)\n",
    );
  });
  it("a delivery-time range is plain text, with no invisible direction marks", () => {
    const daily = md({ offers_delivery: true, delivery_areas: [{ ...area("חיפה"), delivery_days: [], delivery_day: "כל יום" }] });
    expect(daily).toContain("המשלוחים יוצאים כל יום");
    expect(daily).not.toContain("ביום כל יום");
    const short = md({ offers_delivery: true, delivery_areas: [{ ...area("חיפה"), delivery_days: [], delivery_day: "א׳" }] });
    expect(short).toContain("ביום א׳");
    const body = md({ offers_delivery: true, delivery_areas: [area("חיפה")], delivery_days_min: 3, delivery_days_max: 5 });
    expect(body).toContain("3–5");
    expect(body).not.toMatch(/[\u2066\u2069]/);
  });
  it("delivery with no towns is by arrangement", () => {
    expect(md({ offers_delivery: true })).toContain("- משלוחים בתיאום מראש");
  });
  it("a pickup point with its day, cutoff and note", () => {
    const locations = [
      { kind: "branch", city: "אומץ", is_primary: true },
      { kind: "pickup", label: "נקודת איסוף ברשפון", city: "רשפון", pickup_days: ["שלישי"], order_cutoff_day: "שני", order_cutoff_time: "12:00", pickup_note: "ליד המכולת" },
    ];
    const body = md({ pickup_points: true, locations });
    expect(body).toContain("- איסוף עצמי: נקודת איסוף ברשפון · איסוף ביום שלישי · מקבלים הזמנות עד יום שני 12:00 · ליד המכולת\n");
    expect(body.match(/איסוף עצמי/g)).toHaveLength(1);
  });
});

describe("what the page would not say", () => {
  const point = { kind: "pickup", label: "נקודה", city: "חיפה" };
  it("in English the days are named in English (MEH-4467)", () => {
    const body = md({
      delivery_areas: [area("חיפה", { delivery_days: ["שני", "חמישי"] })],
      locations: [{ kind: "pickup", label: "הדוכן", pickup_days: ["שלישי"] }],
    }, "en");
    expect(body).toContain("Monday, Thursday");
    expect(body).toContain("Pickup on Tuesday");
    expect(body).not.toMatch(/שני|שלישי|חמישי/);
  });
  it("a WhatsApp group invite inside the pickup note stays out", () => {
    const url = "https://chat.whatsapp.com/AbCdEfGh123456";
    const body = md({ pickup_points: true, locations: [{ ...point, pickup_note: `ליד המכולת, קבוצה: ${url}`, pickup_group_url: url }] });
    expect(body).toContain("ליד המכולת, קבוצה\n");
    expect(body).not.toContain("chat.whatsapp.com");
  });
  it("a label that is another town's name keeps its city", () => {
    const body = md({ pickup_points: true, locations: [{ ...point, label: "יהוד-מונוסון", city: "יהוד" }] });
    expect(body).toContain("יהוד-מונוסון, יהוד\n");
  });
  it("nationwide: only a named zone has other terms", () => {
    const row = area("חיפה", { delivery_fee: null });
    const plain = md({ offers_delivery: true, delivery_nationwide: true, delivery_fee: 30, delivery_areas: [row] });
    expect(plain).not.toContain("חיפה");
    const zoned = md({ offers_delivery: true, delivery_nationwide: true, delivery_fee: 30, delivery_areas: [{ ...row, zone_name: "צפון", delivery_fee: 50 }] });
    expect(zoned).toContain("- חיפה: צפון · משלוח: 50 ₪");
  });
  it("a website or order link that points back at Mehamakor is dropped, and a bare domain gets https", () => {
    const body = md({ website: "farm.co.il", external_order_form: "https://mehamakor.co.il/farm" });
    expect(body).toContain("https://farm.co.il");
    expect(body).not.toContain("טופס");
  });
  it("a sold-out size says so", () => {
    const variants = [{ id: "a", name: "קטן", price_agorot: 1000, in_stock: false }, { id: "b", name: "גדול", price_agorot: 2000, in_stock: true }];
    expect(md({ products: [product({ variants })] })).toContain("קטן 10 ₪ (אזל כרגע), גדול 20 ₪\n");
  });
  it("a product made on some days, or ordered ahead, says so", () => {
    const FRIDAY = 32;
    const body = md({ products: [product({ price_min: "60", available_weekdays: FRIDAY, lead_days: 2 })] });
    expect(body).toMatch(/זמין בימי .*שישי/);
    expect(body).toContain("יומיים מראש");
  });
});

describe("pickup without a stated point, and a market stand", () => {
  it("pickup with no point is one plain line", () => {
    expect(md({ pickup_points: true })).toContain("## משלוחים\n\n- איסוף עצמי\n");
  });
  it("days the hours already name are not said twice", () => {
    const locations = [{ kind: "pickup", label: "נקודה", opening_hours: "יום חמישי", pickup_days: ["חמישי"] }];
    expect(md({ pickup_points: true, locations })).toContain("- איסוף עצמי: נקודה · יום חמישי\n");
  });
  it("a market stand is a pickup point with its own hours", () => {
    const locations = [{ kind: "market_stand", label: "שוק האיכרים", city: "חיפה", opening_hours: "Fri 09:00-14:00" }];
    expect(md({ pickup_points: true, locations })).toContain("- איסוף עצמי: שוק האיכרים, חיפה · שישי 09:00–14:00\n");
  });
});

describe("payment", () => {
  it("methods, timing and note on one line", () => {
    const body = md({ payment_info: { methods: ["cash", "bit"], timing: "on_pickup", note: "אפשר גם בצ׳ק" } });
    expect(body).toContain("## איך משלמים?\n\n- ביט, מזומן · משלמים באיסוף או במסירה · אפשר גם בצ׳ק\n");
  });
});

describe("products", () => {
  it("one product: price, unit, description, diet and allergens", () => {
    const body = md({
      products: [product({ price_min: "60.00", price_unit: "bottle", description: "כתית\nמעולה", is_vegan: true, allergens: ["gluten"], gluten_detail: "כוסמין", may_contain: ["milk"] })],
    });
    expect(body).toMatch(/## מוצרים\n\n- שמן זית: 60 ₪ לבקבוק · כתית מעולה · טבעוני · מכיל: גלוטן \(כוסמין\) · עלול להכיל: [^\n]+\n/);
    expect(body).not.toContain("רגישות למזון?");
  });
  it("asks about allergies only while a product has no allergen answer", () => {
    const body = md({ products: [product({ no_allergens: true }), product({ name: "ממרח" })] });
    expect(body).toMatch(/- ממרח: [^\n]+\n\nרגישות למזון\?/);
  });
  it("says what the kitchen handles beside a gluten-free product, and with no products", () => {
    const glutenFree = product({ is_gluten_free: true, no_allergens: true });
    expect(md({ products: [glutenFree], gluten_free_facility: "shared" })).toMatch(/ללא גלוטן[^\n]*\n\nמקום הייצור מטפל גם בגלוטן/);
    expect(md({ products: [], gluten_free_facility: "shared" })).toContain("מקום הייצור מטפל גם בגלוטן");
    expect(md({ products: [glutenFree], gluten_free_facility: "dedicated" })).toContain("אין גלוטן במקום הייצור");
    expect(md({ products: [glutenFree], gluten_free_facility: "unknown" })).not.toContain("מקום הייצור");
  });
  it("sizes: the lowest price, then each size with its own", () => {
    const variants = [{ name: "קטן", price_agorot: 3500, in_stock: true }, { name: "גדול", price_agorot: 6000, in_stock: true }];
    expect(md({ products: [product({ variants })] })).toContain("- שמן זית: מ-35 ₪ · קטן 35 ₪, גדול 60 ₪\n");
  });
  it("a size without a price is sold at the product's price, and says so", () => {
    const variants = [{ name: "רגיל", price_agorot: null, in_stock: true }, { name: "עם זיתים", price_agorot: 3000, in_stock: true }];
    const body = md({ products: [product({ price_min: "25.00", price_max: "25.00", variants })] });
    expect(body).toContain("- שמן זית: מ-25 ₪ · רגיל 25 ₪, עם זיתים 30 ₪\n");
  });
  it("no price is «מחיר בפנייה», a typed label stays as typed", () => {
    const body = md({ products: [product({}), product({ name: "חבילה", price_range: "מ-₪30" })] });
    expect(body).toContain("- שמן זית: מחיר בפנייה\n- חבילה: מ-₪30\n");
  });
});

it("the English twin has English labels", () => {
  const body = md({ products: [product({ price_min: "60" })], opening_hours: "Sun 08:00-16:00", offers_delivery: true }, "en");
  expect(body).toContain("https://mehamakor.co.il/en/farm");
  expect(body.split("\n").filter((l) => l.startsWith("## ")).join()).not.toMatch(/[א-ת]/);
});

describe("the monthly «הכול נכון?» page (MEH-4467)", () => {
  const facts = (/** @type {any} */ extra) => factsToConfirm({ ...BASE, ...extra }, "he", NOW);

  it("0 facts: no group at all, so the page asks its question alone", () => {
    expect(facts({ products: [], delivery_areas: [], locations: [] })).toEqual([]);
  });

  it("1 of each: hours, delivery, a price without the description, the phone", () => {
    const groups = facts({
      opening_hours: "Mon 08:00-16:00", phone: "0501234564", offers_delivery: true, delivery_areas: [area("חדרה", { delivery_fee: 20 })],
      products: [product({ price_min: 55, price_max: 55, description: "כתית מעולה" })],
    });
    expect(groups.map((g) => g.lines[0]?.replace(/\u00a0/g, " "))).toEqual([
      "פתוח למבקרים: שני 08:00–16:00", expect.stringContaining("20"), expect.stringMatching(/^שמן זית: .*55/), "0501234564",
    ]);
    expect(groups.flatMap((g) => g.lines).join()).not.toMatch(/^- |כתית/);
  });

  it("on vacation: said before the usual hours", () => {
    const [hours] = facts({ opening_hours: "Mon 08:00-16:00", availability_state: "on_vacation", vacation_until: "2027-01-05" });
    expect(hours.lines).toEqual(["בחופשה · חוזרים ב־5 בינואר", "פתוח למבקרים: שני 08:00–16:00"]);
  });

  it("pickup places have a heading of their own, not «איסוף עצמי» on every row", () => {
    const place = (/** @type {string} */ label) => ({ kind: "pickup", label, city: "זכרון יעקב" });
    const groups = facts({ offers_delivery: true, delivery_areas: [area("חדרה")], locations: [place("איסוף — מרכז זכרון"), place("רמת צבי")] });
    expect(groups.map((g) => [g.title, g.lines.length])).toEqual([["משלוחים", 1], ["איסוף עצמי", 2]]);
    expect(groups[1].lines.join()).not.toContain("איסוף");
  });

  it("a shop with no pickup place saved: its «איסוף עצמי» is pickup, never under deliveries", () => {
    expect(facts({ pickup_points: true })).toEqual([{ title: "איסוף עצמי", lines: ["איסוף עצמי"] }]);
  });

  it("the plain-text twin carries no direction marks, the owner's page keeps them", () => {
    const products = [product({ price_min: 35, price_max: 60 })];
    expect(md({ products })).toContain("35–60 ₪");
    expect(facts({ products })[0].lines[0]).toContain("\u206635–60\u2069");
  });

  it("many products: every one of them, the page folds the list", () => {
    const products = Array.from({ length: 40 }, (_, i) => product({ name: `מוצר ${i}` }));
    expect(facts({ products })[0].lines).toHaveLength(40);
  });
});

it("names the delivery and pickup days in English on the English page", () => {
  const body = md({
    offers_delivery: true,
    delivery_areas: [{ city: "חיפה", delivery_days: ["שני", "חמישי"] }],
    locations: [{ kind: "pickup", label: "Market", pickup_days: ["שלישי"] }],
  }, "en");
  expect(body).toContain("Monday, Thursday");
  expect(body).toContain("Pickup on Tuesday");
  expect(body).not.toMatch(/שני|שלישי|חמישי/);
});
