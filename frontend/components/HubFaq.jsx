// @ts-check
/**
 * Module:   HubFaq
 * Purpose:  A short «שאלות נפוצות» block at the bottom of a hub list
 *           (/group-buys, /rescue) and on /about: <details> rows and the matching
 *           FAQPage JSON-LD, both built from the same message keys.
 * Touches:  nothing — a server component that reads messages.
 * Does NOT: own the business FAQ on /about/for-businesses (its own page code,
 *           with categories and pricing values); edit questions from the admin.
 * Related:  frontend/app/[locale]/about/for-businesses/page.js (the same
 *           <details> + JSON-LD pattern) · lib/seo.js serializeJsonLd
 * History:  MEH-3737 (creation, Sapir 23/11: «שאלות ותשובות לסלי הפתעה…
 *           וגם לקבוצות רכישה»).
 */
import { getTranslations } from "next-intl/server";
import FaqRow from "@/components/FaqRow";
import SectionHeading from "@/components/ui/SectionHeading";
import { serializeJsonLd } from "@/lib/seo";
import { urlForLocalePath } from "@/lib/i18n-seo";
import { HUB_CONTENT_CLASS } from "@/lib/hub-layout";
import { HUB_FAQ_ANCHOR } from "@/lib/hub-faq-anchor";

/**
 * @param {{ faq: { namespace: string, keys: readonly string[], path: string }, locale: string, anchor?: string, openFirst?: boolean, children?: import("react").ReactNode }} props
 *   namespace: messages root holding `items.<key>.q|a`. The heading is the
 *   shared «שאלות נפוצות» (diet_pages.faq_heading), not a copy of it.
 *   openFirst: the first row starts open (/about, where /messages lands).
 *   children: closed rows after the questions, outside the JSON-LD (/about's logo story).
 */
export default async function HubFaq({ faq, locale, anchor = HUB_FAQ_ANCHOR, openFirst = false, children = null }) {
  const { namespace, keys, path } = faq;
  // DO NOT drop `locale` — without it next-intl reads headers() and the hub
  // page turns per-request (MEH-3049, HubRoutesStaticGuard).
  const t = await getTranslations({ locale, namespace });
  const tHeading = await getTranslations({ locale, namespace: "diet_pages" });
  const items = keys.map((k) => ({ key: k, q: t(`items.${k}.q`), a: t(`items.${k}.a`) }));
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${urlForLocalePath(path, locale)}#${anchor}`,
    mainEntity: items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })),
  };
  return (
    <section id={anchor} aria-labelledby={`${anchor}-title`} className={`${HUB_CONTENT_CLASS} pb-16 scroll-mt-24`} data-testid="hub-faq">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <SectionHeading id={`${anchor}-title`} size="content" className="mb-3">
        {tHeading("faq_heading")}
      </SectionHeading>
      <div className="space-y-2">
        {items.map((i, index) => (
          <FaqRow key={i.key} question={i.q} open={openFirst && index === 0}>{i.a}</FaqRow>
        ))}
      </div>
      {children && <div className="mt-2 space-y-2">{children}</div>}
    </section>
  );
}
