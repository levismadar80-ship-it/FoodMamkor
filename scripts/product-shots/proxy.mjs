/**
 * Module:   product-shots/proxy
 * Purpose:  Sits between the frontend and the local backend while the product
 *           pictures are taken, and turns the demo shops of the seed into
 *           sample shops: «מאפייה לדוגמה», no ratings, no «מאומת» mark.
 *           It is on the server side too, where Next reads the API itself and
 *           a browser route cannot reach.
 * Does NOT: talk to staging or production, or run outside stack.sh.
 */
import http from "node:http";
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  [...readFileSync(new URL("./clock.env", import.meta.url), "utf8").matchAll(/^(\w+)="?([^"\n]*)"?$/gm)].map((m) => [m[1], m[2]]),
);
const BACKEND = "http://127.0.0.1:8080";
const PHOTOS = "https://res.cloudinary.com/dfzpscjks/image/upload/";

const product = (n, name, image, price, more = {}) => ({
  id: `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`,
  name, image_url: PHOTOS + image, price_min: `${price}.00`, price_max: null,
  price_unit: "unit", description: null, variants: [], allergens: null, ...more,
});

const sizes = (n, list) =>
  list.map(([name, price], i) => ({ id: `00000000-0000-4000-8000-00000000${String(n).padStart(2, "0")}0${i}`, name, price_agorot: price * 100, price_is_estimate: false, in_stock: true }));

/** Seeded shops that a picture shows with its own sample products. */
const SHOPS = {
  "order-journey-demo": {
    name: "מאפייה לדוגמה",
    products: [
      product(1, "חלה לשבת", "mehamakor/demo/ruach-hasadeh-challah", 25),
      product(2, "עוגיות שוקולד צ׳יפס", "mehamakor/demo/ruach-hasadeh-cookies", 30),
    ],
  },
  "golan-cheese": {
    name: "מחלבה לדוגמה",
    description: "גבינות עיזים ויוגורט מהעדר שלנו.",
    products: [
      product(4, "גבינת עיזים קשה", "demo/machlevet-emek-haela", 140, { price_unit: "kg", description: "יישון של ארבעה חודשים, טעם אגוזי.", allergens: ["milk"] }),
      product(5, "יוגורט עיזים עם תותים", "demo/gvinot-tamar", 18, { description: "צנצנת אישית, תותים מהעונה.", allergens: ["milk"] }),
    ],
  },
};
SHOPS["cake-order-demo"] = {
  name: "קונדיטוריה לדוגמה",
  products: [
    product(3, "טארט קרם ברולה ופטל", "samples/food/dessert", 140, {
      price_max: "280.00", description: "בצק שקדים פריך, קרם וניל ושכבת סוכר חרוך.", allergens: ["gluten", "milk", "eggs", "tree_nuts"],
      variants: sizes(3, [["6 מנות", 140], ["10 מנות", 210], ["14 מנות", 280]]),
    }),
  ],
};
SHOPS["beit-habad-zeitun"] = {
  name: "בית בד לדוגמה",
  products: [
    product(6, "שמן זית כתית מעולה", "about/olive-oil", 38, {
      price_max: "290.00", description: "זיתי סורי ממסיק השנה, כבישה קרה.", variants: sizes(6, [["חצי ליטר", 38], ["ליטר", 68], ["5 ליטר", 290]]),
    }),
  ],
};
SHOPS["farm-by-weight-demo"] = {
  name: "תבלינים לדוגמה",
  description: "תבלינים שנטחנים אצלנו, בשקיות קטנות כדי שיישארו טריים.",
  cover: `${PHOTOS}samples/food/spices`,
  more: { takes_site_orders: false, city: "עכו" },
  category: { id: 11, name: "תבלינים", slug: "spices" },
  products: [
    product(7, "כורכום טחון", "samples/food/spice-turmeric", 18, { description: "שקית 100 גרם, נטחן אצלנו." }),
    product(8, "פפריקה מתוקה", "samples/food/spice-paprika", 20, { description: "שקית 100 גרם, אדומה ועדינה." }),
    product(9, "זעתר", "samples/food/spice-zaatar", 24, { description: "שקית 150 גרם, עם שומשום קלוי." }),
    product(10, "סומק", "samples/food/spice-sumac", 22, { description: "שקית 100 גרם, חמצמץ ורענן." }),
  ],
};
/** The bag every picture shows: Thursday evening, three left of six. */
const BAG = {
  date: "2026-12-24", price_agorot: 2500, value_min_agorot: 5000, value_max_agorot: 7000, qty_total: 6, qty_left: 3,
  pickup_start: "2026-12-24T15:00:00Z", pickup_end: "2026-12-24T17:00:00Z", cancel_until: "2026-12-24T15:00:00Z",
};

/** The group buy every picture shows. */
const CRATE = `${PHOTOS}register/hero-box-produce`;
const GROUP_BUY = {
  producer_name: "משק לדוגמה", producer_image_url: CRATE, title: "קבוצת רכישה: ארגז ירקות מהשדה",
  description: "ירקות ופירות העונה, נקטפים בבוקר האיסוף.", product_name: "ארגז ירקות ופירות העונה, כ־8 ק״ג", unit: "ארגז",
  price_per_unit_regular: "120.00", price_per_unit_group: "90.00", current_unit_price: "90.00", min_participants: 10, max_participants: 30,
  commits_count: 7, status: "open", deadline: "2027-01-06T18:00:00Z", city: "כפר יהושע", fulfillment_note: "איסוף מהמשק, ביום חמישי בבוקר",
  units_left: null, payment_open: false,
};
/** The workshop every picture shows, made of the seeded evening workshop. */
const WORKSHOP = {
  title: "סדנת לחם מחמצת", event_date: "2027-01-07", event_time: "18:30:00", duration_minutes: 180, location_type: "home",
  city: "חיפה", max_participants: 8, spots_left: 3, registered_count: 3, price_per_person: "180.00",
};
const slugById = {};

const RATINGS = { avg_rating: null, reviews_count: 0, rating_avg: null, rating_count: 0 };
const NOT_EARNED = {
  trust_tier: 1,
  verification_tier: null, verified_at: null, phone_verified: false, is_verified: false, has_producer_license: false,
};

/** Every name and mark that belongs to a made-up business, in any answer. */
export function sample(value, rated = false) {
  // Businesses come in the order of their ids, which every new database makes up
  // again, and the map groups its pins by that order.
  if (Array.isArray(value)) {
    const businesses = value.every((v) => v?.slug && "lat" in v);
    return (businesses ? [...value].sort((a, b) => (a.slug < b.slug ? -1 : 1)) : value).map((v) => sample(v, rated));
  }
  if (typeof value === "string") {
    return value
      .replaceAll("מאפיית רוח השדה", "מאפייה לדוגמה")
      .replaceAll("המאפייה (הסניף המרכזי)", "מאפייה לדוגמה")
      .replaceAll("רחוב המייסדים 12", "ליד הכיכר");
  }
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = k in NOT_EARNED ? NOT_EARNED[k] : k in RATINGS && !rated ? RATINGS[k] : sample(v, rated);
  // The colour of a reviewer's circle comes from the review's id, also new in every database.
  if ("stars" in out && out.user_name) out.id = `review-${out.user_name}`;
  return out;
}

function groupBuys(value) {
  if (Array.isArray(value)) return value.map(groupBuys);
  if (!value || typeof value !== "object") return value;
  const out = "price_per_unit_group" in value ? { ...value, ...GROUP_BUY } : { ...value };
  if ("price_per_unit_group" in value) for (const k of ["image_url", "cover_image_url"]) if (k in value) out[k] = CRATE;
  // The owner's list counts units too; the customer's page has none to show.
  if (value.units_total != null && "price_per_unit_group" in value) Object.assign(out, { units_total: 9, unit: null });
  if (value.user_commit) out.user_commit = { ...value.user_commit, quantity: 1, pickup_code: "2339" };
  for (const [k, v] of Object.entries(out)) if (v && typeof v === "object") out[k] = groupBuys(v);
  return out;
}

function rescue(value) {
  if (Array.isArray(value)) return value.map(rescue);
  if (typeof value === "string") return value.replace("ruach-hasadeh-hero", "ruach-hasadeh-spelt");
  if (!value || typeof value !== "object") return value;
  const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rescue(v)]));
  if ("pickup_start" in out && "qty_total" in out) for (const k of Object.keys(BAG)) if (k in out) out[k] = BAG[k];
  return out;
}

function workshops(value) {
  if (Array.isArray(value)) return value.map(workshops);
  if (!value?.title?.startsWith("ערב חלות")) return value;
  return { ...value, ...WORKSHOP, ...(value.host ? { host: { ...value.host, producer_name: "סדנאות לדוגמה" } } : {}) };
}

export function rewrite(path, data, rated = false) {
  if (path.includes("/rescue")) data = rescue(data);
  if (path.startsWith("/experiences")) data = workshops(data);
  if (path.includes("/group-buys")) data = groupBuys(data);
  const shop = path.split("?")[0].match(/^\/producers\/by-slug\/([\w-]+)$/)?.[1];
  if (shop && SHOPS[shop]) {
    const { name, products, description = products[0].description, cover, more, category } = SHOPS[shop];
    const base = data.products?.[0] ?? {};
    slugById[data.id] = shop;
    Object.assign(data, {
      name, products: products.map((p) => ({ ...base, ...p })), products_count: products.length,
      images: [cover ?? products[0].image_url], price_range: null, top_product_id: null, top_product_name: null,
      ...(description ? { description, short_description: description } : {}), ...more,
      ...(category ? { categories: [{ ...data.categories[0], ...category }] } : {}),
    });
  }
  // The bread first: the page's cover, and the first thing the video shows.
  if (shop === "ruach-hasadeh" && data.images) {
    data.images = ["challah", "sourdough"].flatMap((w) => data.images.filter((u) => u.includes(w)));
  }
  const menu = path.match(/^\/producers\/([\w-]+)\/order-menu/)?.[1];
  if (menu && slugById[menu]) {
    const base = data.products[0];
    data.products = SHOPS[slugById[menu]].products.map((p) => ({
      ...base, id: p.id, name: p.name, image_url: p.image_url, price_unit: p.price_unit, variants: p.variants,
      price_min_agorot: Number(p.price_min) * 100, price_max_agorot: Number(p.price_max ?? p.price_min) * 100,
    }));
  }
  // The sample bakery hands over no orders on Saturday, though the seeded one does.
  if (menu && data.slots) data.slots = data.slots.filter((x) => new Date(x.start).getUTCDay() !== 6);
  return sample(data, rated);
}

const KEEP = new Set(["content-type", "set-cookie", "location", "x-total-count", "cache-control"]);

async function handle(req, res) {
  // A run asks for «<slug>-v123», a page Next has never cached, and gets <slug>;
  // «<slug>-r123» is the same with the shop's reviews left in.
  const rated = /(?<=[a-z])-r\d+/.test(req.url);
  const path = req.url.replace(/(?<=[a-z])-[vr]\d+/g, "");
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = { ...req.headers };
  for (const h of ["host", "accept-encoding", "connection", "content-length", "transfer-encoding"]) delete headers[h];
  const r = await fetch(`${BACKEND}/${path.replace(/^\/+/, "")}`, {
    method: req.method, headers, redirect: "manual", body: chunks.length ? Buffer.concat(chunks) : undefined,
  });
  let body = Buffer.from(await r.arrayBuffer());
  if (req.method === "GET" && r.status === 200 && (r.headers.get("content-type") || "").includes("json")) {
    body = Buffer.from(JSON.stringify(rewrite(path, JSON.parse(body.toString()), rated)));
  }
  const out = { "content-length": body.length };
  for (const [k, v] of r.headers) if (KEEP.has(k)) out[k] = v;
  const cookies = r.headers.getSetCookie();
  if (cookies.length) out["set-cookie"] = cookies;
  res.writeHead(r.status, out).end(body);
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  http
    .createServer((req, res) => handle(req, res).catch((e) => { console.error("%s", req.url, e); res.writeHead(502).end(); }))
    .listen(Number(env.PROXY_PORT), "127.0.0.1");
}
