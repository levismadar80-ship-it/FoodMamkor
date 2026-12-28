/**
 * MEH-4467: every PAIR of card options in the fewest made-up businesses.
 *
 * A business card has 12 options (photo, logo, badges, rating, town, offer…),
 * about three million mixes. Most layout faults come from two options meeting
 * (a long town beside a distance, a long offer in a narrow card), so an
 * all-pairs table finds them with a few dozen cards. New option on the card:
 * add its values to OPTIONS and the table grows by itself.
 */

type Values = Record<string, Record<string, unknown>>;
export type Options = Record<string, Values>;
type Row = Record<string, string>;

/** Greedy all-pairs table. Seeded, so a run always makes the same rows. */
export function allPairs(options: Options, seed = 7): Row[] {
  const keys = Object.keys(options);
  const pairKey = (i: number, a: string, j: number, b: string) =>
    i < j ? `${i}:${a}|${j}:${b}` : `${j}:${b}|${i}:${a}`;
  const missing = new Set<string>();
  keys.forEach((k, i) =>
    keys.slice(i + 1).forEach((l, d) => {
      for (const a of Object.keys(options[k]))
        for (const b of Object.keys(options[l])) missing.add(pairKey(i, a, i + 1 + d, b));
    }),
  );
  const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  const newPairs = (row: string[], i: number, value: string) =>
    row.reduce((n, other, j) => n + (j !== i && other && missing.has(pairKey(i, value, j, other)) ? 1 : 0), 0);

  const rows: Row[] = [];
  while (missing.size) {
    let best: string[] = [];
    let bestScore = -1;
    for (let attempt = 0; attempt < 30; attempt++) {
      // Starts from a pair still missing, so every row adds at least one.
      const row: string[] = keys.map(() => "");
      for (const part of [...missing][random(missing.size)].split("|")) {
        const [i, value] = part.split(":");
        row[Number(i)] = value;
      }
      let score = 1;
      const start = random(keys.length);
      for (let n = 0; n < keys.length; n++) {
        const i = (start + n) % keys.length;
        if (row[i]) continue;
        const values = Object.keys(options[keys[i]]);
        const shift = random(values.length);
        let top = -1;
        for (let v = 0; v < values.length; v++) {
          const value = values[(v + shift) % values.length];
          const gain = newPairs(row, i, value);
          if (gain > top) [top, row[i]] = [gain, value];
        }
        score += top;
      }
      if (score > bestScore) [bestScore, best] = [score, row];
    }
    best.forEach((a, i) => best.forEach((b, j) => i < j && missing.delete(pairKey(i, a, j, b))));
    rows.push(Object.fromEntries(keys.map((k, i) => [k, best[i]])));
  }
  return rows;
}

const PHOTO = "https://res.cloudinary.com/demo/photo.jpg";
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const allDay = Object.fromEntries(DAYS.map((day) => [day, [{ open: "00:00", close: "23:59" }]]));
// The spec stops the clock on a Sunday (NOW), so this opens in three days.
export const NOW = new Date("2026-12-27T10:00:00Z");
const closed = { wednesday: [{ open: "07:00", close: "15:00" }] };
const kos = {
  kashrut_verified_at: "2026-11-01T00:00:00Z",
  kashrut_expires_at: "2027-11-01",
  has_current_kashrut: true,
};
const no = {
  delivers: false,
  offers_pickup: false,
  sells_on_site: false,
  by_arrangement: false,
  delivery_nationwide: false,
  partner_stores: [],
  has_delivery: false,
  offers_delivery: false,
  delivery_areas: [],
};
const base = {
  active_offer: null,
  bulk_offer: null,
  extra_hours: null,
  special_hours: null,
  opening_date: null,
  vacation_until: null,
  availability_state: "accepting_orders",
  order_window: null,
  days_since_created: 200,
  reservist_owned: false,
  verification_tier: "declared",
  is_recommended: false,
  kashrut_badges: [],
  kashrut_certs: [],
  kashrut_dairy: null,
  trust_tier: 2,
  delivery_fee: null,
  free_delivery_above: null,
  delivery_cost_note: null,
  primary_contact_method: "whatsapp",
  phone: "0501234567",
  rescue_today: null,
  rescued_recently: false,
  has_open_group_buy: false,
  has_upcoming_event: false,
  has_listed_experience: false,
  cert_badges: [],
  in_season: null,
  grass_fed: false,
  gluten_free_facility: "unknown",
  vegan_scope: "unknown",
  vegetarian_scope: "unknown",
};

export const OPTIONS: Options = {
  name: {
    short: { name: "רוח" },
    mid: { name: "מאפיית רוח השדה" },
    long: { name: "המאפייה המשפחתית של סבתא רבקה ובנותיה מכפר ורדים" },
    word: { name: "Supercalifragilisticexpialidocious Farm" },
  },
  photo: { yes: {}, no: { images: [] } },
  logo: { yes: { logo_url: "https://res.cloudinary.com/demo/logo.jpg" }, no: { logo_url: null } },
  badges: {
    none: {},
    one: { verification_tier: "verified" },
    many: {
      verification_tier: "verified",
      reservist_owned: true,
      is_recommended: true,
      days_since_created: 3,
      kashrut_badges: ["rabanut", "mehadrin", "badatz"],
      kashrut_certs: [{ badge_code: "badatz" }],
      ...kos,
    },
    wide: { reservist_owned: true, kashrut_badges: ["mehadrin"], ...kos },
  },
  desc: {
    no: { short_description: null, top_product_name: null },
    mid: { short_description: "לחמי מחמצת בהתפחה איטית, קמח טחינת אבן, אפייה יומית בתנור אבן." },
    long: {
      short_description:
        "ירקות אורגניים מהשדה, עם משלוח עד הבית בכל יום שלישי וגם איסוף עצמי מהמשק. ירקות אורגניים מהשדה, עם משלוח עד הבית.",
    },
  },
  rating: {
    none: { reviews_count: 0, avg_rating: null },
    two: { reviews_count: 2, avg_rating: 5 },
    few: { reviews_count: 3, avg_rating: 4.7 },
    many: { reviews_count: 1234, avg_rating: 4.9 },
  },
  city: { none: { city: null }, short: { city: "חיפה" }, long: { city: "מודיעין-מכבים-רעות" } },
  status: {
    none: {},
    open: { order_window: allDay },
    closed: { order_window: closed },
    vac: { order_window: allDay, availability_state: "on_vacation", vacation_until: "2027-01-10" },
    soon: { opening_date: "2027-01-20" },
    fridge: { order_window: closed, extra_hours: [{ kind: "self_service", hours: null, always_open: true }] },
  },
  how: {
    none: no,
    delivery: { ...no, delivers: true, offers_delivery: true, has_delivery: true },
    pickup: { ...no, offers_pickup: true },
    all: { ...no, delivers: true, offers_delivery: true, has_delivery: true, offers_pickup: true, sells_on_site: true },
    nation: {
      ...no,
      delivers: true,
      delivery_nationwide: true,
      offers_delivery: true,
      offers_pickup: true,
      sells_on_site: true,
    },
    shops: { ...no, partner_stores: ["מעדניית העמק"] },
  },
  fee: {
    none: {},
    free: { delivery_fee: 0 },
    paid: { delivery_fee: 35 },
    above: { delivery_fee: 35, free_delivery_above: 300 },
  },
  offer: {
    none: {},
    free: {
      active_offer: {
        id: "o",
        offer_type: "free_delivery_above",
        threshold_value: 250,
        threshold_unit: "ils",
        headline: null,
        ends_at: null,
      },
    },
    own: {
      active_offer: {
        id: "o",
        offer_type: "custom",
        threshold_value: null,
        threshold_unit: null,
        // As long as an owner may write it (offer_headline_max, 60).
        headline: "שתי חלות במחיר אחת בכל יום שישי עד הצהריים, בהזמנה עד חמישי",
        ends_at: null,
      },
    },
  },
  order: {
    no: { takes_site_orders: false },
    yes: { takes_site_orders: true },
    form: {
      takes_site_orders: false,
      primary_contact_method: "external_order",
      external_order_url: "https://example.com/order",
      website: "https://example.com",
    },
  },
};

export const BUSINESSES = allPairs(OPTIONS).map((row, i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  slug: `pair-${i}`,
  categories: [{ id: 4, name: "לחמים ואפייה", slug: "bread", emoji: "", is_system: true }],
  // Spread out, so the distance beside the town has one, two or three digits.
  locations: [{ id: `l${i}`, kind: "branch", lat: 31 + (i % 9) / 5, lng: 34.8 + (i % 4) / 10 }],
  images: [PHOTO],
  ...base,
  ...Object.assign({}, ...Object.entries(row).map(([option, value]) => OPTIONS[option][value])),
  row,
}));
