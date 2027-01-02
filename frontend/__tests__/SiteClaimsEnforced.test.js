import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import he from "@/messages/he.json";
import { SITE_CLAIMS } from "./site-claims/ledger";

/**
 * MEH-4406 (Sapir 14/12): text on the site that says what the site does is
 * backed by code, without her having to ask («בכללי באתר, לא רק בשאלות
 * הנפוצות»). Every string in scope (CLAIM_NAMESPACES, plus every FAQ answer
 * anywhere) is either in the ledger (its claims run, its text is pinned by
 * sha; a heading with nothing to check says why in `noClaim`) or in
 * site-claims/unbacked.txt, a ratchet of older strings that only shrinks.
 * A new string, or a changed one, cannot land without its claims.
 *
 * Reads source text in one place only: a "vitest:" / "pytest:" reference is
 * checked to name a test that exists, because CI runs that test itself.
 */

const FRONTEND = path.resolve(__dirname, "..");
const REPO = path.resolve(FRONTEND, "..");

// The pages that explain the site to a visitor or an owner. Working screens
// (dashboard, admin, forms, errors) mostly name a control and are outside,
// each for the reason written in OUTSIDE_SCOPE below.
export const CLAIM_NAMESPACES = [
  "about", "about_badges", "about_business", "about_why_local", "accessibility",
  "badges", "business_features", "categories_page", "category_pages", "diet_pages",
  "directory", "group_buys_guide", "guides", "help", "holiday_pages", "home", "join",
  "join_types", "kashrut", "listing_questions", "long_wait", "mcp_docs", "orders_guide", "presence_check", "pricing",
  "process", "recommend", "region_only_pages", "region_pages", "rescue_guide",
  "season_page", "seo", "shopper_faq", "whats_this",
];

// Every other top-level group in he.json, with the reason it is outside. The
// list above was once the only one, so the pages under /join/for were never in
// it and two untrue sentences reached approval (Sapir 25/12: «איך אפשר למנוע
// מכל הבעיות האלו לקרות שוב»). A new group in neither list fails: put it above
// when it tells a reader what the site does, here when it only names controls.
export const OUTSIDE_SCOPE = {
  "the owner's and admin's working screens; their help lines do make claims and are not covered yet": [
    "dashboard", "settings", "registration", "page_fill",
    "owner_assistant", "google_profile", "screenshot_import", "option_groups",
    "product_variants", "product_weekdays", "market_stands", "partner_stores",
    "qr_card", "owner_invite", "claim", "draft_preview", "staff_invite",
    "contact_fields", "place_features", "social_consent", "phone_verify",
    "holidays", "page_freshness", "appearance", "price_unit", "restock", "story",
    "sweep_tail", "order_destination_verify", "handover_choice",
    "order_handover", "ask_first", "listing_hints", "billing_kind", "admin",
  ],
  "held from the other side, by text-map-guard.sh": [
    "privacy", "terms", "terms_business",
  ],
  "a customer's working screens: labels, messages and errors; a few help lines make claims and are not covered yet": [
    "a11y", "nav", "auth", "account", "error", "common",
    "category_names", "recipes", "group_buys", "map", "events", "experiences",
    "errors", "modals", "cuisine", "opening_hours", "trust", "forms",
    "producers", "reviews", "newsletter_unsubscribe", "newsletter_confirm",
    "order_copies_unsubscribe", "cart_reminder_unsubscribe",
    "weekly_summary_unsubscribe", "owner_email_unsubscribe",
    "delivery_waitlist_host_confirm", "delivery_waitlist_unsubscribe", "contact",
    "search", "favorites", "report", "share", "share_page",
    "gallery", "whatsapp", "footer", "stories", "filters", "chat", "organizers",
    "rescue", "contact_cta", "filter_axes", "map_category_chips",
    "hub_alert_hint", "empty_pages", "account_deleted", "order_status",
    "order_again", "product_price", "product_price_filter", "my_orders", "prepay", "order_repeat",
    "hub_faq", "time_of_day", "oauth_authorize", "dish_choice", "cart",
    "choice_disclosure", "punch_card", "list_view", "ticket", "order_help",
  ],
  "the public business page: its badge lines and notices do make claims, and are not covered yet": [
    "producer",
  ],
};

/** Every string in a claim namespace, and every FAQ answer (`a` / `a_…` under a «faq» segment) anywhere. */
function claimKeys(messages) {
  const out = [];
  const walk = (node, trail) => {
    if (typeof node === "string") {
      const faqAnswer = trail.some((t) => t.includes("faq")) && /^a(_|$)/.test(trail.at(-1));
      if (CLAIM_NAMESPACES.includes(trail[0]) || faqAnswer) out.push(trail.join("."));
      return;
    }
    if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) walk(v, [...trail, k]);
  };
  walk(messages, []);
  return out.sort();
}

const valueAt = (key) => key.split(".").reduce((o, k) => o?.[k], he);
const sha12 = (text) => createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);

const UNBACKED_MAX = 1426;

function readUnbacked() {
  const file = path.join(__dirname, "site-claims", "unbacked.txt");
  return new Map(
    readFileSync(file, "utf8")
      .split("\n")
      .filter((l) => l.trim() && !l.startsWith("#"))
      .map((l) => l.trim().split(/\s+/)),
  );
}

/** The lines of a top-level `class Name` up to the next top-level line, or null. */
function classBody(src, cls) {
  const head = new RegExp(`^class ${cls}\\b.*$`, "m").exec(src);
  if (!head) return null;
  const after = src.slice(head.index + head[0].length);
  const end = after.search(/^(?=\S)/m);
  return end < 0 ? after : after.slice(0, end);
}

function refExists(ref) {
  const [kind, rest] = ref.split(/:(.*)/s);
  const [file, ...names] = rest.split("::");
  const full = path.join(kind === "pytest" ? REPO : FRONTEND, file);
  if (!existsSync(full)) return `${ref}: file not found`;
  const src = readFileSync(full, "utf8");
  // A pytest method is named «Class::method»: the def must sit inside that class.
  const method = kind === "pytest" && names.length === 2 ? classBody(src, names[0]) : null;
  const name = names.at(-1);
  const found =
    names.length > (kind === "pytest" ? 2 : 1)
      ? false
      : kind === "pytest" && names.length === 2
        ? method !== null && new RegExp(`^\\s+(async )?def ${name}\\(`, "m").test(method)
        : kind === "pytest"
          ? new RegExp(`^(async )?def ${name}\\(`, "m").test(src)
          : src.includes(`it(${JSON.stringify(name)}`) || src.includes(`test(${JSON.stringify(name)}`);
  return found ? null : `${ref}: no test with that name`;
}

describe("MEH-4406 · text that says what the site does is backed by code", () => {
  const keys = claimKeys(he);
  const unbacked = readUnbacked();

  it("finds the strings in scope (control: a FAQ answer outside the namespaces, and a /join line)", () => {
    expect(keys).toContain("rescue.faq.items.allergens.a");
    expect(keys).toContain("join.benefits.found_text");
    expect(keys).not.toContain("dashboard.nav.orders");
  });

  it("every group of texts is either in scope or outside it for a stated reason", () => {
    const listed = [...CLAIM_NAMESPACES, ...Object.values(OUTSIDE_SCOPE).flat()];
    const missing = Object.keys(he).filter((ns) => !listed.includes(ns));
    const gone = listed.filter((ns) => !(ns in he));
    const twice = listed.filter((ns, i) => listed.indexOf(ns) !== i);
    expect([
      ...missing.map((ns) => `${ns}: a new group of texts. In CLAIM_NAMESPACES if it says what the site does, else in OUTSIDE_SCOPE`),
      ...gone.map((ns) => `${ns}: no such group in he.json`),
      ...twice.map((ns) => `${ns}: listed twice`),
    ]).toEqual([]);
  });

  it("every string in scope is in the ledger or in unbacked.txt, never both, never neither", () => {
    const problems = keys.flatMap((k) => {
      const inLedger = k in SITE_CLAIMS;
      const inBaseline = unbacked.has(k);
      if (inLedger && inBaseline) return [`${k}: in both — delete its unbacked.txt line`];
      if (!inLedger && !inBaseline) return [`${k}: new text with no claims — add it to site-claims/ledger.js`];
      return [];
    });
    const gone = [...unbacked.keys(), ...Object.keys(SITE_CLAIMS)].filter((k) => !keys.includes(k));
    expect([...problems, ...gone.map((k) => `${k}: no such answer — delete its entry`)]).toEqual([]);
  });

  // The ratchet only shrinks: lower this number when a line leaves the file.
  it("unbacked.txt does not grow", () => {
    expect(unbacked.size).toBeLessThanOrEqual(UNBACKED_MAX);
  });

  it("an unbacked string that changes must move to the ledger", () => {
    const changed = [...unbacked].filter(([k, sha]) => valueAt(k) !== undefined && sha12(valueAt(k)) !== sha);
    expect(changed.map(([k]) => `${k}: text changed — back its claims in site-claims/ledger.js`)).toEqual([]);
  });

  it("a backed string's text is the one its claims were checked against", () => {
    const stale = Object.entries(SITE_CLAIMS)
      .filter(([k, { sha }]) => valueAt(k) !== undefined && sha12(valueAt(k)) !== sha)
      .map(([k]) => `${k}: text changed to sha ${sha12(valueAt(k))} — re-check its claims, then update sha`);
    expect(stale).toEqual([]);
  });

  // A heading or a question states nothing to check; it says so instead.
  for (const [key, { claims = [], noClaim }] of Object.entries(SITE_CLAIMS).filter(([, e]) => e.noClaim)) {
    it(`${key}: says why it has no claim`, () => {
      expect(noClaim.trim().length, `${key}: noClaim needs a reason`).toBeGreaterThan(3);
      expect(claims, `${key}: noClaim and claims together`).toEqual([]);
    });
  }

  for (const [key, { claims = [] }] of Object.entries(SITE_CLAIMS).filter(([, e]) => !e.noClaim)) {
    it(`${key}: every claim holds in code`, async () => {
      expect(claims.length).toBeGreaterThan(0);
      // A function claim runs here; a "vitest:" / "pytest:" claim names a test CI runs.
      const broken = await Promise.all(
        claims.map(async ({ says, check }) =>
          typeof check === "function"
            ? ((await check()) === true ? null : `${says}: check returned false`)
            : refExists(check) && `${says}: ${refExists(check)}`,
        ),
      );
      expect(broken.filter(Boolean)).toEqual([]);
    });
  }
});
