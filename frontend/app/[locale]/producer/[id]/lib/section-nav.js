// @ts-check
import { isPriceLabel } from "@/lib/utils";
import { INFO_SECTION_ID, infoGroupLabel, infoRowsOf } from "./info-rows";

/**
 * The business page's section tabs, in page order: products, the practical
 * facts (delivery, pickup, hours, getting there: one tab, named after what
 * this business has), about, reviews (Sapir 23/12; four tabs fit a 360px
 * phone, the old five or six scrolled sideways). Each `show` mirrors its
 * section's render gate; `SectionAnchorNav.test.jsx` asserts every gate
 * against the REAL ProducerSections render (pill shown ⇔ `#id` in the DOM),
 * and the facts share one gate with their section (lib/info-rows.js).
 *
 * @param {any} producer
 * @param {(key: string, values?: Record<string, any>) => string} t  root-scoped next-intl translator
 * @param {{ today: string, locale: string }} context
 */
export function getSectionNavItems(producer, t, { today, locale }) {
  const infoKeys = infoRowsOf(producer, today).map((row) => row.key);
  return [
    {
      id: "section-products",
      label: t("producer.detail.tabs.products"),
      // ProducerSections: `producer.products?.length > 0 || hasSignature`
      // (hasSignature = top_product_name || a price_range with a digit —
      // PR #3971: «₪₪» alone renders nothing, so it opens no tab).
      show: !!(
        producer.products?.length > 0 ||
        producer.top_product_name ||
        isPriceLabel(producer.price_range)
      ),
    },
    {
      id: INFO_SECTION_ID,
      label: infoKeys.length > 0 ? infoGroupLabel(infoKeys, t, { locale, short: true }) : "",
      show: infoKeys.length > 0,
    },
    {
      id: "section-bio",
      label: t("producer.detail.tabs.about"),
      show: !!producer.description,
    },
    {
      // MEH-2634: gated on reviews_count, like the other pills. The
      // `#reviews` WRAPPER still always renders (ReviewsSection mounts with
      // the page since MEH-3819 and starts its own read when it is near) — so
      // this is the one item where the pill is deliberately NARROWER than its
      // anchor: pill ⇒ anchor holds (no dead jump, which is what this list
      // exists to prevent), anchor ⇒ pill does not. At zero reviews the
      // section carries only the write hint (ReviewsSection, MEH-2592 + this
      // ticket), which is not a destination worth a pill.
      // SectionAnchorNav.test.jsx encodes that asymmetry explicitly.
      id: "reviews",
      label: t("producer.detail.tabs.reviews_label"),
      show: (producer.reviews_count ?? 0) > 0,
    },
  ];
}
