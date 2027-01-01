/**
 * MEH-1752 — the Zod producer schemas mirror the backend inheritance.
 *
 * The server declares `class ProducerListOut(BaseModel)`
 * (backend/app/schemas/schemas.py:1907, as of 03/08/2026) and
 * `class ProducerDetailOut(ProducerListOut)` (:2128). `lib/schemas.js` now
 * expresses the same relation with `ProducerListSchema` +
 * `ProducerDetailSchema = ProducerListSchema.extend({...})`.
 *
 * Three assertions, deliberately different in kind:
 *   1. STRUCTURAL — detail ⊋ list, and list-only is EMPTY. The empty side is
 *      the load-bearing half: it is what makes `.extend()` the honest shape
 *      rather than two partially-overlapping schemas.
 *   2. BEHAVIOURAL — a list-shaped fixture (every detail-only field absent)
 *      parses clean. A detail field that leaked into the base as required
 *      would fail here and nowhere else.
 *   3. NO-OP — `ProducerDetailSchema` still resolves to the exact field set it had
 *      before the split, so the six un-migrated call sites cannot have
 *      changed shape. This is the assertion that would catch a "tidy-up" that
 *      re-points the alias at the list schema and silently strips the four
 *      fields `ContactCard` renders (MEH-901 class).
 */
import { describe, it, expect } from "vitest";
import {
  ProducerListSchema,
  ProducerDetailSchema,
} from "@/lib/schemas";

// The detail-only fields **currently expressed in Zod** — measured from
// the Pydantic classes, not copied from a ticket.
//
// NOT the whole backend delta: ProducerDetailOut adds **17** fields to
// ProducerListOut, and 13 of them are undeclared on either Zod schema (listed
// by name in lib/schemas.js § MEH-1752, audit D2). Read this constant as "the
// part of the delta the frontend models today", never as "the delta" — a field
// absent here may still be detail-only, so placing a new field in
// ProducerListSchema because it is missing from this list would be wrong.
// The Pydantic classes are the authority for placement; MEH-1891's parity
// guard checks the coverage.
// MEH-4652: `website` and `external_order_form` moved to ProducerListOut (the
// home card names the ordering channel), so they are no longer detail-only.
// MEH-4622: `instagram`, `facebook` and `reservation_url` moved to
// ProducerListOut too (the /map picked card shows the business's own main
// channel, whichever it is), so they left this list.
const DETAIL_ONLY = [
  // MEH-1677: detail-only, verified against the committed field snapshot
  // rather than assumed — producer_contract_snapshot.json has it on
  // ProducerDetailOut and NOT on ProducerListOut.
  "coverage_cta_enabled",
  // MEH-3035: detail-only — producer_contract_snapshot.json lists it on
  // ProducerDetailOut and not on ProducerListOut.
  "payment_info",
  // MEH-3055: detail-only — the producer page's group chips; the snapshot
  // lists it on ProducerDetailOut and not on ProducerListOut.
  "product_groups",
  // MEH-4390: detail-only — the business page's «משהו שלא ברשימה?» row reads
  // it; the snapshot lists it on ProducerDetailOut and not on ProducerListOut.
  "custom_request_lead_days",
  // MEH-4145: detail-only — the line in the business page header.
  "order_lead_days",
  // MEH-4572: detail-only — «הכי מוזמנים» on the business page route; the
  // snapshot lists it on ProducerDetailOut and not on ProducerListOut.
  "popular_product_ids",
  // MEH-3611's logo_url left this list in MEH-3894: a list card with no
  // photo shows it, so it is on ProducerListOut / ProducerListSchema now.
  // MEH-3339: detail-only — the second phone + its label, shown as one text
  // line in the contact card; on ProducerDetailOut, not ProducerListOut.
  "secondary_phone",
  "secondary_phone_label",
  // MEH-4564: detail-only, the TikTok button in the contact card.
  "tiktok",
  // MEH-3216 stage 5b put takes_site_orders here; MEH-4000 moved it to
  // ProducerListOut (every listing card carries it, for the «הזמנה במהמקור» chip).
  // MEH-2952 chunk 3: detail-only — the page's robots / JSON-LD switch, on
  // ProducerDetailOut (a model property, no column), never on a list row.
  "noindex",
  // MEH-339: detail-only — the approved video, shown as the «סרטון» chip on
  // the page; on ProducerDetailOut, not ProducerListOut.
  "video",
  // MEH-4271: detail-only — approved praise screenshots under «עליי».
  "testimonial_images",
  // MEH-4569: detail-only — the business's live updates, «עדכונים מבית העסק».
  "posts",
  "faqs", // MEH-3506
  // MEH-4467: detail-only, «עד מתי אפשר לבטל הזמנה?» in the page's questions.
  "order_cancel_cutoff_hours",
  "can_request_ownership", // MEH-4590: detail-only, never on a list
];

const listKeys = () => Object.keys(ProducerListSchema.shape);
const detailKeys = () => Object.keys(ProducerDetailSchema.shape);

describe("MEH-1752 — ProducerListSchema / ProducerDetailSchema", () => {
  it("detail is a strict superset of list", () => {
    const L = listKeys();
    const D = detailKeys();
    expect(D.length).toBeGreaterThan(L.length);
    expect(L.filter((k) => !D.includes(k))).toEqual([]); // list-only must be empty
  });

  // Title deliberately carries NO number: it used to say "the four", which
  // goes stale the moment the list grows (it did, in MEH-1677). The
  // assertion reads DETAIL_ONLY, so the constant is the single source.
  it("the delta is exactly the detail-only fields", () => {
    const L = listKeys();
    expect(detailKeys().filter((k) => !L.includes(k)).sort()).toEqual(
      [...DETAIL_ONLY].sort(),
    );
  });

  it("the base schema declares none of the detail-only fields", () => {
    for (const field of DETAIL_ONLY) {
      expect(listKeys()).not.toContain(field);
    }
  });

  it("parses a list payload that omits every detail-only field", () => {
    const fixture = {
      id: "11111111-1111-1111-1111-111111111111",
      name: "מאפיית רוח השדה",
      city: "כפר סבא",
      slug: "ruach-hasade",
      images: ["hero.jpg"],
      phone: "050-0000000",
      avg_rating: 4.5,
      reviews_count: 3,
      has_delivery: true,
      trust_tier: 4,
    };
    const parsed = ProducerListSchema.safeParse(fixture);
    expect(parsed.success).toBe(true);
    for (const field of DETAIL_ONLY) {
      expect(parsed.data).not.toHaveProperty(field);
    }
  });

  it("ProducerDetailSchema stays the detail contract — the split is a runtime no-op", () => {
    expect(Object.keys(ProducerDetailSchema.shape).sort()).toEqual(detailKeys().sort());
    for (const field of DETAIL_ONLY) {
      expect(Object.keys(ProducerDetailSchema.shape)).toContain(field);
    }
  });
});
